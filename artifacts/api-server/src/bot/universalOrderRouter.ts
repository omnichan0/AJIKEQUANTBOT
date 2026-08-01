/**
 * AJIKE Universal Order Router
 *
 * AJIKE is NOT stuck on perpetuals. She trades everything:
 *
 *   BYBIT:
 *     linear   → USDT-margined perps (BTCUSDT, ETHUSDT...)
 *     spot     → Spot buying/selling (BTC, ETH, SOL, actual coins)
 *     inverse  → Coin-margined perps (BTCUSD, ETHUSD settled in BTC/ETH)
 *     option   → Crypto options (BTC-28MAR25-80000-C style)
 *
 *   BINANCE (via ccxt):
 *     swap     → USDT/coin-margined perps
 *     spot     → Spot markets
 *     future   → Quarterly delivery futures
 *     option   → European-style options (Binance Options)
 *     margin   → Cross/isolated margin spot
 *
 *   OKX / BITGET / GATEIO / MEXC (via ccxt):
 *     Same unified interface — swap, spot, future, option
 *
 *   POLYMARKET (already separate):
 *     Binary YES/NO prediction market contracts on Polygon
 *     NOT a price exchange — operates independently via polymarket/client.ts
 *
 * Auto-detection:
 *   AJIKE identifies market type from the symbol string itself:
 *     "BTCUSDT"         → linear perp (Bybit default)
 *     "BTC"             → spot
 *     "BTCUSD"          → inverse perp
 *     "BTC-28MAR25-C"   → option
 *     "BTCUSDT-250328"  → quarterly future
 *     "BTC/USDT"        → spot (universal format)
 *
 *   Overrideable: user can say "buy BTC spot" or "short ETH perp"
 */

// bybit client import — not needed in this file

import { logger }                      from "../lib/logger";

// ── Market type detection ─────────────────────────────────────────────────────
export type MarketCategory =
  | "linear"    // USDT-margined perp (Bybit)
  | "inverse"   // Coin-margined perp (Bybit)
  | "spot"      // Spot buy/sell
  | "option"    // Options contract
  | "future"    // Quarterly delivery futures
  | "margin"    // Margin spot
  | "prediction"; // Polymarket binary

export function detectMarketCategory(symbol: string, _exchangeHint?: string): MarketCategory {
  const s = symbol.toUpperCase().trim();

  // Options: contain expiry + strike + C/P (e.g. BTC-28MAR25-80000-C)
  if (/\d{4,}-[CP]$/.test(s) || /\d{2}[A-Z]{3}\d{2}.*[CP]$/.test(s)) return "option";

  // Quarterly futures: symbol with date suffix (e.g. BTCUSDT-250328, BTCUSD_250328)
  if (/[_-]\d{6}$/.test(s)) return "future";

  // Inverse perps: base is BTC/ETH without USDT (e.g. BTCUSD)
  if (s.endsWith("USD") && !s.endsWith("USDT")) return "inverse";

  // Spot: plain coin name, or slash format BTC/USDT
  if (!s.includes("USDT") && !s.includes("USD") && s.length <= 6) return "spot";
  if (s.includes("/")) return "spot"; // BTC/USDT style

  // Default: USDT perpetual
  return "linear";
}

// ── Symbol normalizer ─────────────────────────────────────────────────────────
export function normalizeSymbol(raw: string, category: MarketCategory, exchange: string): string {
  const s = raw.toUpperCase().replace(/\//g, "").trim();
  if (exchange === "bybit") {
    if (category === "spot" && !s.endsWith("USDT")) return `${s}USDT`;
    return s;
  }
  // ccxt universal format
  if (category === "spot")    return s.endsWith("USDT") ? `${s.slice(0,-4)}/USDT` : `${s}/USDT`;
  if (category === "future")  return s.endsWith("USDT") ? `${s.slice(0,-4)}/USDT:USDT-${s.split("-")[1] ?? ""}` : s;
  if (category === "option")  return s; // pass-through, exchange handles it
  // swap/margin
  return s.endsWith("USDT") ? `${s.slice(0,-4)}/USDT:USDT` : s;
}

// ── Bybit multi-market order placer ─────────────────────────────────────────
export async function bybitPlaceOrder(params: {
  creds: { apiKey: string; apiSecret: string; testnet: boolean };
  symbol: string;
  side: "Buy" | "Sell";
  qty: string;
  category?: MarketCategory;
  orderType?: "Market" | "Limit";
  price?: string;
  reduceOnly?: boolean;
  timeInForce?: string;
}): Promise<unknown> {
  const { creds, symbol, side, qty, category = "linear", orderType = "Market", price, reduceOnly, timeInForce } = params;

  // Map our category to Bybit v5 category param
  const bybitCategory: "linear" | "inverse" | "spot" | "option" =
    category === "future" ? "linear" :  // Bybit quarterly futures use same category as linear
    category === "margin" ? "spot"   :  // Margin trades go through spot endpoint
    category as any;

  const body: Record<string, unknown> = {
    category: bybitCategory,
    symbol:   symbol.toUpperCase(),
    side,
    orderType,
    qty,
  };

  if (price)       body["price"]       = price;
  if (reduceOnly)  body["reduceOnly"]  = reduceOnly;
  if (timeInForce) body["timeInForce"] = timeInForce;

  // Spot orders don't use leverage — skip setLeverage for spot
  // Options need specific params (iv, triggerDirection etc) — handled separately

  try {
    const { RestClientV5 } = await import("bybit-api");
    const client = new RestClientV5({
      key:     creds.apiKey,
      secret:  creds.apiSecret,
      testnet: creds.testnet,
    });
    const res = await client.submitOrder(body as any);
    if (res.retCode !== 0) throw new Error(`Bybit order failed: ${res.retMsg} (${res.retCode})`);
    logger.info({ symbol, side, qty, category: bybitCategory }, "[router] Bybit order placed");
    return res.result;
  } catch (err) {
    logger.error({ err, symbol, side, qty }, "[router] Bybit order error");
    throw err;
  }
}

// ── ccxt multi-market order placer ─────────────────────────────────────────
const CCXT_TYPE_MAP: Record<MarketCategory, string> = {
  linear:     "swap",
  inverse:    "swap",
  spot:       "spot",
  option:     "option",
  future:     "future",
  margin:     "margin",
  prediction: "spot",
};

export async function ccxtPlaceOrder(params: {
  exchange: string;
  creds: { apiKey: string; apiSecret: string; testnet: boolean };
  symbol: string;
  side: "buy" | "sell";
  qty: number;
  category?: MarketCategory;
  orderType?: "market" | "limit";
  price?: number;
}): Promise<unknown> {
  const { exchange, creds, symbol, side, qty, category = "linear", orderType = "market", price } = params;

  const ccxtType = CCXT_TYPE_MAP[category];
  const normalizedSymbol = normalizeSymbol(symbol, category, exchange);

  try {
    const ccxt = await import("ccxt");
    const Ctor = (ccxt as any)[exchange];
    if (!Ctor) throw new Error(`Exchange ${exchange} not supported by ccxt`);

    const client = new Ctor({
      apiKey: creds.apiKey,
      secret: creds.apiSecret,
      enableRateLimit: true,
      options: { defaultType: ccxtType },
    });

    if (creds.testnet) {
      try { client.setSandboxMode(true); } catch {}
    }

    const order = await client.createOrder(normalizedSymbol, orderType, side, qty, price);
    logger.info({ exchange, symbol: normalizedSymbol, side, qty, ccxtType }, "[router] ccxt order placed");
    return order;
  } catch (err) {
    logger.error({ err, exchange, symbol, side, qty }, "[router] ccxt order error");
    throw err;
  }
}

// ── Universal balance fetcher (all market types) ──────────────────────────────
export async function getUniversalBalances(params: {
  exchange: "bybit" | string;
  creds: { apiKey: string; apiSecret: string; testnet: boolean };
}): Promise<{ spot: number; perp: number; option: number; totalUsd: number }> {
  const { exchange, creds } = params;

  if (exchange === "bybit") {
    try {
      const { RestClientV5 } = await import("bybit-api");
      const client = new RestClientV5({ key: creds.apiKey, secret: creds.apiSecret, testnet: creds.testnet });

      const [unified, spot] = await Promise.allSettled([
        client.getWalletBalance({ accountType: "UNIFIED" }),
        client.getWalletBalance({ accountType: "SPOT" }),
      ]);

      let spotBal = 0, perpBal = 0, optionBal = 0;

      if (unified.status === "fulfilled" && unified.value.retCode === 0) {
        const list = unified.value.result.list[0];
        if (list) {
          perpBal   = parseFloat(list.totalMarginBalance ?? "0");
          optionBal = parseFloat((list as any).totalOptionValue  ?? "0");
        }
      }
      if (spot.status === "fulfilled" && spot.value.retCode === 0) {
        const list = spot.value.result.list[0];
        if (list) spotBal = parseFloat(list.totalEquity ?? "0");
      }

      return { spot: spotBal, perp: perpBal, option: optionBal, totalUsd: spotBal + perpBal + optionBal };
    } catch (err) {
      logger.warn({ err }, "[router] Bybit balance fetch failed");
      return { spot: 0, perp: 0, option: 0, totalUsd: 0 };
    }
  }

  // ccxt fallback
  try {
    const ccxt = await import("ccxt");
    const Ctor = (ccxt as any)[exchange];
    const client = new Ctor({ apiKey: creds.apiKey, secret: creds.apiSecret, enableRateLimit: true });
    const [swapBal, spotBal] = await Promise.allSettled([
      client.fetchBalance({ type: "swap" }),
      client.fetchBalance({ type: "spot" }),
    ]);
    const perp = swapBal.status === "fulfilled" ? (swapBal.value?.USDT?.total ?? 0) : 0;
    const spot = spotBal.status === "fulfilled" ? (spotBal.value?.USDT?.total ?? 0) : 0;
    return { spot, perp, option: 0, totalUsd: spot + perp };
  } catch (err) {
    logger.warn({ err, exchange }, "[router] ccxt balance fetch failed");
    return { spot: 0, perp: 0, option: 0, totalUsd: 0 };
  }
}

// ── Universal symbol search ───────────────────────────────────────────────────
export function getBybitAllCategories(): string {
  return [
    "linear   — USDT perps: BTCUSDT, ETHUSDT, SOLUSDT...",
    "spot      — Spot: BTC, ETH, SOL, DOGE... (just say 'buy 0.01 BTC spot')",
    "inverse   — Coin-margined: BTCUSD, ETHUSD (settled in base coin)",
    "option    — Options: BTC-28MAR25-80000-C (call), BTC-28MAR25-70000-P (put)",
  ].join("\n");
}

// ── Polymarket info (NOT a price exchange — prediction market) ────────────────
export function getPolymarketInfo(): string {
  return [
    "Polymarket = binary prediction market (YES/NO contracts)",
    "Examples: 'Will BTC exceed $150k by Dec 2025?' → buy YES shares",
    "Settlement: if event happens, YES pays $1.00 per share. NO pays $0.",
    "Uses Polygon (MATIC) chain. Already integrated via polymarket/client.ts.",
    "To trade: user provides Polygon wallet, selects market, buys YES/NO.",
  ].join("\n");
}
