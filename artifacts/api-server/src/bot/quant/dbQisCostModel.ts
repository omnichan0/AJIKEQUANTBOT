/**
 * DEUTSCHE BANK QIS COST-AWARE MODEL (Germany — 20-Country Quant Hunt #6)
 * Deutsche Bank QIS — 100+ QIS transactions, trading cost optimization.
 * 
 * Key innovation: Explicit trading cost model integrated into signal generation.
 * Unlike typical quant strategies that treat costs as afterthought, DB QIS
 * develops the signal AND its cost-aware execution simultaneously.
 * 
 * Formula: net_alpha = gross_alpha - turnover * cost_per_trade
 * Optimal rebalance frequency: max over k of [alpha(k) - cost(k)]
 * Signal threshold adjusted: entry_z = base_z + cost_adjustment
 */
import { logger } from "../../lib/logger";

export interface DBQisSignal {
  symbol: string;
  direction: "LONG" | "SHORT" | "FLAT";
  strength: number;
  grossAlpha: number;
  estimatedCost: number;
  netAlpha: number;
  optimalTurnover: number;
  costAdjustedThreshold: number;
  ts: number;
}

const BASE_COST_BPS = 5; // 5 bps per trade round-trip
const BASE_ENTRY_Z = 1.5;
const MAX_TURNOVER = 1.0; // 100% daily turnover cap

export function computeDBQisSignal(
  symbol: string,
  prices: number[],
  currentPosition: number,
  avgDailyVolume: number,
): DBQisSignal {
  if (prices.length < 30) {
    return {
      symbol, direction: "FLAT", strength: 0, grossAlpha: 0,
      estimatedCost: 0, netAlpha: 0, optimalTurnover: 0,
      costAdjustedThreshold: BASE_ENTRY_Z, ts: Date.now(),
    };
  }

  // Z-score signal (mean reversion with momentum confirmation)
  const window = 30;
  const slice = prices.slice(-window);
  const mean = slice.reduce((a, b) => a + b, 0) / window;
  const std = Math.sqrt(slice.reduce((a, b) => a + (b - mean) ** 2, 0) / window);
  const zScore = std > 0 ? (prices[prices.length - 1] - mean) / std : 0;

  // Momentum confirmation
  const mom5 = prices.length > 5 ? (prices[prices.length - 1] - prices[prices.length - 6]) / prices[prices.length - 6] : 0;
  const momConfirm = Math.sign(zScore) === Math.sign(-mom5); // contrarian

  // Gross alpha estimate
  const grossAlpha = Math.abs(zScore) * 0.002 * (momConfirm ? 1.5 : 0.5);

  // Cost estimation (square root market impact law — Bouchaud/DB QIS)
  const tradeSize = Math.abs(1 - currentPosition); // 0 to 1
  const impactCost = avgDailyVolume > 0
    ? BASE_COST_BPS * Math.sqrt(tradeSize / (avgDailyVolume / 1e6))
    : BASE_COST_BPS;
  const estimatedCost = impactCost / 10000;

  // Net alpha after costs
  const netAlpha = grossAlpha - estimatedCost * Math.abs(tradeSize);

  // Optimal turnover: trade only if net alpha > 0
  const optimalTurnover = netAlpha > 0 ? Math.min(MAX_TURNOVER, tradeSize) : 0;

  // Cost-adjusted entry threshold: higher when costs are high
  const costAdjustment = estimatedCost * 10;
  const costAdjustedThreshold = BASE_ENTRY_Z + costAdjustment;

  // Signal decision — only trade if net alpha is positive
  const direction: "LONG" | "SHORT" | "FLAT" =
    netAlpha > 0 && zScore < -costAdjustedThreshold ? "LONG" :
    netAlpha > 0 && zScore > costAdjustedThreshold ? "SHORT" : "FLAT";
  const strength = Math.min(1, Math.abs(netAlpha) * 100);

  logger.debug({ symbol, direction, netAlpha, estimatedCost, costAdjustedThreshold }, "[dbQis] signal");
  return {
    symbol, direction, strength, grossAlpha, estimatedCost,
    netAlpha, optimalTurnover, costAdjustedThreshold, ts: Date.now(),
  };
}
