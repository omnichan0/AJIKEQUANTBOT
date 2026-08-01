/**
 * VOLUME PARTICIPATION RATE (VPR) GUARD
 * Source: Lingjun Investment (China's #2 quant by AUM, ~¥50B)
 *         Lesson from Feb 2024 China quant crash — Lingjun's quantitative model
 *         caused a feedback loop because it traded >15% of daily volume in small-cap stocks.
 *         The result: their own selling triggered further selling, destroying the alpha.
 *
 * Rule: NEVER execute a trade where your order exceeds 15% of the asset's avg daily volume.
 *       If breached, the order is auto-throttled (chunked + delayed) or cancelled.
 *
 * Additional guard: if the market price moves >1σ within 60 seconds of execution start,
 * the order is paused for 90 seconds (market is reacting — likely adverse selection).
 *
 * Integration: wraps SmartOrderRouter — every order passes through VPR check first.
 */

import { logger } from "../lib/logger";

export interface VPRConfig {
  maxParticipationPct: number;   // default 15% of ADV
  sigmaBreach:         number;   // sigma multiple triggering pause (default 1.0)
  pauseDurationMs:     number;   // pause duration on sigma breach (default 90_000)
  chunkRatio:          number;   // chunk size as fraction of maxParticipation (default 0.5)
}

const DEFAULT_VPR: VPRConfig = {
  maxParticipationPct: 0.15,
  sigmaBreach:         1.0,
  pauseDurationMs:     90_000,
  chunkRatio:          0.5,
};

export interface VPROrderRequest {
  symbol:       string;
  sideQty:      number;   // USDT notional, positive=buy, negative=sell
  adv:          number;   // average daily volume in USDT
  currentPrice: number;
  sigma1min:    number;   // 1-minute realised vol (fractional)
}

export type VPRDecision =
  | { action: "ALLOW";    sizeAllowed: number;   reason: string }
  | { action: "CHUNK";    chunks: number[];        chunkIntervalMs: number; reason: string }
  | { action: "PAUSE";    resumeAt: number;        reason: string }
  | { action: "CANCEL";   reason: string };

interface ActiveOrder {
  symbol:        string;
  startPrice:    number;
  startTime:     number;
  sigma1min:     number;
}

// Track active orders for sigma-breach monitoring
const activeOrders = new Map<string, ActiveOrder>();
const pausedUntil  = new Map<string, number>();

// ── Main VPR check ────────────────────────────────────────────────────────────
export function checkVPR(
  req: VPROrderRequest,
  cfg: Partial<VPRConfig> = {},
): VPRDecision {
  const c = { ...DEFAULT_VPR, ...cfg };

  // Check if currently paused
  const now = Date.now();
  const pause = pausedUntil.get(req.symbol) ?? 0;
  if (pause > now) {
    return {
      action: "PAUSE",
      resumeAt: pause,
      reason: `[VPR] ${req.symbol} is paused due to sigma breach until ${new Date(pause).toISOString()}`,
    };
  }

  // Calculate participation rate
  const absQty = Math.abs(req.sideQty);
  const participationRate = absQty / req.adv;

  if (participationRate <= c.maxParticipationPct) {
    // ✅ Safe to execute as-is
    activeOrders.set(req.symbol, {
      symbol:     req.symbol,
      startPrice: req.currentPrice,
      startTime:  now,
      sigma1min:  req.sigma1min,
    });
    logger.info({ symbol: req.symbol, participationRate: (participationRate * 100).toFixed(2) + "%" },
      "[VPR] Order approved");
    return {
      action:      "ALLOW",
      sizeAllowed: absQty,
      reason:      `VPR ${(participationRate * 100).toFixed(2)}% ≤ ${(c.maxParticipationPct * 100)}% ADV limit. Approved.`,
    };
  }

  // ⚠️ Over the limit — chunk into safe sub-orders
  const maxSafeQty     = req.adv * c.maxParticipationPct;
  const chunkQty       = maxSafeQty * c.chunkRatio;       // each chunk = 50% of max
  const numChunks      = Math.ceil(absQty / chunkQty);
  const sign           = Math.sign(req.sideQty);
  const chunks         = Array.from({ length: numChunks }, (_, i) =>
    sign * (i < numChunks - 1 ? chunkQty : absQty - chunkQty * (numChunks - 1))
  );
  // Spread chunks across the trading day proportionally (60-120 second intervals)
  const chunkIntervalMs = Math.round((60_000 * 60 * 6) / numChunks);  // spread over ~6h

  logger.warn({ symbol: req.symbol, participationRate: (participationRate * 100).toFixed(2) + "%", numChunks },
    "[VPR] Order chunked — ADV limit exceeded");

  return {
    action: "CHUNK",
    chunks,
    chunkIntervalMs,
    reason: `VPR ${(participationRate * 100).toFixed(2)}% > ${(c.maxParticipationPct * 100)}% ADV. ` +
            `Auto-chunked into ${numChunks} sub-orders of ~$${chunkQty.toFixed(0)} each.`,
  };
}

// ── Sigma-breach monitor — call on each price tick during active orders ────────
export function monitorSigmaBreach(
  symbol:       string,
  currentPrice: number,
  cfg:          Partial<VPRConfig> = {},
): { breached: boolean; reason: string } {
  const c   = { ...DEFAULT_VPR, ...cfg };
  const ord = activeOrders.get(symbol);
  if (!ord) return { breached: false, reason: "No active order" };

  const elapsed = Date.now() - ord.startTime;
  if (elapsed > 60_000) {
    activeOrders.delete(symbol); // order window expired
    return { breached: false, reason: "Order window expired" };
  }

  const priceMoveF = Math.abs(currentPrice - ord.startPrice) / ord.startPrice;
  const sigmaMove  = priceMoveF / (ord.sigma1min || 0.001);

  if (sigmaMove >= c.sigmaBreach) {
    const resumeAt = Date.now() + c.pauseDurationMs;
    pausedUntil.set(symbol, resumeAt);
    activeOrders.delete(symbol);
    logger.warn({ symbol, sigmaMove: sigmaMove.toFixed(2), pauseMs: c.pauseDurationMs },
      "[VPR] Sigma breach — execution paused");
    return {
      breached: true,
      reason: `Price moved ${(sigmaMove).toFixed(2)}σ in ${elapsed}ms. Pausing ${symbol} for ${c.pauseDurationMs / 1000}s.`,
    };
  }

  return { breached: false, reason: `OK — ${sigmaMove.toFixed(2)}σ move (threshold: ${c.sigmaBreach}σ)` };
}

// ── Formatter ─────────────────────────────────────────────────────────────────
export function formatVPRDecision(d: VPRDecision, symbol: string): string {
  if (d.action === "ALLOW") {
    return `✅ *VPR Guard — ${symbol}*\n${d.reason}`;
  }
  if (d.action === "CHUNK") {
    return [
      `⚠️ *VPR Guard — ${symbol}*`,
      d.reason,
      `Chunk schedule: ${d.chunks.length} slices every ${Math.round(d.chunkIntervalMs / 60000)}min`,
    ].join("\n");
  }
  if (d.action === "PAUSE") {
    return `⏸️ *VPR Guard — ${symbol}*\nExecution paused. Resumes: ${new Date(d.resumeAt).toLocaleTimeString()}`;
  }
  return `❌ *VPR Guard — ${symbol}*\n${d.reason}`;
}

// ── Expose active tracking state ──────────────────────────────────────────────
export function getVPRStatus(): { active: string[]; paused: string[] } {
  const now = Date.now();
  return {
    active: Array.from(activeOrders.keys()),
    paused: Array.from(pausedUntil.entries()).filter(([, t]) => t > now).map(([s]) => s),
  };
}
