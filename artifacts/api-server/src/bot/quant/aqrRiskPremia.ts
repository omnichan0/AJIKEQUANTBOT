/**
 * AQR RISK PREMIA HARVESTING (USA — Quant Hunt #19)
 * AQR Capital — Cliff Asness, $99B+ AUM. Academic multi-factor pioneer.
 * 
 * Core: Harvest 4 factor premia across ALL asset classes:
 * - Value: long cheap / short expensive (P/B, P/E, yield)
 * - Momentum: 12-1 month time series + cross-sectional
 * - Carry: positive carry assets long, negative short
 * - Defensive: low-beta, low-vol, quality (profitability)
 * 
 * Formula: composite_i = Σ(w_k * rank_k_i) / N_factors
 * Long top tercile, short bottom tercile across all asset classes
 * Vol target: scale portfolio to target volatility
 */
import { logger } from "../../lib/logger";

export interface AqrSignal {
  symbol: string;
  direction: "LONG" | "SHORT" | "FLAT";
  strength: number;
  compositeScore: number;
  factors: { value: number; momentum: number; carry: number; defensive: number };
  volTarget: number;
  scaleFactor: number;
  ts: number;
}

const FACTOR_WEIGHTS = { value: 0.25, momentum: 0.25, carry: 0.25, defensive: 0.25 };
const TARGET_VOL = 0.10;

export function computeAqrPremia(
  symbol: string,
  metrics: {
    priceToBook: number;
    earningsYield: number;
    momentum12_1: number;
    carry: number;       // dividend yield / funding rate / roll yield
    beta: number;
    volatility: number;  // 1-year realized vol
  },
): AqrSignal {
  // Value: composite of P/B inverse + earnings yield
  const value = (1 / (1 + metrics.priceToBook) + metrics.earningsYield) / 2;

  // Momentum: 12-1 month return, cross-sectional z-score
  const momentum = Math.max(-1, Math.min(1, metrics.momentum12_1 * 5));

  // Carry: positive carry = attractive
  const carry = Math.max(-1, Math.min(1, metrics.carry * 10));

  // Defensive: low beta + low vol = high defensive score
  const defensive = (1 - Math.min(1, metrics.beta)) * 0.5 + (1 - Math.min(1, metrics.volatility)) * 0.5;

  // Composite factor score
  const compositeScore =
    FACTOR_WEIGHTS.value * value +
    FACTOR_WEIGHTS.momentum * momentum +
    FACTOR_WEIGHTS.carry * carry +
    FACTOR_WEIGHTS.defensive * defensive;

  // Vol targeting: scale position to target volatility
  const scaleFactor = metrics.volatility > 0 ? TARGET_VOL / metrics.volatility : 1.0;

  const direction: "LONG" | "SHORT" | "FLAT" =
    compositeScore > 0.20 ? "LONG" : compositeScore < -0.20 ? "SHORT" : "FLAT";
  const strength = Math.min(1, Math.abs(compositeScore) * 2 * scaleFactor);

  logger.debug({ symbol, compositeScore, direction, scaleFactor }, "[aqrPremia] signal");
  return {
    symbol, direction, strength, compositeScore,
    factors: { value, momentum, carry, defensive },
    volTarget: TARGET_VOL, scaleFactor, ts: Date.now(),
  };
}
