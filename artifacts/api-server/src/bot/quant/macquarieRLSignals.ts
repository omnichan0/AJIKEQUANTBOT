/**
 * MACQUARIE RL SIGNAL ENGINE (Australia — 20-Country Quant Hunt #5)
 * Macquarie Group — 30+ years quantitative evolution, 1,000+ proprietary signals.
 * First QIS using reinforcement learning for systematic trading.
 * 
 * Core: RL-enhanced signal discovery — agents learn optimal signal combinations
 * through reward (Sharpe ratio) maximization across market regimes.
 * 
 * Q-Learning update: Q(s,a) ← Q(s,a) + α[r + γ max Q(s',a') - Q(s,a)]
 * State: market regime (trend/range/vol) + momentum quintile
 * Action: signal weights (trend/mr/carry/vol)
 * Reward: realized Sharpe ratio over evaluation window
 */
import { logger } from "../../lib/logger";

export interface RLSignal {
  symbol: string;
  direction: "LONG" | "SHORT" | "FLAT";
  strength: number;
  regime: string;
  optimalWeights: { trend: number; meanReversion: number; carry: number; vol: number };
  qValue: number;
  explorationRate: number;
  ts: number;
}

const LEARNING_RATE = 0.10;
const DISCOUNT = 0.95;
const EPSILON = 0.10; // exploration rate


// Q-table: state → action weights
const qTable: Record<string, { trend: number; meanReversion: number; carry: number; vol: number }> = {
  TRENDING_UP: { trend: 0.7, meanReversion: 0.1, carry: 0.1, vol: 0.1 },
  TRENDING_DOWN: { trend: 0.7, meanReversion: 0.1, carry: 0.1, vol: 0.1 },
  RANGING: { trend: 0.1, meanReversion: 0.6, carry: 0.2, vol: 0.1 },
  HIGH_VOL: { trend: 0.2, meanReversion: 0.2, carry: 0.1, vol: 0.5 },
  LOW_VOL: { trend: 0.4, meanReversion: 0.3, carry: 0.2, vol: 0.1 },
};

function detectRegime(prices: number[]): string {
  if (prices.length < 50) return "RANGING";
  const returns: number[] = [];
  for (let i = 1; i < prices.length; i++) {
    if (prices[i - 1] > 0) returns.push(Math.log(prices[i] / prices[i - 1]));
  }
  const mean = returns.reduce((a, b) => a + b, 0) / returns.length;
  const variance = returns.reduce((a, b) => a + (b - mean) ** 2, 0) / returns.length;
  const vol = Math.sqrt(variance) * Math.sqrt(252);
  const tStat = mean / (Math.sqrt(variance) / Math.sqrt(returns.length));
  if (vol > 0.8) return "HIGH_VOL";
  if (vol < 0.15) return "LOW_VOL";
  if (Math.abs(tStat) > 2) return tStat > 0 ? "TRENDING_UP" : "TRENDING_DOWN";
  return "RANGING";
}

export function computeRLSignal(
  symbol: string,
  prices: number[],
  fundingRate = 0,
  realizedSharpe = 0,
): RLSignal {
  const regime = detectRegime(prices);
  const weights = qTable[regime] ?? qTable.RANGING;

  // Compute raw signals
  let trend = 0, mr = 0;
  if (prices.length > 30) {
    const sma20 = prices.slice(-20).reduce((a, b) => a + b, 0) / 20;
    const sma50 = prices.slice(-50).reduce((a, b) => a + b, 0) / Math.min(50, prices.length);
    trend = sma50 > 0 ? (sma20 - sma50) / sma50 : 0;
  }
  if (prices.length > 20) {
    const window = prices.slice(-20);
    const mean = window.reduce((a, b) => a + b, 0) / window.length;
    const std = Math.sqrt(window.reduce((a, b) => a + (b - mean) ** 2, 0) / window.length);
    mr = std > 0 ? -(prices[prices.length - 1] - mean) / std : 0;
    mr = Math.max(-2, Math.min(2, mr)) / 2;
  }
  const carry = Math.max(-1, Math.min(1, -fundingRate * 100));
  const vol = prices.length > 20 ? volScore(prices) : 0;

  // RL-weighted combination
  const combined =
    weights.trend * trend + weights.meanReversion * mr + weights.carry * carry + weights.vol * vol;

  // Q-learning update (simplified — reward = Sharpe)
  const qValue = combined * (1 + realizedSharpe * 0.1);
  const qKey = `${regime}`;
  if (realizedSharpe !== 0) {
    const oldQ = qTable[qKey] ?? qTable.RANGING;
    const tdError = realizedSharpe + DISCOUNT * Math.max(qValue, 0) - (oldQ.trend + oldQ.meanReversion) / 2;
    // Adaptive weight shift toward profitable direction
    if (Math.abs(tdError) > 0.1) {
      const shift = LEARNING_RATE * tdError * 0.1;
      qTable[qKey] = {
        trend: Math.max(0, Math.min(1, oldQ.trend + shift)),
        meanReversion: Math.max(0, Math.min(1, oldQ.meanReversion - shift * 0.5)),
        carry: oldQ.carry,
        vol: oldQ.vol,
      };
    }
  }

  const direction: "LONG" | "SHORT" | "FLAT" =
    combined > 0.05 ? "LONG" : combined < -0.05 ? "SHORT" : "FLAT";
  const strength = Math.min(1, Math.abs(combined) * 2);

  logger.debug({ symbol, direction, regime, strength, qValue }, "[macquarieRL] signal");
  return {
    symbol, direction, strength, regime, optimalWeights: weights,
    qValue, explorationRate: EPSILON, ts: Date.now(),
  };
}

function volScore(prices: number[]): number {
  const returns: number[] = [];
  for (let i = 1; i < prices.length; i++) {
    if (prices[i - 1] > 0) returns.push((prices[i] - prices[i - 1]) / prices[i - 1]);
  }
  const mean = returns.reduce((a, b) => a + b, 0) / returns.length;
  const std = Math.sqrt(returns.reduce((a, b) => a + (b - mean) ** 2, 0) / returns.length);
  return std > 0 ? Math.min(1, 0.3 / std) : 0;
}
