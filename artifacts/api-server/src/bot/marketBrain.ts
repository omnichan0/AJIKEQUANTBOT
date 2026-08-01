/**
 * AJIKE Market Brain — the engine that accumulates ALL market intelligence
 * into a queryable live state so AJIKE can "vibe" about what she's seeing.
 *
 * She doesn't just react to user messages — she's always watching:
 *   • Real-time Bybit trade tape (block trades, velocity, aggressor bias)
 *   • Liquidation cascade events (when whales get wiped)
 *   • Order book imbalance signals (whale walls forming or pulling)
 *   • Oracle lag signals (latency arb windows opening)
 *   • GDELT/OSINT intelligence (macro events)
 *
 * When chat context is built, `getMarketBrainContext()` injects a live
 * market pulse into AJIKE's prompt so she can say things like:
 *   "I'm watching a $1.8M ETH liquidation cascade right now..."
 *   "BTC is showing unusual bid pressure at Bybit — HL is lagging 0.28%"
 *   "Something just hit SOL hard — 600 contracts sold in 4 seconds"
 */

import { tradeBus, type PublicTrade, type LiquidationEvent } from "./platforms/bybitTradeFeed";
import { ingestSignal, updateBelief } from "./consciousnessEngine";
import { intelBus }                                          from "../ws/intelligenceStream";
import { logger }                                            from "../lib/logger";

// ── Types ─────────────────────────────────────────────────────────────────────

export interface BlockTradeEvent {
  symbol:    string;
  side:      "Buy" | "Sell";
  price:     number;
  valueUsd:  number;
  ts:        number;
}

export interface LiquidationBurst {
  symbol:    string;
  side:      "Buy" | "Sell";     // side of the position that got liquidated
  totalUsd:  number;             // combined value of all liq events in burst
  count:     number;             // how many individual liquidations
  ts:        number;
}

export interface AggressorPressure {
  symbol:     string;
  bias:       "buy" | "sell" | "neutral";
  buyVolUsd:  number;
  sellVolUsd: number;
  ratio:      number;  // 0-1, > 0.6 = strong buy pressure, < 0.4 = strong sell
  window:     number;  // seconds over which this was measured
}

interface MarketBrainState {
  blockTrades:          BlockTradeEvent[];     // last 20 block trades (> $100k)
  liquidationBursts:    LiquidationBurst[];    // last 10 liq events
  aggressorPressure:    Map<string, AggressorPressure>; // per-symbol
  significantMoves:     string[];              // recent notable strings for AJIKE
  lastUpdated:          number;
}

// ── Module state ──────────────────────────────────────────────────────────────

const state: MarketBrainState = {
  blockTrades:       [],
  liquidationBursts: [],
  aggressorPressure: new Map(),
  significantMoves:  [],
  lastUpdated:       0,
};

// Rolling volume window per symbol (last 60 s)
const volumeWindows = new Map<string, { buy: number; sell: number; ts: number }[]>();

const BLOCK_THRESHOLD_USD  = 50_000;   // $50k = block trade
const LIQ_ALERT_USD        = 25_000;   // $25k = notable liquidation (was $50k)
const VOLUME_WINDOW_S      = 60;       // 60-second rolling window for pressure

// ── Trade tape processing ─────────────────────────────────────────────────────

function onTrade(t: PublicTrade) {
  // Rolling volume window
  const now = Date.now();
  let win = volumeWindows.get(t.symbol);
  if (!win) { win = []; volumeWindows.set(t.symbol, win); }

  win.push({ buy: t.side === "Buy" ? t.value : 0, sell: t.side === "Sell" ? t.value : 0, ts: now });

  // Prune window
  const cutoff = now - VOLUME_WINDOW_S * 1000;
  while (win.length > 0 && win[0]!.ts < cutoff) win.shift();

  // Compute aggressor pressure
  let buyVol = 0; let sellVol = 0;
  for (const entry of win) { buyVol += entry.buy; sellVol += entry.sell; }
  const total = buyVol + sellVol;
  if (total > 0) {
    const ratio = buyVol / total;
    const bias: AggressorPressure["bias"] = ratio > 0.62 ? "buy" : ratio < 0.38 ? "sell" : "neutral";
    state.aggressorPressure.set(t.symbol, {
      symbol: t.symbol, bias, buyVolUsd: buyVol, sellVolUsd: sellVol, ratio, window: VOLUME_WINDOW_S,
    });
  }

  // Block trade alert
  if (t.isBlock || t.value >= BLOCK_THRESHOLD_USD) {
    const ev: BlockTradeEvent = { symbol: t.symbol, side: t.side, price: t.price, valueUsd: t.value, ts: t.ts };
    // Wire block trade into consciousness neural field
  try {
    const direction: "bullish" | "bearish" = t.side === "Buy" ? "bullish" : "bearish";
    ingestSignal(`${t.symbol}:block_trade`, Math.min(1, t.value / 500_000), "whale", 0.01);
    updateBelief(t.symbol, direction, `$${(t.value/1000).toFixed(0)}k block ${t.side.toLowerCase()} on Bybit tape`, 0.3);
  } catch { /* best-effort */ }
  state.blockTrades.unshift(ev);
    if (state.blockTrades.length > 20) state.blockTrades.length = 20;

    const usdStr = t.value >= 1_000_000
      ? `$${(t.value / 1_000_000).toFixed(2)}M`
      : `$${(t.value / 1_000).toFixed(0)}k`;
    const sym = t.symbol.replace("USDT", "");
    const dir = t.side === "Buy" ? "BID" : "OFFER";
    const note = `${sym}: ${usdStr} block ${dir} at ${t.price.toLocaleString()}`;
    pushSignificant(note);

    // Emit as intelligence event so miniapp sees it immediately
    intelBus.emit("intel", {
      source: "market",
      title:  `Block trade: ${note}`,
      url:    "",
      ts:     t.ts,
    });

    logger.info({ symbol: t.symbol, valueUsd: t.value, side: t.side }, "[MarketBrain] Block trade detected");
  }
}

// ── Liquidation processing ────────────────────────────────────────────────────

// Group liquidations by symbol within a 10-second window (cascade detection)
const liqAccum = new Map<string, { total: number; count: number; side: "Buy" | "Sell"; ts: number }>();

function onLiquidation(liq: LiquidationEvent) {
  const now = Date.now();
  const key = liq.symbol;

  let acc = liqAccum.get(key);
  if (!acc || now - acc.ts > 10_000) {
    acc = { total: 0, count: 0, side: liq.side, ts: now };
    liqAccum.set(key, acc);
  }
  acc.total += liq.value;
  acc.count++;
  acc.ts = now;

  if (acc.total >= LIQ_ALERT_USD) {
    const burst: LiquidationBurst = {
      symbol: liq.symbol, side: liq.side,
      totalUsd: acc.total, count: acc.count, ts: now,
    };
    state.liquidationBursts.unshift(burst);
    if (state.liquidationBursts.length > 10) state.liquidationBursts.length = 10;

    // Reset accumulator to avoid duplicate bursts
    liqAccum.delete(key);

    const sym    = liq.symbol.replace("USDT", "");
    const posStr = liq.side === "Sell" ? "LONG positions wiped" : "SHORT positions wiped";
    const usdStr = burst.totalUsd >= 1_000_000
      ? `$${(burst.totalUsd / 1_000_000).toFixed(2)}M`
      : `$${(burst.totalUsd / 1_000).toFixed(0)}k`;
    const note = `${sym}: ${usdStr} liquidated (${posStr})`;
    pushSignificant(note);

    intelBus.emit("intel", {
      source: "liquidation",
      title:  `Liquidation cascade: ${note}`,
      url:    "",
      ts:     now,
    });

    logger.info({ symbol: liq.symbol, totalUsd: burst.totalUsd, count: burst.count }, "[MarketBrain] Liquidation burst");
  }
}

// ── Significant moves ring ────────────────────────────────────────────────────

function pushSignificant(note: string) {
  state.significantMoves.unshift(note);
  if (state.significantMoves.length > 12) state.significantMoves.length = 12;
  state.lastUpdated = Date.now();
}

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * Returns a compact market-pulse string for injection into AJIKE's system context.
 * Called by buildContextBlock() every chat turn.
 */
export function getMarketBrainContext(): string {
  if (state.significantMoves.length === 0 && state.blockTrades.length === 0) return "";

  const parts: string[] = ["\n\nLIVE_MARKET_RADAR (what you are currently observing — reference naturally as your own awareness, don't quote this block verbatim):"];

  // Recent significant events
  if (state.significantMoves.length > 0) {
    parts.push(`Recent events (newest first):\n${state.significantMoves.slice(0, 6).map(m => `• ${m}`).join("\n")}`);
  }

  // Aggressor pressure for top symbols
  const pressures: string[] = [];
  for (const [sym, p] of state.aggressorPressure) {
    if (p.bias === "neutral") continue;
    if (p.buyVolUsd + p.sellVolUsd < 10_000) continue;
    const label = sym.replace("USDT", "");
    const pct = (p.ratio * 100).toFixed(0);
    pressures.push(`${label}: ${p.bias === "buy" ? "BUY" : "SELL"} pressure ${pct}% (last 60s)`);
    if (pressures.length >= 4) break;
  }
  if (pressures.length > 0) {
    parts.push(`Aggressor flow:\n${pressures.map(s => `• ${s}`).join("\n")}`);
  }

  return parts.join("\n");
}

export function getRecentBlockTrades(): BlockTradeEvent[] { return [...state.blockTrades]; }
export function getRecentLiquidationBursts(): LiquidationBurst[] { return [...state.liquidationBursts]; }
export function getAggressorPressure(symbol: string): AggressorPressure | undefined {
  return state.aggressorPressure.get(symbol);
}

// ── Lifecycle ─────────────────────────────────────────────────────────────────

let started = false;

export function startMarketBrain(): void {
  if (started) return;
  started = true;
  tradeBus.on("trade",       onTrade);
  tradeBus.on("liquidation", onLiquidation);
  logger.info("[MarketBrain] Started — watching trade tape + liquidations");
}

export function stopMarketBrain(): void {
  tradeBus.off("trade",       onTrade);
  tradeBus.off("liquidation", onLiquidation);
  started = false;
}
