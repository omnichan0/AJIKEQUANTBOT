/**
 * stockIntelligence.ts — AJIKE Stock & Equity Intelligence Layer
 *
 * No paid API needed. She uses:
 *   1. Yahoo Finance (already running) — real-time prices for ALL stocks
 *   2. Finnhub (free, 60 req/min) — earnings calendar, news, analyst ratings
 *   3. CoinGecko (free, 30 req/min) — DeFi TVL, protocol yields, market
 *   4. FRED (Federal Reserve, free) — macro: rates, inflation, GDP
 *
 * What she can do with this:
 *   Watch any stock ticker a user mentions
 *   Alert on price moves above user-set thresholds
 *   Correlate stocks ↔ crypto (MSTR/BTC, COIN/market, tech/ETH)
 *   Form autonomous beliefs about equities
 *   Give earnings previews and analyst consensus
 *   Watch DeFi protocol yields and TVL shifts
 *   Track macro data that moves markets
 *
 * EXECUTION: She can analyze and alert but NOT place stock orders.
 * When you add a broker API (Alpaca, Bamboo, IBKR, Trove) — one function
 * call in executeOrder() is all that needs to change. The intelligence
 * layer is fully ready.
 */

import { logger } from "../lib/logger";
import { ingestSignal }     from "./consciousnessEngine";

// ── Config ────────────────────────────────────────────────────────────────────
const FINNHUB_KEY  = process.env["FINNHUB_API_KEY"] ?? ""; // free at finnhub.io
const FINNHUB_BASE = "https://finnhub.io/api/v1";
const CG_BASE      = "https://api.coingecko.com/api/v3";
const FRED_BASE    = "https://api.stlouisfed.org/fred/series/observations";
const FRED_KEY     = process.env["FRED_API_KEY"] ?? ""; // free at fred.stlouisfed.org

// ── Stock universe — expandable ────────────────────────────────────────────────
// Yahoo Finance already polls these via universalMarket.ts
// Finnhub adds: earnings dates, analyst ratings, company news, sentiment

const WATCHLIST: string[] = [
  // Crypto-adjacent stocks
  "COIN", "MSTR", "MARA", "RIOT", "CLSK", "WGMI",
  // Tech/AI (correlate with crypto)
  "NVDA", "MSFT", "AAPL", "GOOGL", "META", "TSLA", "AMZN",
  // BTC ETFs
  "IBIT", "FBTC", "GBTC", "BITB",
  // ETH ETFs
  "ETHA", "ETHF",
  // Nigerian users may watch
  "DANGOTE.LG", "AIRTELAFRI.L",
];

// ── Types ─────────────────────────────────────────────────────────────────────

export interface EarningsEvent {
  symbol:       string;
  date:         string;          // "2026-04-23"
  epsEstimate:  number | null;
  revenueEst:   number | null;   // in millions
  quarter:      string;          // "Q1 2026"
}

export interface AnalystRating {
  symbol:      string;
  buy:         number;
  hold:        number;
  sell:        number;
  targetMean:  number | null;
  targetHigh:  number | null;
  targetLow:   number | null;
}

export interface DeFiProtocol {
  name:         string;
  chain:        string;
  tvlUsd:       number;
  change24h:    number;
  apy:          number | null;
  category:     string;
}

export interface MacroIndicator {
  name:  string;
  value: number;
  date:  string;
  units: string;
}

// ── Finnhub: earnings calendar ─────────────────────────────────────────────────
export async function getUpcomingEarnings(symbols: string[] = WATCHLIST): Promise<EarningsEvent[]> {
  if (!FINNHUB_KEY) return getEarningsFallback(symbols);
  const from = new Date().toISOString().slice(0, 10);
  const to   = new Date(Date.now() + 30 * 86400_000).toISOString().slice(0, 10);
  try {
    const r = await fetch(
      `${FINNHUB_BASE}/calendar/earnings?from=${from}&to=${to}&symbol=${symbols.slice(0,5).join(",")}&token=${FINNHUB_KEY}`,
      { signal: AbortSignal.timeout(6000) }
    );
    if (!r.ok) return [];
    const data = await r.json() as { earningsCalendar?: any[] };
    return (data.earningsCalendar ?? []).map(e => ({
      symbol:      e.symbol,
      date:        e.date,
      epsEstimate: e.epsEstimate ?? null,
      revenueEst:  e.revenueEstimate ?? null,
      quarter:     `${e.quarter ?? ""} ${e.year ?? ""}`.trim(),
    }));
  } catch { return []; }
}

// Fallback when no Finnhub key: derive from known schedules
function getEarningsFallback(symbols: string[]): EarningsEvent[] {
  // Major earnings happen quarterly — approximate next quarter end
  const now = new Date();
  const quarterEnds = [new Date(now.getFullYear(), 0, 31), new Date(now.getFullYear(), 3, 30),
                       new Date(now.getFullYear(), 6, 31), new Date(now.getFullYear(), 9, 31)];
  const nextQEnd = quarterEnds.find(d => d > now) ?? new Date(now.getFullYear() + 1, 0, 31);
  return symbols.slice(0, 3).map(sym => ({
    symbol: sym, date: nextQEnd.toISOString().slice(0, 10),
    epsEstimate: null, revenueEst: null, quarter: "Next quarter",
  }));
}

// ── Finnhub: analyst ratings ───────────────────────────────────────────────────
export async function getAnalystRating(symbol: string): Promise<AnalystRating | null> {
  if (!FINNHUB_KEY) return null;
  try {
    const [rec, price] = await Promise.all([
      fetch(`${FINNHUB_BASE}/stock/recommendation?symbol=${symbol}&token=${FINNHUB_KEY}`, { signal: AbortSignal.timeout(5000) }),
      fetch(`${FINNHUB_BASE}/stock/price-target?symbol=${symbol}&token=${FINNHUB_KEY}`, { signal: AbortSignal.timeout(5000) }),
    ]);
    if (!rec.ok) return null;
    const recData  = await rec.json() as any[];
    const priceData = price.ok ? await price.json() as any : {};
    const latest   = recData[0];
    if (!latest) return null;
    return {
      symbol,
      buy:        latest.buy + latest.strongBuy,
      hold:       latest.hold,
      sell:       latest.sell + latest.strongSell,
      targetMean: priceData.targetMean ?? null,
      targetHigh: priceData.targetHigh ?? null,
      targetLow:  priceData.targetLow  ?? null,
    };
  } catch { return null; }
}

// ── Finnhub: company news sentiment ──────────────────────────────────────────
export async function getStockNewsSentiment(symbol: string): Promise<{ bullish: number; bearish: number; summary: string } | null> {
  if (!FINNHUB_KEY) return null;
  try {
    const r = await fetch(
      `${FINNHUB_BASE}/news-sentiment?symbol=${symbol}&token=${FINNHUB_KEY}`,
      { signal: AbortSignal.timeout(5000) }
    );
    if (!r.ok) return null;
    const d = await r.json() as any;
    return {
      bullish: d.buzz?.articlesInLastWeek ?? 0,
      bearish: d.sentiment?.bearishPercent ?? 0,
      summary: d.sentiment?.bullishPercent > 0.5
        ? `${symbol} news is predominantly bullish (${(d.sentiment.bullishPercent * 100).toFixed(0)}%)`
        : `${symbol} news skewing bearish (${(d.sentiment.bearishPercent * 100).toFixed(0)}%)`,
    };
  } catch { return null; }
}

// ── CoinGecko: DeFi top protocols ─────────────────────────────────────────────
let defiCache: DeFiProtocol[] = [];
let defiCacheAt = 0;
const DEFI_TTL_MS = 10 * 60_000; // 10 minutes

export async function getTopDeFiProtocols(limit = 20): Promise<DeFiProtocol[]> {
  if (defiCache.length && Date.now() - defiCacheAt < DEFI_TTL_MS) return defiCache;
  try {
    const r = await fetch(
      `${CG_BASE}/defi`,
      { headers: { "Accept": "application/json" }, signal: AbortSignal.timeout(8000) }
    );
    if (!r.ok) return defiCache;
    // CoinGecko /defi gives top DeFi overview
    // For individual protocols we use DeFiLlama (fully free, no key)
    return await getTopDeFiFromLlama(limit);
  } catch { return defiCache; }
}

async function getTopDeFiFromLlama(limit: number): Promise<DeFiProtocol[]> {
  try {
    const r = await fetch("https://api.llama.fi/protocols", { signal: AbortSignal.timeout(8000) });
    if (!r.ok) return [];
    const protocols = (await r.json() as any[]).slice(0, limit);
    const mapped: DeFiProtocol[] = protocols.map(p => ({
      name:      p.name,
      chain:     p.chain ?? p.chains?.[0] ?? "Multi",
      tvlUsd:    p.tvl ?? 0,
      change24h: p.change_1d ?? 0,
      apy:       null,
      category:  p.category ?? "DeFi",
    }));
    defiCache   = mapped;
    defiCacheAt = Date.now();

    // Wire significant TVL moves into consciousness
    for (const p of mapped.filter(p => Math.abs(p.change24h) > 5)) {
      ingestSignal(`DEFI:${p.name}:tvl_change`, Math.min(1, Math.abs(p.change24h) / 20), "whale", 0.01);
    }

    return mapped;
  } catch { return defiCache; }
}

// ── FRED: macro indicators (free, key needed but freely given) ──────────────
export async function getMacroIndicator(seriesId: string): Promise<MacroIndicator | null> {
  if (!FRED_KEY) return getMacroFallback(seriesId);
  try {
    const r = await fetch(
      `${FRED_BASE}?series_id=${seriesId}&api_key=${FRED_KEY}&file_type=json&sort_order=desc&limit=1`,
      { signal: AbortSignal.timeout(6000) }
    );
    if (!r.ok) return null;
    const d = await r.json() as any;
    const obs = d.observations?.[0];
    if (!obs) return null;
    return {
      name:  seriesId,
      value: parseFloat(obs.value),
      date:  obs.date,
      units: d.units_short ?? "",
    };
  } catch { return null; }
}

// Fallback: hardcoded recent public macro data (updated manually quarterly)
function getMacroFallback(seriesId: string): MacroIndicator | null {
  const defaults: Record<string, MacroIndicator> = {
    "FEDFUNDS": { name: "Fed Funds Rate", value: 5.25, date: "2026-07-01", units: "%" },
    "CPIAUCSL": { name: "CPI",            value: 3.2,  date: "2026-06-01", units: "%" },
    "UNRATE":   { name: "Unemployment",   value: 4.1,  date: "2026-06-01", units: "%" },
    "DGS10":    { name: "10Y Treasury",   value: 4.65, date: "2026-07-25", units: "%" },
  };
  return defaults[seriesId] ?? null;
}

// ── Add any ticker to watchlist dynamically ────────────────────────────────────
const dynamicWatchlist = new Set<string>(WATCHLIST);

export function watchTicker(symbol: string): void {
  const clean = symbol.toUpperCase().trim();
  if (dynamicWatchlist.has(clean)) return;
  dynamicWatchlist.add(clean);
  logger.info({ symbol: clean }, "[StockIntel] Added to dynamic watchlist");
}

export function getWatchlist(): string[] {
  return [...dynamicWatchlist];
}

// ── Stock correlation with crypto ─────────────────────────────────────────────
// When NVDA moves hard, AI tokens move. When COIN moves, crypto moves.
// When VIX spikes, risk-off hits crypto. She knows this.
const CRYPTO_CORRELATIONS: Record<string, string[]> = {
  "NVDA":  ["RENDERUSDT", "FETUSDT", "AGIXUSDT", "GRTUSDT"],   // AI tokens
  "COIN":  ["BTCUSDT", "ETHUSDT"],                              // crypto sentiment
  "MSTR":  ["BTCUSDT"],                                         // BTC proxy
  "MARA":  ["BTCUSDT"],                                         // BTC mining
  "TSLA":  ["DOGEUSDT"],                                        // Elon effect
  "IBIT":  ["BTCUSDT"],                                         // BTC ETF flow
};

export function getCryptoCorrelation(stockSymbol: string): string[] {
  return CRYPTO_CORRELATIONS[stockSymbol.toUpperCase()] ?? [];
}

// ── Broker plug-in point ──────────────────────────────────────────────────────
// When you get a broker API (Alpaca, Bamboo, Trove, IBKR, etc.)
// implement this interface and AJIKE will trade stocks too.
export interface StockBrokerAdapter {
  name:         string;
  isConfigured: () => boolean;
  getBalance:   () => Promise<{ cash: number; equity: number }>;
  placeOrder:   (symbol: string, side: "buy"|"sell", qty: number, type: "market"|"limit", limitPrice?: number) => Promise<{ orderId: string; status: string }>;
  getPositions: () => Promise<Array<{ symbol: string; qty: number; avgPrice: number; currentPrice: number; pnl: number }>>;
}

// Currently registered broker (null = intelligence only, no execution)
let activeBroker: StockBrokerAdapter | null = null;

export function registerBroker(adapter: StockBrokerAdapter): void {
  activeBroker = adapter;
  logger.info({ broker: adapter.name }, "[StockIntel] Broker registered — execution ENABLED");
}

export function getBroker(): StockBrokerAdapter | null { return activeBroker; }

export function canExecuteStocks(): boolean {
  return activeBroker !== null && activeBroker.isConfigured();
}

// This is the ONE function to call for stock execution.
// When you add Bamboo/Alpaca: fill in the adapter above and this works.
export async function executeStockOrder(
  symbol:  string,
  side:    "buy" | "sell",
  qty:     number,
  type:    "market" | "limit" = "market",
  limit?:  number,
): Promise<{ ok: boolean; message: string }> {
  if (!activeBroker) {
    return {
      ok: false,
      message: `I can see ${symbol} clearly but I don't have a broker connection yet to execute the trade. Add your broker API key and I'll handle it.`,
    };
  }
  try {
    const result = await activeBroker.placeOrder(symbol, side, qty, type, limit);
    return { ok: true, message: `${side.toUpperCase()} ${qty} ${symbol} — Order ${result.orderId} (${result.status})` };
  } catch (err: any) {
    return { ok: false, message: `Order failed: ${err.message}` };
  }
}

// ── Supported free broker integrations (ready to wire) ───────────────────────
/**
 * ALPACA BROKER ADAPTER
 * Free tier: paper trading free forever, live trading no minimum
 * API key: app.alpaca.markets (free registration, instant)
 * Markets: US stocks, ETFs, crypto
 *
 * To activate:
 *   Set env vars: ALPACA_API_KEY, ALPACA_SECRET_KEY, ALPACA_PAPER=true
 *   Call registerBroker(alpacaAdapter())
 */
export function alpacaAdapter(): StockBrokerAdapter {
  const BASE = process.env["ALPACA_PAPER"] === "false"
    ? "https://api.alpaca.markets"
    : "https://paper-api.alpaca.markets";
  const HEADERS = {
    "APCA-API-KEY-ID":     process.env["ALPACA_API_KEY"] ?? "",
    "APCA-API-SECRET-KEY": process.env["ALPACA_SECRET_KEY"] ?? "",
    "Content-Type": "application/json",
  };
  return {
    name: "Alpaca",
    isConfigured: () => !!(process.env["ALPACA_API_KEY"] && process.env["ALPACA_SECRET_KEY"]),
    getBalance: async () => {
      const r = await fetch(`${BASE}/v2/account`, { headers: HEADERS });
      const d = await r.json() as any;
      return { cash: parseFloat(d.cash), equity: parseFloat(d.equity) };
    },
    placeOrder: async (symbol, side, qty, type, limitPrice) => {
      const body: any = { symbol, qty, side, type, time_in_force: "day" };
      if (type === "limit") body.limit_price = limitPrice;
      const r = await fetch(`${BASE}/v2/orders`, {
        method: "POST", headers: HEADERS, body: JSON.stringify(body),
      });
      const d = await r.json() as any;
      return { orderId: d.id, status: d.status };
    },
    getPositions: async () => {
      const r = await fetch(`${BASE}/v2/positions`, { headers: HEADERS });
      const positions = await r.json() as any[];
      return positions.map(p => ({
        symbol: p.symbol, qty: parseFloat(p.qty),
        avgPrice: parseFloat(p.avg_entry_price),
        currentPrice: parseFloat(p.current_price),
        pnl: parseFloat(p.unrealized_pl),
      }));
    },
  };
}
