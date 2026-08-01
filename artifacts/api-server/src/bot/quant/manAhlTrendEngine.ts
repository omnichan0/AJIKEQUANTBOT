/**
 * MAN AHL TREND ENGINE (UK — 20-Country Quant Hunt #1)
 * Man Group / AHL — pioneer of systematic trend following since 1987.
 * $24B+ AUM, 800+ researchers.
 * CTA: 1.0 (MAC+breakout) → 2.0 (vol-normalized multi-speed) → 3.0 (ML-enhanced)
 * Formula: signal = Σ(w_i * MAC_i) + Σ(w_j * breakout_j), vol-normalized to 10% annual
 */
import { logger } from "../../lib/logger";

export interface TrendSignal {
  symbol: string;
  direction: "LONG" | "SHORT" | "FLAT";
  strength: number;
  modelSpeed: "fast" | "medium" | "slow" | "ml";
  maCrossoverSignal: number;
  breakoutSignal: number;
  volatilityNormalized: number;
  holdingPeriodDays: number;
  ts: number;
}

const SPEED_WEIGHTS = { fast: 0.20, medium: 0.50, slow: 0.25, ml: 0.05 };
const TARGET_ANNUAL_VOL = 0.10;
const HOLDING_PERIOD_DAYS = 63;

export function computeMACrossover(
  prices: number[], fastPeriod = 10, mediumPeriod = 40, slowPeriod = 100,
): { fast: number; medium: number; slow: number } {
  if (prices.length < slowPeriod + 2) return { fast: 0, medium: 0, slow: 0 };
  const sma = (d: number[], p: number): number =>
    d.length < p ? (d[d.length - 1] ?? 0) : d.slice(-p).reduce((a, b) => a + b, 0) / p;
  const f = sma(prices, fastPeriod), m = sma(prices, mediumPeriod), s = sma(prices, slowPeriod);
  const px = prices[prices.length - 1];
  return {
    fast: (f - m) / px,
    medium: (m - s) / px,
    slow: (s - prices[Math.max(0, prices.length - slowPeriod)]) / px,
  };
}

export function computeBreakout(prices: number[], lookback = 20): number {
  if (prices.length < lookback + 1) return 0;
  const window = prices.slice(-lookback - 1, -1);
  const upper = Math.max(...window), lower = Math.min(...window);
  const current = prices[prices.length - 1];
  const range = upper - lower;
  return range === 0 ? 0 : (current - (upper + lower) / 2) / range;
}

export function volNormalize(prices: number[], targetVol = TARGET_ANNUAL_VOL): number {
  if (prices.length < 20) return 1.0;
  const returns: number[] = [];
  for (let i = 1; i < prices.length; i++) {
    if (prices[i - 1] > 0) returns.push(Math.log(prices[i] / prices[i - 1]));
  }
  if (returns.length < 5) return 1.0;
  const mean = returns.reduce((a, b) => a + b, 0) / returns.length;
  const variance = returns.reduce((a, b) => a + (b - mean) ** 2, 0) / returns.length;
  const annualVol = Math.sqrt(variance) * Math.sqrt(252);
  return annualVol === 0 ? 1.0 : Math.min(3.0, targetVol / annualVol);
}

export function generateManAhlTrend(symbol: string, prices: number[]): TrendSignal {
  const mac = computeMACrossover(prices);
  const breakout = computeBreakout(prices);
  const volNorm = volNormalize(prices);
  const weighted =
    SPEED_WEIGHTS.fast   * Math.sign(mac.fast)   * Math.min(1, Math.abs(mac.fast)   * 50) +
    SPEED_WEIGHTS.medium * Math.sign(mac.medium) * Math.min(1, Math.abs(mac.medium) * 30) +
    SPEED_WEIGHTS.slow   * Math.sign(mac.slow)   * Math.min(1, Math.abs(mac.slow)   * 15) +
    SPEED_WEIGHTS.ml     * breakout;
  const direction: "LONG" | "SHORT" | "FLAT" =
    weighted > 0.05 ? "LONG" : weighted < -0.05 ? "SHORT" : "FLAT";
  const strength = Math.min(1, Math.abs(weighted) * volNorm);
  logger.debug({ symbol, direction, strength }, "[manAhlTrend] signal");
  return {
    symbol, direction, strength, modelSpeed: "medium",
    maCrossoverSignal: weighted, breakoutSignal: breakout,
    volatilityNormalized: volNorm, holdingPeriodDays: HOLDING_PERIOD_DAYS, ts: Date.now(),
  };
}
