/**
 * BREVAN HOWARD 5-PHASE INSTITUTIONAL TREND MODEL
 * Source: BH-DG Systematic Trading (Brevan Howard + David Gorton)
 *         Israel Unit 8200 signal-processing techniques applied to markets
 *
 * The "Trader-First" philosophy: AJIKE's models mirror the discipline of a
 * macro trader, not just mathematical correlations.
 *
 * 5 Phases: Anchoring → Hindsight → Herding → Overconfidence → Overreaction
 * The money is made in Phase 3 (Herding) when institutions pile in en masse.
 * Maximum position size at Phase 3. Rapid exit at Phase 5.
 */
import { logger } from "../lib/logger";

export type TrendPhase =
  | "ANCHORING"          // Phase 1: Early violent breakout, small size
  | "HINDSIGHT"          // Phase 2: Top traders detected, size up
  | "HERDING"            // Phase 3: Institutions pile in — MAX position
  | "OVERCONFIDENCE"     // Phase 4: Only retail left, take partials
  | "OVERREACTION"       // Phase 5: Panic reversal — aggressive exit
  | "NO_TREND";

export interface BHTrendSignal {
  symbol: string;
  phase: TrendPhase;
  direction: "LONG" | "SHORT" | "FLAT";
  positionSizeMultiplier: number;  // 0=flat, 0.25=tiny, 1.0=full, 1.5=max
  riskAction: "ADD" | "HOLD" | "PARTIAL_EXIT" | "FULL_EXIT" | "WAIT";
  phaseConfidence: number;         // 0..1
  phaseDuration: number;           // estimated bars in current phase
  reasoning: string;
  ts: number;
}

export interface TrendFeatures {
  priceReturn5d: number;     // 5-day return (Phase 1 detector)
  priceReturn20d: number;    // 20-day return
  priceReturn60d: number;    // 60-day return (Phase 2-3 detector)
  vol5d: number;             // 5-day realized vol
  vol20d: number;            // 20-day realized vol
  vol60d: number;            // 60-day realized vol
  volRatio: number;          // vol5d / vol60d — rising = Phase 4 warning
  momentumConsistency: number; // how uniform the move has been 0..1
  volumeRatio: number;       // recent vol / historical vol (proxy for institutional flow)
  rsiValue: number;          // RSI(14) — >85 = overconfidence zone
  atr20d: number;            // Average True Range
}

/**
 * Classify current trend phase based on price action features.
 * Based on BH-DG's 5-phase framework.
 */
export function classifyTrendPhase(features: TrendFeatures): TrendPhase {
  const { priceReturn5d, priceReturn20d, priceReturn60d, volRatio, rsiValue, momentumConsistency, volumeRatio } = features;

  const strongDirection = Math.abs(priceReturn60d) > 0.08;  // >8% 60-day move
  const directionSign = priceReturn60d >= 0 ? 1 : -1;

  // Phase 5 — OVERREACTION: sudden panic reversal
  // Price reverses 3-5% against trend in 5 days + vol spikes
  const reversalSign = Math.sign(priceReturn5d);
  if (strongDirection && reversalSign !== directionSign && Math.abs(priceReturn5d) > 0.03 && volRatio > 1.8) {
    return "OVERREACTION";
  }

  // Phase 4 — OVERCONFIDENCE: RSI extreme + vol rising + retail dominance
  // Trend continues but vol rising (institutional exits), RSI extreme
  if (strongDirection && rsiValue > 82 && volRatio > 1.3 && momentumConsistency < 0.5) {
    return "OVERCONFIDENCE";
  }

  // Phase 3 — HERDING: strong trend, high vol, high volume, consistent direction
  // This is where max position size is justified
  if (strongDirection && momentumConsistency > 0.65 && volumeRatio > 1.4 && Math.abs(priceReturn60d) > 0.12) {
    return "HERDING";
  }

  // Phase 2 — HINDSIGHT: moderate trend, early institutional detection
  if (Math.abs(priceReturn20d) > 0.05 && momentumConsistency > 0.5 && volumeRatio > 1.1) {
    return "HINDSIGHT";
  }

  // Phase 1 — ANCHORING: fresh violent breakout (5d return strong, 60d flat)
  if (Math.abs(priceReturn5d) > 0.04 && Math.abs(priceReturn60d) < 0.06) {
    return "ANCHORING";
  }

  return "NO_TREND";
}

/**
 * Generate BH-DG systematic trading signal based on trend phase.
 * Position sizing is the key differentiator:
 * - ANCHORING: 0.25x (small probe, prove the theme first)
 * - HINDSIGHT: 0.5x  (size up as smart money detected)
 * - HERDING:   1.5x  (MAXIMUM — this is where the money is made)
 * - OVERCONFIDENCE: 0.5x (take partials, protect P&L)
 * - OVERREACTION: 0x (aggressive exit, don't fight panic)
 */
export function bhTrendSignal(
  symbol: string,
  prices: number[],
  volumes: number[],
): BHTrendSignal {
  if (prices.length < 65) {
    return { symbol, phase: "NO_TREND", direction: "FLAT", positionSizeMultiplier: 0, riskAction: "WAIT", phaseConfidence: 0, phaseDuration: 0, reasoning: "Insufficient data", ts: Date.now() };
  }

  const current = prices[prices.length - 1]!;
  const p5 = prices[prices.length - 6]!;
  const p20 = prices[prices.length - 21]!;
  const p60 = prices[prices.length - 61]!;

  const ret5 = (current - p5) / p5;
  const ret20 = (current - p20) / p20;
  const ret60 = (current - p60) / p60;

  // Realized vol (std of daily returns)
  const logRets = prices.slice(1).map((p, i) => Math.log(p / prices[i]!));
  const vol5d = Math.sqrt(logRets.slice(-5).reduce((s, r) => s + r ** 2, 0) / 5) * Math.sqrt(252);
  const vol20d = Math.sqrt(logRets.slice(-20).reduce((s, r) => s + r ** 2, 0) / 20) * Math.sqrt(252);
  const vol60d = Math.sqrt(logRets.slice(-60).reduce((s, r) => s + r ** 2, 0) / 60) * Math.sqrt(252);
  const volRatio = vol60d > 0 ? vol5d / vol60d : 1;

  // ATR (simplified)
  const atr20d = logRets.slice(-20).reduce((s, r) => s + Math.abs(r), 0) / 20;

  // Momentum consistency: how uniform is the direction (all positives or all negatives)
  const recent20 = logRets.slice(-20);
  const positiveCount = recent20.filter(r => r > 0).length;
  const momentumConsistency = Math.abs(positiveCount / 20 - 0.5) * 2; // 0=random, 1=all same direction

  // RSI(14)
  const gains = logRets.slice(-14).map(r => Math.max(0, r));
  const losses = logRets.slice(-14).map(r => Math.max(0, -r));
  const avgGain = gains.reduce((s, v) => s + v, 0) / 14;
  const avgLoss = losses.reduce((s, v) => s + v, 0) / 14;
  const rs = avgLoss > 0 ? avgGain / avgLoss : 100;
  const rsiValue = 100 - 100 / (1 + rs);

  // Volume ratio
  const recentVol = volumes.slice(-5).reduce((s, v) => s + v, 0) / 5;
  const histVol = volumes.slice(-60, -5).reduce((s, v) => s + v, 0) / 55;
  const volumeRatio = histVol > 0 ? recentVol / histVol : 1;

  const features: TrendFeatures = { priceReturn5d: ret5, priceReturn20d: ret20, priceReturn60d: ret60, vol5d, vol20d, vol60d, volRatio, momentumConsistency, volumeRatio, rsiValue, atr20d };

  const phase = classifyTrendPhase(features);
  const direction: "LONG" | "SHORT" | "FLAT" = ret60 > 0 ? "LONG" : ret60 < 0 ? "SHORT" : "FLAT";

  const phaseConfig: Record<TrendPhase, { size: number; action: BHTrendSignal["riskAction"]; confidence: number; reasoning: string }> = {
    ANCHORING:      { size: 0.25, action: "ADD",          confidence: 0.40, reasoning: "Fresh breakout — small probe, validating macro theme" },
    HINDSIGHT:      { size: 0.50, action: "ADD",          confidence: 0.60, reasoning: "Smart money detected — sizing up with institutional flow" },
    HERDING:        { size: 1.50, action: "ADD",          confidence: 0.85, reasoning: "🚀 INSTITUTIONS PILING IN — MAXIMUM POSITION. This is where the money is made" },
    OVERCONFIDENCE: { size: 0.50, action: "PARTIAL_EXIT", confidence: 0.65, reasoning: "⚠️ Retail taking over — institutional exits. Take partials, protect gains" },
    OVERREACTION:   { size: 0.00, action: "FULL_EXIT",    confidence: 0.80, reasoning: "🚨 PANIC REVERSAL — Aggressive exit. Do not fight the unwind" },
    NO_TREND:       { size: 0.00, action: "WAIT",         confidence: 0.20, reasoning: "No identifiable trend phase — wait for setup" },
  };

  const config = phaseConfig[phase];

  if (phase === "HERDING" || phase === "OVERREACTION") {
    logger.info({ symbol, phase, direction, size: config.size }, `[BH-TREND] ${config.reasoning}`);
  }

  return {
    symbol, phase, direction,
    positionSizeMultiplier: phase === ("FLAT" as any) ? 0 : config.size,
    riskAction: config.action,
    phaseConfidence: config.confidence,
    phaseDuration: 0, // would track across ticks in production
    reasoning: config.reasoning,
    ts: Date.now(),
  };
}

export function formatBHTrendReport(sig: BHTrendSignal): string {
  const phaseEmoji: Record<TrendPhase, string> = {
    ANCHORING: "🌱", HINDSIGHT: "👀", HERDING: "🚀", OVERCONFIDENCE: "⚠️", OVERREACTION: "🚨", NO_TREND: "😴",
  };
  return [
    `${phaseEmoji[sig.phase]} BREVAN HOWARD TREND — ${sig.symbol}`,
    `Phase: ${sig.phase}`,
    `Direction: ${sig.direction} | Size: ${sig.positionSizeMultiplier}x`,
    `Action: ${sig.riskAction}`,
    `Confidence: ${(sig.phaseConfidence * 100).toFixed(0)}%`,
    `${sig.reasoning}`,
  ].join("\n");
}
