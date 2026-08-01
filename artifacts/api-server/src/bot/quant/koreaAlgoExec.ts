/**
 * KOREA ALGORITHMIC EXECUTION ENGINE (South Korea — 20-Country Quant Hunt #11)
 * Mirae Asset Securities + Samsung Securities — algo execution with AI.
 * 
 * Core: Optimize execution efficiency across Korean markets (KRX).
 * - VWAP/TWAP with AI-adjusted scheduling
 * - Real-time market impact monitoring
 * - Retail herding detection (80%+ retail volume → contrarian after herding)
 * 
 * Formula: optimal_slice_t = f(VWAP_target, vol_curve, impact_estimate, herding_score)
 * Impact: I = η * σ * sqrt(|Q|/V) — square root law with Korean market calibration
 */
import { logger } from "../../lib/logger";

export interface KoreaAlgoSignal {
  symbol: string;
  direction: "LONG" | "SHORT" | "FLAT";
  strength: number;
  executionSchedule: number[];
  vwapEstimate: number;
  marketImpactBps: number;
  retailHerdingScore: number;
  contrarianSignal: number;
  ts: number;
}

const IMPACT_COEFF = 0.15; // calibrated for KRX
const HERDING_THRESHOLD = 0.7;

export function computeKoreaAlgo(
  symbol: string,
  prices: number[],
  volumes: number[],
  totalOrderQty: number,
): KoreaAlgoSignal {
  if (prices.length < 20) {
    return {
      symbol, direction: "FLAT", strength: 0, executionSchedule: [],
      vwapEstimate: 0, marketImpactBps: 0, retailHerdingScore: 0,
      contrarianSignal: 0, ts: Date.now(),
    };
  }

  // VWAP estimate from recent volume-weighted prices
  let vwapSum = 0, volSum = 0;
  for (let i = 0; i < prices.length; i++) {
    const v = volumes[i] ?? 1;
    vwapSum += prices[i] * v;
    volSum += v;
  }
  const vwapEstimate = volSum > 0 ? vwapSum / volSum : prices[prices.length - 1];

  // Market impact estimate (square root law)
  const avgDailyVol = volSum / Math.max(1, Math.floor(prices.length / 5));
  const participationRate = avgDailyVol > 0 ? totalOrderQty / avgDailyVol : 0;
  const returns = prices.slice(1).map((p, i) => prices[i] > 0 ? (p - prices[i]) / prices[i] : 0);
  const vol = Math.sqrt(returns.reduce((a, b) => a + b * b, 0) / Math.max(1, returns.length));
  const marketImpactBps = IMPACT_COEFF * vol * Math.sqrt(participationRate) * 10000;

  // Retail herding detection: volume spikes + price acceleration
  const recentVol = volumes.slice(-5).reduce((a, b) => a + b, 0) / 5;
  const avgVol = volSum / prices.length;
  const volSpike = avgVol > 0 ? recentVol / avgVol : 1;
  const priceChange = prices.length > 5 ? (prices[prices.length - 1] - prices[prices.length - 6]) / prices[prices.length - 6] : 0;
  const retailHerdingScore = Math.min(1, volSpike * Math.abs(priceChange) * 10);

  // Contrarian signal: if retail is herding, fade the move
  let contrarianSignal = 0;
  if (retailHerdingScore > HERDING_THRESHOLD) {
    contrarianSignal = -Math.sign(priceChange) * retailHerdingScore;
  }

  // Execution schedule: TWAP with volume-weighted adjustment
  const numSlices = 10;
  const executionSchedule: number[] = [];
  for (let i = 0; i < numSlices; i++) {
    const volWeight = i < volumes.length ? (volumes[volumes.length - numSlices + i] ?? 1) / avgVol : 1;
    executionSchedule.push(totalOrderQty / numSlices * (0.5 + volWeight));
  }
  // Normalize
  const schedSum = executionSchedule.reduce((a, b) => a + b, 0);
  if (schedSum > 0) {
    for (let i = 0; i < executionSchedule.length; i++) {
      executionSchedule[i] = executionSchedule[i] / schedSum * totalOrderQty;
    }
  }

  const direction: "LONG" | "SHORT" | "FLAT" =
    contrarianSignal > 0.3 ? "LONG" : contrarianSignal < -0.3 ? "SHORT" : "FLAT";
  const strength = Math.min(1, Math.abs(contrarianSignal));

  logger.debug({ symbol, direction, marketImpactBps, retailHerdingScore }, "[koreaAlgo] signal");
  return {
    symbol, direction, strength, executionSchedule, vwapEstimate,
    marketImpactBps, retailHerdingScore, contrarianSignal, ts: Date.now(),
  };
}
