/**
 * WINTON DIVERSIFIED CTA (UK — 20-Country Quant Hunt #2)
 * David Harding / Winton Group — scientific systematic trading since 1997.
 * Diversified across ~60 futures contracts globally.
 * 
 * Key innovation: Moved beyond pure trend-following into scientific diversification.
 * Uses statistical research, weather data, macro indicators alongside price signals.
 * 
 * Core formula: portfolio_signal = Σ(w_i * signal_i) where signals span:
 * - Trend following (multiple lookback periods)
 * - Mean reversion (counter-trend in ranging regimes)
 * - Carry (roll yield / funding rate)
 * - Macro (economic surprise indicators)
 * Risk: Dynamic risk budgeting across contract groups
 */
import { logger } from "../../lib/logger";

export interface WintonSignal {
  symbol: string;
  direction: "LONG" | "SHORT" | "FLAT";
  strength: number;
  components: {
    trend: number;
    meanReversion: number;
    carry: number;
    macro: number;
  };
  diversificationScore: number;
  riskBudget: number;
  ts: number;
}

const TREND_LOOKBACKS = [10, 30, 60, 120];
const MR_LOOKBACK = 20;

export function computeWintonSignal(
  symbol: string,
  prices: number[],
  fundingRate = 0,
  macroSurprise = 0,
): WintonSignal {
  // Multi-lookback trend: average of normalized signals across periods
  let trendSum = 0, trendCount = 0;
  for (const lb of TREND_LOOKBACKS) {
    if (prices.length > lb + 1) {
      const sma = prices.slice(-lb).reduce((a, b) => a + b, 0) / lb;
      const prev = prices[prices.length - lb - 1] ?? prices[0];
      trendSum += (sma - prev) / prev;
      trendCount++;
    }
  }
  const trend = trendCount > 0 ? trendSum / trendCount : 0;

  // Mean reversion: z-score of last price vs MR_LOOKBACK mean
  let mr = 0;
  if (prices.length > MR_LOOKBACK + 5) {
    const window = prices.slice(-MR_LOOKBACK);
    const mean = window.reduce((a, b) => a + b, 0) / window.length;
    const std = Math.sqrt(window.reduce((a, b) => a + (b - mean) ** 2, 0) / window.length);
    if (std > 0) mr = -(prices[prices.length - 1] - mean) / std; // inverted = mean revert
    mr = Math.max(-2, Math.min(2, mr)) / 2; // clamp ±2σ → ±1
  }

  // Carry signal: positive funding = short carry, negative = long carry
  const carry = Math.max(-1, Math.min(1, -fundingRate * 100));

  // Macro surprise: unexpected economic data → directional bias
  const macro = Math.max(-1, Math.min(1, macroSurprise));

  // Diversification score: how many components agree
  const signals = [trend, mr, carry, macro];
  const bullish = signals.filter(s => s > 0.05).length;
  const bearish = signals.filter(s => s < -0.05).length;
  const agreement = Math.max(bullish, bearish);
  const diversificationScore = agreement / signals.length;

  // Risk budget: lower when components disagree
  const riskBudget = 0.5 + 0.5 * diversificationScore;

  // Weighted combination — Winton reduces trend weight, adds carry + macro
  const combined =
    0.35 * trend + 0.25 * mr + 0.25 * carry + 0.15 * macro;

  const direction: "LONG" | "SHORT" | "FLAT" =
    combined > 0.03 ? "LONG" : combined < -0.03 ? "SHORT" : "FLAT";
  const strength = Math.min(1, Math.abs(combined) * riskBudget * 3);

  logger.debug({ symbol, direction, strength, diversificationScore }, "[wintonCTA] signal");

  return {
    symbol, direction, strength,
    components: { trend, meanReversion: mr, carry, macro },
    diversificationScore, riskBudget, ts: Date.now(),
  };
}
