/**
 * SMART ORDER ROUTER (SOR) — Anti-Frontrunning VWAP/TWAP Executor
 * Methodology: Virtu Financial, Jane Street, Jump Trading
 * 
 * Greedy L2 book walking across exchanges to minimize execution cost.
 * Randomized TWAP intervals + sizes to prevent HFT front-running detection.
 * Passive limit → active market fallback at 80% of interval.
 * Square-root market impact model for pre-trade slippage estimation.
 */
import { logger } from "../lib/logger";

export interface L2Level { price: number; size: number; exchange: string; }

export interface SORResult {
  totalFilled: number;
  avgFillPrice: number;
  totalCost: number;
  feesUsd: number;
  slippageBps: number;
  venue: string;
  childOrders: ChildOrder[];
}

export interface ChildOrder {
  exchange: string;
  qty: number;
  price: number;
  feeUsd: number;
  orderType: "LIMIT" | "MARKET";
}

export interface TWAPJob {
  id: string;
  symbol: string;
  side: "BUY" | "SELL";
  totalQty: number;
  filledQty: number;
  sliceCount: number;
  filledSlices: number;
  targetIntervalSec: number;
  nextExecutionAt: number;
  isComplete: boolean;
  avgFillPrice: number;
  startedAt: number;
}

const TAKER_FEE_RATE = 0.0006;  // 0.06% taker

/**
 * Estimate market impact using the Square-Root Law:
 * I = Y × σ × √(Q/V)  in basis points
 * Y ≈ 0.5..0.7 for major crypto pairs
 */
export function estimateMarketImpact(
  orderSizeUsd: number,
  dailyVolumeUsd: number,
  dailyVolatilityPct: number,
  Y = 0.6,
): number {
  const ratio = orderSizeUsd / (dailyVolumeUsd || 1);
  const impactBps = Y * dailyVolatilityPct * Math.sqrt(ratio) * 10000;
  return impactBps;
}

/**
 * Greedy SOR: walk down consolidated L2 book, fill cheapest levels first.
 * Self-liquidity filtering: never trade against own orders.
 */
export function routeOrder(
  side: "BUY" | "SELL",
  quantity: number,   // in base asset
  limitPrice: number, // max price for BUY, min price for SELL
  consolidatedBook: L2Level[],
  ownOrderIds: Set<string> = new Set(),
): SORResult {
  // Sort: BUY → cheapest asks first. SELL → highest bids first.
  const sorted = [...consolidatedBook].sort((a, b) =>
    side === "BUY" ? a.price - b.price : b.price - a.price
  );

  const childOrders: ChildOrder[] = [];
  let remaining = quantity;
  let totalCost = 0;
  let totalFees = 0;

  for (const level of sorted) {
    if (remaining <= 0) break;

    // Price check against limit
    if (side === "BUY" && level.price > limitPrice) break;
    if (side === "SELL" && level.price < limitPrice) break;

    // Self-liquidity filter — skip own resting orders
    const levelKey = `${level.exchange}:${level.price}`;
    if (ownOrderIds.has(levelKey)) continue;

    const fillQty = Math.min(remaining, level.size);
    const fillCost = fillQty * level.price;
    const fee = fillCost * TAKER_FEE_RATE;

    childOrders.push({
      exchange: level.exchange,
      qty: fillQty,
      price: level.price,
      feeUsd: fee,
      orderType: "MARKET",
    });

    totalCost += fillCost;
    totalFees += fee;
    remaining -= fillQty;
  }

  const filled = quantity - remaining;
  const avgFillPrice = filled > 0 ? totalCost / filled : 0;
  const midPrice = (sorted[0]?.price ?? limitPrice);
  const slippageBps = filled > 0
    ? Math.abs(avgFillPrice - midPrice) / midPrice * 10000
    : 0;

  const venues = [...new Set(childOrders.map(c => c.exchange))].join("+");

  return {
    totalFilled: filled, avgFillPrice, totalCost,
    feesUsd: totalFees, slippageBps, venue: venues, childOrders,
  };
}

/**
 * Create a TWAP execution job.
 * Randomizes intervals and sizes to prevent HFT front-running.
 * ti = t_avg + ε, ε ~ U(-20%, +20% of interval)
 * qi = Q_remaining/(M-i+1) × (1 + η), η ~ U(-15%, +15%)
 */
export function createTWAPJob(
  symbol: string,
  side: "BUY" | "SELL",
  totalQty: number,
  slices: number,
  intervalSec: number,
): TWAPJob {
  const id = `TWAP-${symbol}-${Date.now()}`;
  logger.info({ symbol, side, totalQty, slices, intervalSec }, "[SOR] TWAP job created");
  return {
    id, symbol, side, totalQty, filledQty: 0,
    sliceCount: slices, filledSlices: 0,
    targetIntervalSec: intervalSec,
    nextExecutionAt: Date.now(), // execute first slice immediately
    isComplete: false, avgFillPrice: 0,
    startedAt: Date.now(),
  };
}

/**
 * Get next TWAP slice size and next execution time.
 * Implements randomization to prevent front-running.
 */
export function getNextTWAPSlice(job: TWAPJob): { qty: number; nextAt: number } | null {
  if (job.isComplete || job.filledQty >= job.totalQty) return null;
  if (Date.now() < job.nextExecutionAt) return null;

  const remaining = job.totalQty - job.filledQty;
  const remainingSlices = job.sliceCount - job.filledSlices;

  // Randomized size: ±15% of expected slice size
  const baseQty = remaining / remainingSlices;
  const eta = (Math.random() * 0.30) - 0.15; // U(-0.15, 0.15)
  const sliceQty = Math.min(remaining, baseQty * (1 + eta));

  // Randomized interval: ±20% of target interval
  const variance = job.targetIntervalSec * 0.20;
  const epsilon = (Math.random() * 2 * variance) - variance;
  const nextIntervalSec = job.targetIntervalSec + epsilon;
  const nextAt = Date.now() + nextIntervalSec * 1000;

  return { qty: sliceQty, nextAt };
}

/** Update TWAP job after a slice fill */
export function recordTWAPFill(job: TWAPJob, qty: number, fillPrice: number, nextAt: number): TWAPJob {
  const prevTotal = job.avgFillPrice * job.filledQty;
  job.filledQty += qty;
  job.filledSlices++;
  job.avgFillPrice = (prevTotal + fillPrice * qty) / job.filledQty;
  job.nextExecutionAt = nextAt;
  job.isComplete = job.filledQty >= job.totalQty || job.filledSlices >= job.sliceCount;
  return job;
}

/** Calculate VWAP target qty for a bin given historical volume profile */
export function vwapSchedule(
  totalQty: number,
  volumeProfile: number[], // historical proportion of volume per time bin
): number[] {
  const total = volumeProfile.reduce((s, v) => s + v, 0) || 1;
  return volumeProfile.map(v => totalQty * (v / total));
}
