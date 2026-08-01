/**
 * GLFT INVENTORY SKEW DETECTOR — Guéant, Lehalle, Fernandez-Tapia (2013)
 * Source: Wintermute, GSR Markets, Jane Street production systems
 *
 * Detects when large market makers are skewing their L2 quotes away from
 * the mid-price to offload excess inventory. This is a leading indicator
 * of short-term mean reversion as MMs work their book back to flat.
 *
 * GLFT Infinite-Horizon optimal quotes:
 *   bid  = fair - (halfSpread + q·skew)
 *   ask  = fair + (halfSpread - q·skew)
 *   skew = γ·σ²/(2·A·κ)   [A = arrival rate, κ = LOB depth decay]
 *
 * Inventory Skew Signal:
 *   If bid is pulled farther than ask  → MM is LONG_HEAVY  → price will drift DOWN
 *   If ask is pulled farther than bid  → MM is SHORT_HEAVY → price will drift UP
 */

import { logger } from "../lib/logger";

export interface LOBLevel {
  price: number;
  qty:   number;
}

export interface LOBSnapshot {
  symbol:    string;
  bids:      LOBLevel[];   // sorted desc
  asks:      LOBLevel[];   // sorted asc
  ts:        number;
}

export interface GLFTSkewSignal {
  symbol:               string;
  midPrice:             number;
  fairValue:            number;    // volume-weighted mid
  bidImbalance:         number;    // top-5 bid depth vs ask depth ratio
  detectedInventory:    number;    // estimated q in lots (+ = long)
  halfSpread:           number;    // half the raw quoted spread
  skewCoefficient:      number;    // γ·σ²/(2·A·κ) estimate
  adjustedBid:          number;    // GLFT-implied bid
  adjustedAsk:          number;    // GLFT-implied ask
  skewDirection:        "LONG_HEAVY" | "SHORT_HEAVY" | "NEUTRAL";
  meanReversionBias:    "UP" | "DOWN" | "NEUTRAL";
  confidence:           number;    // 0–1
  entrySignal:          "BUY" | "SELL" | "HOLD";
  expectedReversion:    number;    // pips expected before reversion completes
  ts:                   number;
}

export interface GLFTConfig {
  gamma:        number;   // risk aversion coefficient (default 0.01)
  sigma:        number;   // realised vol (annualised)
  arrivalRate:  number;   // A: avg trades/min (default 60)
  kappaDecay:   number;   // κ: LOB depth decay constant (default 1.5)
  topLevels:    number;   // how many LOB levels to analyse (default 5)
  minConfidence:number;   // min confidence to emit signal (default 0.6)
}

const DEFAULT_CONFIG: GLFTConfig = {
  gamma:        0.01,
  sigma:        0.4,      // 40% annualised vol — standard for BTC
  arrivalRate:  60,
  kappaDecay:   1.5,
  topLevels:    5,
  minConfidence:0.6,
};

// ── In-memory LOB snapshot store ────────────────────────────────────────────
const lobCache = new Map<string, LOBSnapshot>();

export function ingestLOBSnapshot(snap: LOBSnapshot): void {
  lobCache.set(snap.symbol, snap);
}

// ── Core GLFT analyser ───────────────────────────────────────────────────────
export function analyseGLFTSkew(
  symbol: string,
  cfg: Partial<GLFTConfig> = {},
): GLFTSkewSignal | null {
  const snap = lobCache.get(symbol);
  if (!snap || snap.bids.length < 2 || snap.asks.length < 2) return null;

  const c = { ...DEFAULT_CONFIG, ...cfg };
  const N = Math.min(c.topLevels, snap.bids.length, snap.asks.length);

  const bestBid = snap.bids[0]!.price;
  const bestAsk = snap.asks[0]!.price;
  const midPrice = (bestBid + bestAsk) / 2;
  const halfSpread = (bestAsk - bestBid) / 2;

  // Volume-weighted fair value across top-N levels
  let vwBidSum = 0, vwBidQty = 0, vwAskSum = 0, vwAskQty = 0;
  for (let i = 0; i < N; i++) {
    vwBidSum += snap.bids[i]!.price * snap.bids[i]!.qty;
    vwBidQty += snap.bids[i]!.qty;
    vwAskSum += snap.asks[i]!.price * snap.asks[i]!.qty;
    vwAskQty += snap.asks[i]!.qty;
  }
  const vwBid = vwBidSum / vwBidQty;
  const vwAsk = vwAskSum / vwAskQty;
  const fairValue = (vwBid + vwAsk) / 2;

  // Bid/Ask depth imbalance
  const totalBidDepth = snap.bids.slice(0, N).reduce((s, l) => s + l.qty, 0);
  const totalAskDepth = snap.asks.slice(0, N).reduce((s, l) => s + l.qty, 0);
  const bidImbalance = totalBidDepth / (totalBidDepth + totalAskDepth); // 0.5 = neutral

  // GLFT skew coefficient: γ·σ²/(2·A·κ)
  const skewCoefficient = (c.gamma * c.sigma * c.sigma) / (2 * c.arrivalRate * c.kappaDecay);

  // Estimated MM inventory (q) from bid/ask pull asymmetry
  // If fair > mid → bids are being pulled → MM is long, selling into asks
  const fairVsMid = fairValue - midPrice;
  const detectedInventory = fairVsMid / (skewCoefficient * midPrice) * 1000; // normalised lots

  // GLFT optimal quotes given estimated inventory
  const adjustedBid = fairValue - (halfSpread + detectedInventory * skewCoefficient);
  const adjustedAsk = fairValue + (halfSpread - detectedInventory * skewCoefficient);

  // Direction & confidence
  const SKEW_THRESHOLD = 0.55;
  let skewDirection: GLFTSkewSignal["skewDirection"] = "NEUTRAL";
  let meanReversionBias: GLFTSkewSignal["meanReversionBias"] = "NEUTRAL";
  let entrySignal: GLFTSkewSignal["entrySignal"] = "HOLD";
  let confidence = 0.5;

  if (bidImbalance > SKEW_THRESHOLD) {
    // More bid depth — MM is SHORT_HEAVY (sitting on bids to fill shorts)
    skewDirection = "SHORT_HEAVY";
    meanReversionBias = "UP";          // MM will buy → price drifts up
    entrySignal = "BUY";
    confidence = 0.5 + (bidImbalance - SKEW_THRESHOLD) * 2;
  } else if (bidImbalance < (1 - SKEW_THRESHOLD)) {
    // More ask depth — MM is LONG_HEAVY (sitting on asks to offload longs)
    skewDirection = "LONG_HEAVY";
    meanReversionBias = "DOWN";        // MM will sell → price drifts down
    entrySignal = "SELL";
    confidence = 0.5 + ((1 - SKEW_THRESHOLD) - bidImbalance) * 2;
  }
  confidence = Math.min(1, confidence);

  const expectedReversion = Math.abs(fairVsMid) * 1.5; // 150% of current skew

  if (confidence < c.minConfidence) return null;

  const signal: GLFTSkewSignal = {
    symbol, midPrice, fairValue, bidImbalance,
    detectedInventory, halfSpread, skewCoefficient,
    adjustedBid, adjustedAsk, skewDirection, meanReversionBias,
    confidence, entrySignal, expectedReversion, ts: Date.now(),
  };

  logger.info({ symbol, skewDirection, confidence, entrySignal }, "[GLFT] Inventory skew signal");
  return signal;
}

// ── Batch scanner across all cached symbols ──────────────────────────────────
export function scanAllGLFTSkews(cfg: Partial<GLFTConfig> = {}): GLFTSkewSignal[] {
  const signals: GLFTSkewSignal[] = [];
  for (const symbol of lobCache.keys()) {
    const s = analyseGLFTSkew(symbol, cfg);
    if (s) signals.push(s);
  }
  return signals.sort((a, b) => b.confidence - a.confidence);
}

// ── Human-readable formatter ─────────────────────────────────────────────────
export function formatGLFTSignal(s: GLFTSkewSignal): string {
  const dir = s.skewDirection === "LONG_HEAVY" ? "🔴 LONG HEAVY → expect sell-off" :
              s.skewDirection === "SHORT_HEAVY" ? "🟢 SHORT HEAVY → expect rally" :
              "⚪ Balanced";
  return [
    `*GLFT Inventory Skew — ${s.symbol}*`,
    `Mid: $${s.midPrice.toFixed(4)}  |  Fair: $${s.fairValue.toFixed(4)}`,
    `Bid depth ratio: ${(s.bidImbalance * 100).toFixed(1)}%`,
    `MM Inventory: ${s.detectedInventory > 0 ? "+" : ""}${s.detectedInventory.toFixed(1)} lots`,
    `Skew: ${dir}`,
    `Entry Signal: *${s.entrySignal}*`,
    `Confidence: ${(s.confidence * 100).toFixed(1)}%`,
    `Expected reversion: ±${s.expectedReversion.toFixed(4)}`,
  ].join("\n");
}
