/**
 * ORDER FLOW IMBALANCE (OFI) ENGINE
 * Methodology: Used by Renaissance Technologies, Two Sigma, Virtu Financial
 * Measures real-time buying vs selling pressure from L2 order book dynamics.
 * NOT price-based. Measures actual flow of limit orders, cancellations, market fills.
 * Signal z > +2.0 = strong buy pressure. z < -2.0 = strong sell pressure.
 */
import { logger } from "../lib/logger";

export interface L2Level { price: number; size: number; }
export interface L2Snapshot { bids: L2Level[]; asks: L2Level[]; ts: number; }

interface OFIState {
  prevBestBid: number; prevBidSize: number;
  prevBestAsk: number; prevAskSize: number;
  window: number[];  // rolling 1s OFI values
  windowMs: number;
}

const states = new Map<string, OFIState>();
const WINDOW_SECONDS = 300; // 5-minute rolling z-score window
const Z_BUY_THRESHOLD  = 2.0;
const Z_SELL_THRESHOLD = -2.0;

export type OFISignal = "BUY" | "SELL" | "NEUTRAL";

export interface OFIResult {
  symbol: string;
  rawOFI: number;
  normalizedZ: number;
  signal: OFISignal;
  buyPressure: number;  // 0..1
  sellPressure: number; // 0..1
  ts: number;
}

/**
 * Feed a new L2 snapshot into the OFI engine.
 * Call this every time the order book updates (WebSocket tick).
 */
export function ingestL2Tick(symbol: string, snap: L2Snapshot): OFIResult {
  if (!snap.bids.length || !snap.asks.length) {
    return { symbol, rawOFI: 0, normalizedZ: 0, signal: "NEUTRAL", buyPressure: 0.5, sellPressure: 0.5, ts: snap.ts };
  }

  const bestBid = snap.bids[0]!;
  const bestAsk = snap.asks[0]!;

  let state = states.get(symbol);
  if (!state) {
    state = {
      prevBestBid: bestBid.price, prevBidSize: bestBid.size,
      prevBestAsk: bestAsk.price, prevAskSize: bestAsk.size,
      window: [], windowMs: snap.ts,
    };
    states.set(symbol, state);
    return { symbol, rawOFI: 0, normalizedZ: 0, signal: "NEUTRAL", buyPressure: 0.5, sellPressure: 0.5, ts: snap.ts };
  }

  // ── Delta Bid (ΔB) ─────────────────────────────────────────────────────────
  let deltaBid = 0;
  if (bestBid.price > state.prevBestBid) {
    deltaBid = bestBid.size;                          // price rose — new bid level
  } else if (bestBid.price === state.prevBestBid) {
    deltaBid = bestBid.size - state.prevBidSize;      // same level — size change
  } else {
    deltaBid = -state.prevBidSize;                    // price dropped — old level gone
  }

  // ── Delta Ask (ΔA) ─────────────────────────────────────────────────────────
  let deltaAsk = 0;
  if (bestAsk.price < state.prevBestAsk) {
    deltaAsk = bestAsk.size;                          // ask dropped — new ask level
  } else if (bestAsk.price === state.prevBestAsk) {
    deltaAsk = bestAsk.size - state.prevAskSize;      // same level — size change
  } else {
    deltaAsk = -state.prevAskSize;                    // ask rose — old level gone
  }

  const rawOFI = deltaBid - deltaAsk;  // en = ΔB - ΔA

  // Update state
  state.prevBestBid = bestBid.price; state.prevBidSize = bestBid.size;
  state.prevBestAsk = bestAsk.price; state.prevAskSize = bestAsk.size;

  // Aggregate into rolling 5-min window
  state.window.push(rawOFI);
  // Prune values older than WINDOW_SECONDS
  if (state.window.length > WINDOW_SECONDS * 100) {  // ~100 ticks/s max
    state.window.splice(0, state.window.length - WINDOW_SECONDS * 100);
  }

  // ── Rolling Z-Score normalization ─────────────────────────────────────────
  const n = state.window.length;
  const mean = state.window.reduce((s, v) => s + v, 0) / n;
  const variance = state.window.reduce((s, v) => s + (v - mean) ** 2, 0) / n;
  const std = Math.sqrt(variance) || 1;
  const normalizedZ = (rawOFI - mean) / std;

  // ── Signal ────────────────────────────────────────────────────────────────
  let signal: OFISignal = "NEUTRAL";
  if (normalizedZ >= Z_BUY_THRESHOLD) signal = "BUY";
  else if (normalizedZ <= Z_SELL_THRESHOLD) signal = "SELL";

  // Sigmoid-normalize for buy/sell pressure display
  const sigmoid = (x: number) => 1 / (1 + Math.exp(-x * 0.5));
  const buyPressure = sigmoid(normalizedZ);
  const sellPressure = 1 - buyPressure;

  if (signal !== "NEUTRAL") {
    logger.info({ symbol, normalizedZ: normalizedZ.toFixed(2), signal }, "[OFI] Signal generated");
  }

  return { symbol, rawOFI, normalizedZ, signal, buyPressure, sellPressure, ts: snap.ts };
}

/** Get current OFI pressure summary for a symbol */
export function getOFIPressure(symbol: string): { buyPressure: number; sellPressure: number; z: number } {
  const state = states.get(symbol);
  if (!state || !state.window.length) return { buyPressure: 0.5, sellPressure: 0.5, z: 0 };
  const n = state.window.length;
  const mean = state.window.reduce((s, v) => s + v, 0) / n;
  const variance = state.window.reduce((s, v) => s + (v - mean) ** 2, 0) / n;
  const std = Math.sqrt(variance) || 1;
  const z = (state.window.at(-1)! - mean) / std;
  const sigmoid = (x: number) => 1 / (1 + Math.exp(-x * 0.5));
  return { buyPressure: sigmoid(z), sellPressure: 1 - sigmoid(z), z };
}

// ── Human-readable command wrapper ─────────────────────────────────────────
export function analyze(symbol: string): string {
  const r = getOFIPressure(symbol);
  const trend = r.z > 1 ? "🟢 BUY pressure dominant" : r.z < -1 ? "🔴 SELL pressure dominant" : "⚪ Balanced";
  return [
    `*Order Flow Imbalance — ${symbol}*`,
    `Buy Pressure: ${r.buyPressure.toFixed(2)}`,
    `Sell Pressure: ${r.sellPressure.toFixed(2)}`,
    `OFI Z-Score: ${r.z.toFixed(3)}`,
    `Signal: ${trend}`,
  ].join("\n");
}
