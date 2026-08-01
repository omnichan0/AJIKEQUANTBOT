/**
 * AJIKE PRICE TARGET ENGINE
 * 
 * Predicts whether a symbol will reach a target price within a time horizon.
 * Uses Black-Scholes probability + momentum + volatility analysis.
 * 
 * Example: "Will BTC reach $65,900 within 6 hours?"
 * → Calculates probability, determines trade direction, generates signal for Omega Fusion.
 * 
 * Formula: P(S_T ≥ K) = N(d) where d = ln(S/K) / (σ√T)
 * For target ABOVE current → LONG signal
 * For target BELOW current → SHORT signal
 * 
 * Also incorporates:
 * - Momentum drift (recent price velocity)
 * - Volatility regime (high vol = wider confidence interval)
 * - Funding rate bias (positive funding = long bias)
 * - Order book imbalance (bid/ask pressure)
 */
import { logger } from "../../lib/logger";

export interface PriceTargetSignal {
  symbol: string;
  targetPrice: number;
  currentPrice: number;
  timeHorizonHours: number;
  probability: number;       // 0-1, probability of reaching target
  direction: "LONG" | "SHORT" | "FLAT";
  strength: number;           // 0-1, signal strength
  expectedMove: number;      // expected price change %
  requiredMove: number;       // required price change to hit target %
  sigmaMove: number;          // standard deviation of expected move
  zScore: number;             // how many std devs the target is from current
  confidence: number;          // 0-1, model confidence
  reasoning: string;
  ts: number;
}

/**
 * Normal CDF approximation (Zelen & Severo)
 */
function normalCdf(x: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const poly = t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  const cdf = 1 - poly * Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI);
  return x >= 0 ? cdf : 1 - cdf;
}

export function computePriceTarget(
  symbol: string,
  currentPrice: number,
  targetPrice: number,
  timeHorizonHours: number,
  recentPrices: number[],   // recent candle closes for volatility
  fundingRate = 0,            // annualized funding rate
  orderBookImbalance = 0,    // -1 to 1, positive = more bids
): PriceTargetSignal {
  if (currentPrice <= 0 || targetPrice <= 0 || timeHorizonHours <= 0) {
    return {
      symbol, targetPrice, currentPrice, timeHorizonHours,
      probability: 0, direction: "FLAT", strength: 0,
      expectedMove: 0, requiredMove: 0, sigmaMove: 0, zScore: 0,
      confidence: 0, reasoning: "Invalid inputs", ts: Date.now(),
    };
  }

  // ── Volatility from recent prices ──────────────────────────────────────────
  const returns: number[] = [];
  for (let i = 1; i < recentPrices.length; i++) {
    if (recentPrices[i - 1] > 0) {
      returns.push(Math.log(recentPrices[i] / recentPrices[i - 1]));
    }
  }
  const meanReturn = returns.length > 0 ? returns.reduce((a, b) => a + b, 0) / returns.length : 0;
  const variance = returns.length > 0
    ? returns.reduce((a, b) => a + (b - meanReturn) ** 2, 0) / returns.length
    : 0.0001;
  const hourlyVol = Math.sqrt(variance); // per-bar vol (assuming 1h bars)
  const periodVol = hourlyVol * Math.sqrt(timeHorizonHours); // vol over the horizon

  // ── Required move to reach target ──────────────────────────────────────────
  const requiredMove = (targetPrice - currentPrice) / currentPrice;

  // ── Momentum drift (from recent returns) ────────────────────────────────────
  const driftPerHour = meanReturn;
  const expectedDrift = driftPerHour * timeHorizonHours;

  // ── Funding rate bias (annualized → period) ──────────────────────────────────
  const fundingBias = fundingRate * (timeHorizonHours / (365 * 24));

  // ── Order book pressure ─────────────────────────────────────────────────────
  const obBias = orderBookImbalance * 0.001 * Math.sqrt(timeHorizonHours);

  // ── Total expected move (drift + funding + OB) ────────────────────────────────
  const expectedMove = expectedDrift + fundingBias + obBias;

  // ── Z-score: how many std devs is the target from expected? ───────────────────
  const sigmaMove = periodVol > 0 ? periodVol : 0.01;
  const zScore = (requiredMove - expectedMove) / sigmaMove;

  // ── Probability of reaching target ──────────────────────────────────────────
  // If target is ABOVE current → P(S_T ≥ K) = 1 - N(z) = N(-z)
  // If target is BELOW current → P(S_T ≤ K) = N(z)
  let probability: number;
  let direction: "LONG" | "SHORT" | "FLAT";

  if (targetPrice > currentPrice) {
    // Target above → need price to go UP → LONG
    probability = normalCdf(-zScore); // P(S_T ≥ K)
    direction = probability > 0.55 ? "LONG" : "FLAT";
  } else if (targetPrice < currentPrice) {
    // Target below → need price to go DOWN → SHORT
    probability = normalCdf(zScore); // P(S_T ≤ K)
    direction = probability > 0.55 ? "SHORT" : "FLAT";
  } else {
    probability = 0.5;
    direction = "FLAT";
  }

  // ── Signal strength ──────────────────────────────────────────────────────────
  // Stronger when probability is further from 50%, adjusted by volatility regime
  const probEdge = Math.abs(probability - 0.5) * 2; // 0 = coin flip, 1 = certain
  const volConfidence = Math.min(1, returns.length / 60); // more data = more confidence
  const strength = Math.min(1, probEdge * volConfidence);

  // ── Model confidence ──────────────────────────────────────────────────────────
  const confidence = volConfidence * Math.min(1, timeHorizonHours / 24); // longer horizon = less confidence

  // ── Reasoning ──────────────────────────────────────────────────────────────────
  const moveStr = (requiredMove * 100).toFixed(2);
  const sigmaStr = (sigmaMove * 100).toFixed(2);
  const zStr = zScore.toFixed(2);
  const probStr = (probability * 100).toFixed(1);
  const driftStr = (expectedMove * 100).toFixed(2);

  const reasoning = [
    `Target $${targetPrice.toLocaleString()} is ${moveStr}% from current $${currentPrice.toLocaleString()}`,
    `Expected move (drift): ${driftStr}% over ${timeHorizonHours}h`,
    `${sigmaStr}% standard deviation over horizon`,
    `Z-score: ${zStr}σ — target is ${Math.abs(zScore) > 2 ? "far outside" : Math.abs(zScore) > 1 ? "outside" : "within"} normal range`,
    `Probability of reaching target: ${probStr}%`,
    `Direction: ${direction}`,
  ].join(" | ");

  logger.info(
    { symbol, targetPrice, currentPrice, probability, direction, zScore, timeHorizonHours },
    "[priceTarget] prediction",
  );

  return {
    symbol, targetPrice, currentPrice, timeHorizonHours,
    probability, direction, strength,
    expectedMove, requiredMove, sigmaMove, zScore,
    confidence, reasoning, ts: Date.now(),
  };
}

/**
 * Batch compute multiple price targets for a symbol
 */
export function computePriceTargets(
  symbol: string,
  currentPrice: number,
  targets: Array<{ price: number; hours: number }>,
  recentPrices: number[],
  fundingRate = 0,
  orderBookImbalance = 0,
): PriceTargetSignal[] {
  return targets.map(t =>
    computePriceTarget(symbol, currentPrice, t.price, t.hours, recentPrices, fundingRate, orderBookImbalance)
  );
}

/**
 * Format a price target prediction for display
 */
export function formatPriceTarget(s: PriceTargetSignal): string {
  const arrow = s.direction === "LONG" ? "UP" : s.direction === "SHORT" ? "DOWN" : "FLAT";
  const cert = s.probability > 0.7 ? "HIGH" : s.probability > 0.55 ? "MODERATE" : "LOW";
  return [
    `AJIKE Price Target Prediction`,
    ``,
    `Symbol: ${s.symbol}`,
    `Current: $${s.currentPrice.toLocaleString()}`,
    `Target: $${s.targetPrice.toLocaleString()}`,
    `Horizon: ${s.timeHorizonHours}h`,
    `Required Move: ${(s.requiredMove * 100).toFixed(2)}%`,
    `Expected Move: ${(s.expectedMove * 100).toFixed(2)}%`,
    `Sigma Move: ${(s.sigmaMove * 100).toFixed(2)}%`,
    `Z-Score: ${s.zScore.toFixed(2)}σ`,
    ``,
    `Probability: ${(s.probability * 100).toFixed(1)}% [${cert}]`,
    `Direction: ${s.direction} ${arrow}`,
    `Strength: ${(s.strength * 100).toFixed(0)}%`,
    ``,
    `${s.reasoning}`,
  ].join("\n");
}
