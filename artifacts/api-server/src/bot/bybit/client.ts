import { RestClientV5 } from "bybit-api";
import { logger } from "../../lib/logger";

export interface BybitCreds {
  apiKey: string;
  apiSecret: string;
  testnet: boolean;
}

function client(creds: BybitCreds): RestClientV5 {
  return new RestClientV5({
    key: creds.apiKey,
    secret: creds.apiSecret,
    testnet: creds.testnet,
  });
}

export async function getUsdtBalance(creds: BybitCreds): Promise<number> {
  const c = client(creds);
  const res = await c.getWalletBalance({ accountType: "UNIFIED" });
  if (res.retCode !== 0) {
    throw new Error(`Bybit error (${res.retCode}): ${res.retMsg}`);
  }
  const account = res.result.list[0];
  const usdt = account?.coin.find((coin) => coin.coin === "USDT");
  return usdt ? Number(usdt.walletBalance) : 0;
}

export async function getKlineVolatility(
  creds: BybitCreds,
  symbol: string,
): Promise<number> {
  const c = client(creds);
  const res = await c.getKline({
    category: "linear",
    symbol,
    interval: "60",
    limit: 24,
  });
  if (res.retCode !== 0 || res.result.list.length === 0) return 0;
  const closes = res.result.list.map((k) => Number(k[4]));
  const high = Math.max(...closes);
  const low = Math.min(...closes);
  const mean = closes.reduce((a, b) => a + b, 0) / closes.length;
  return mean > 0 ? (high - low) / mean : 0;
}

let sharedPublicClient: RestClientV5 | null = null;
function publicClient(): RestClientV5 {
  if (!sharedPublicClient) sharedPublicClient = new RestClientV5({});
  return sharedPublicClient;
}

let cachedSymbols: { set: Set<string>; list: string[]; fetchedAt: number } | null = null;
const SYMBOL_CACHE_TTL = 30 * 60 * 1000; // 30 min

/**
 * Geo-block fallback: Gate.io USDT perp contracts list.
 * Gate.io public API is accessible from Replit (not CloudFront-blocked).
 * Normalises Gate.io format (BTC_USDT) to Bybit format (BTCUSDT).
 */
async function fetchSymbolsFromGate(): Promise<string[]> {
  try {
    const res = await fetch(
      "https://api.gateio.ws/api/v4/futures/usdt/contracts?limit=1000",
      { signal: AbortSignal.timeout(8_000) },
    );
    if (!res.ok) return [];
    const data = await res.json() as Array<{ name: string; in_delisting: boolean }>;
    return data
      .filter((c) => !c.in_delisting && c.name.endsWith("_USDT"))
      .map((c) => c.name.replace("_", "")); // BTC_USDT → BTCUSDT
  } catch (err) {
    logger.warn({ err }, "[Bybit] Gate.io fallback symbol fetch failed");
    return [];
  }
}

async function refreshSymbolCache(): Promise<void> {
  const now = Date.now();
  if (cachedSymbols && now - cachedSymbols.fetchedAt < SYMBOL_CACHE_TTL) return;

  // Primary: Bybit REST
  try {
    const res = await publicClient().getInstrumentsInfo({ category: "linear" });
    if (res.retCode === 0 && res.result.list.length > 20) {
      const list = res.result.list.map((i) => i.symbol);
      cachedSymbols = { set: new Set(list), list, fetchedAt: now };
      logger.info({ total: list.length }, "[Bybit] Symbol universe refreshed from Bybit");
      return;
    }
  } catch {
    // fall through to geo-block bypass
  }

  // Geo-block bypass: Gate.io futures (accessible from Replit)
  const gateList = await fetchSymbolsFromGate();
  if (gateList.length > 20) {
    cachedSymbols = { set: new Set(gateList), list: gateList, fetchedAt: now };
    logger.info({ total: gateList.length }, "[Bybit] Symbol universe sourced from Gate.io (geo-block bypass)");
  }
}

export async function validateSymbol(symbolRaw: string): Promise<{ ok: boolean; symbol: string }> {
  const symbol = symbolRaw.trim().toUpperCase();
  await refreshSymbolCache();
  if (!cachedSymbols) return { ok: true, symbol }; // allow if fetch failed
  return { ok: cachedSymbols.set.has(symbol), symbol };
}

/**
 * Returns ALL Bybit linear perpetual symbols (400+).
 * Cached for 30 min — zero network overhead on repeated calls.
 * Used by the market feed engines to subscribe to the full universe.
 */
export async function getAllBybitLinearSymbols(): Promise<string[]> {
  await refreshSymbolCache();
  return cachedSymbols?.list ?? [
    // Minimal fallback if Bybit is unreachable at startup
    "BTCUSDT","ETHUSDT","SOLUSDT","BNBUSDT","AVAXUSDT",
    "ARBUSDT","OPUSDT","LINKUSDT","INJUSDT","SUIUSDT",
  ];
}

export interface PublicCandle {
  ts: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export async function getPublicKlineSeries(
  symbol: string,
  interval: "15" | "60" | "240" | "D" = "60",
  limit = 100,
): Promise<PublicCandle[]> {
  try {
    const res = await publicClient().getKline({
      category: "linear",
      symbol,
      interval,
      limit,
    });
    if (res.retCode !== 0 || res.result.list.length === 0) return [];
    return res.result.list
      .map((k) => ({
        ts: Number(k[0]),
        open: Number(k[1]),
        high: Number(k[2]),
        low: Number(k[3]),
        close: Number(k[4]),
        volume: Number(k[5]),
      }))
      .reverse();
  } catch (err) {
    logger.warn({ err, symbol }, "Public kline fetch failed");
    return [];
  }
}

const INTERVAL_MS: Record<"15" | "60" | "240" | "D", number> = {
  "15": 15 * 60 * 1000,
  "60": 60 * 60 * 1000,
  "240": 4 * 60 * 60 * 1000,
  "D": 24 * 60 * 60 * 1000,
};

/**
 * Walks backward in time collecting up to `count` historical candles.
 * Bybit's kline endpoint caps a single page at 1000 rows, so real backtesting
 * over months/years of data has to page through with the `end` cursor.
 * Stops early if the exchange runs out of history or returns an empty page
 * (both are normal — not every symbol has years of linear-perp history).
 */
export async function getPublicKlineHistory(
  symbol: string,
  interval: "15" | "60" | "240" | "D" = "60",
  count = 2000,
): Promise<PublicCandle[]> {
  const PAGE = 1000;
  const all: PublicCandle[] = [];
  let end: number | undefined = undefined;
  let guard = 0; // hard cap on requests so a bad response can't loop forever
  const maxRequests = Math.ceil(count / PAGE) + 3;

  while (all.length < count && guard < maxRequests) {
    guard++;
    try {
      const res = await publicClient().getKline({
        category: "linear",
        symbol,
        interval,
        limit: PAGE,
        ...(end !== undefined ? { end } : {}),
      });
      if (res.retCode !== 0 || res.result.list.length === 0) break;
      const page = res.result.list
        .map((k) => ({
          ts: Number(k[0]),
          open: Number(k[1]),
          high: Number(k[2]),
          low: Number(k[3]),
          close: Number(k[4]),
          volume: Number(k[5]),
        }))
        .reverse();
      all.unshift(...page);
      const oldestTs = page[0]?.ts;
      if (oldestTs === undefined) break;
      end = oldestTs - INTERVAL_MS[interval];
      if (page.length < PAGE) break; // exchange has no more history before this page
    } catch (err) {
      logger.warn({ err, symbol }, "Public kline history page fetch failed");
      break;
    }
  }

  // Dedup just in case of any boundary overlap, keep ascending time order.
  const seen = new Set<number>();
  const deduped = all.filter((c) => (seen.has(c.ts) ? false : (seen.add(c.ts), true)));
  deduped.sort((a, b) => a.ts - b.ts);
  return deduped.slice(Math.max(0, deduped.length - count));
}

export async function getOpenPositions(creds: BybitCreds, symbol: string) {
  const c = client(creds);
  const res = await c.getPositionInfo({ category: "linear", symbol });
  if (res.retCode !== 0) {
    throw new Error(`Bybit error (${res.retCode}): ${res.retMsg}`);
  }
  return res.result.list.filter((p) => Number(p.size) > 0);
}

export async function setLeverage(creds: BybitCreds, symbol: string, leverage: number) {
  const c = client(creds);
  try {
    await c.setLeverage({
      category: "linear",
      symbol,
      buyLeverage: String(leverage),
      sellLeverage: String(leverage),
    });
  } catch (err) {
    logger.warn({ err }, "setLeverage failed (may already be set)");
  }
}

export async function placeMarketOrder(
  creds: BybitCreds,
  symbol: string,
  side: "Buy" | "Sell",
  qty: string,
) {
  const c = client(creds);
  const res = await c.submitOrder({
    category: "linear",
    symbol,
    side,
    orderType: "Market",
    qty,
  });
  if (res.retCode !== 0) {
    throw new Error(`Bybit order error (${res.retCode}): ${res.retMsg}`);
  }
  return res.result;
}

export async function closeAllPositions(creds: BybitCreds, symbol: string) {
  const positions = await getOpenPositions(creds, symbol);
  const closed: unknown[] = [];
  for (const pos of positions) {
    const side = pos.side === "Buy" ? "Sell" : "Buy";
    const order = await placeMarketOrder(creds, symbol, side, pos.size);
    closed.push(order);
  }
  return closed;
}


// ── Multi-category order placement ────────────────────────────────────────────
export type BybitCategory = "linear" | "spot" | "inverse" | "option";

export function detectBybitCategory(symbol: string): BybitCategory {
  const s = symbol.toUpperCase();
  if (s.includes("-") && /[CP]$/.test(s) && /\d/.test(s)) return "option";
  if (s.endsWith("USD") && !s.endsWith("USDT")) return "inverse";
  if (!s.includes("USD")) return "spot";
  return "linear";
}

export async function placeMultiCategoryOrder(
  creds: BybitCreds,
  symbol: string,
  side: "Buy" | "Sell",
  qty: string,
  category?: BybitCategory,
  orderType: "Market" | "Limit" = "Market",
  price?: string,
): Promise<unknown> {
  const cat = category ?? detectBybitCategory(symbol);
  const sym = cat === "spot" && !symbol.toUpperCase().endsWith("USDT")
    ? symbol.toUpperCase() + "USDT"
    : symbol.toUpperCase();
  const body: Record<string, unknown> = { category: cat, symbol: sym, side, orderType, qty };
  if (price) body["price"] = price;
  if (cat === "spot") body["marketUnit"] = "quoteCoin";
  try {
    const c2 = client(creds);
    const res = await c2.submitOrder(body as any);
    if (res.retCode !== 0) throw new Error(`Bybit ${cat} order failed: ${res.retMsg}`);
    logger.info({ sym, side, qty, cat }, "[bybit] Multi-category order placed");
    return res.result;
  } catch (err) {
    logger.error({ err, sym, side, qty, cat }, "[bybit] Multi-category order error");
    throw err;
  }
}

export async function getSpotBalance(creds: BybitCreds): Promise<Record<string, number>> {
  try {
    const c2 = client(creds);
    const res = await c2.getWalletBalance({ accountType: "SPOT" });
    if (res.retCode !== 0 || !res.result.list.length) return {};
    const coins = (res.result.list[0] as any).coin ?? [];
    return Object.fromEntries(coins.map((c: any) => [c.coin, parseFloat(c.walletBalance ?? "0")]));
  } catch (err) {
    logger.warn({ err }, "[bybit] Spot balance fetch failed");
    return {};
  }
}
