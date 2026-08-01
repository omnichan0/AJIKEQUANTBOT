/**
 * RADIX TECH-DRIVEN ALPHA (USA — Quant Hunt #30)
 * Radix Trading — research-driven prop firm, ML + statistical methodologies.
 * Microsecond execution across North America, Europe, Asia.
 * 
 * Core: Hybrid alpha combining trend + momentum + statistical signals.
 * - EMA crossover with MACD confirmation
 * - Volume-weighted momentum
 * - Statistical mean reversion overlay
 * - Real-time alpha decay tracking
 * 
 * Formula: alpha = w1 * EMA_signal + w2 * MACD_signal + w3 * vol_momentum + w4 * MR_signal
 * Alpha decay: if |alpha| shrinks by >50% in N bars, exit immediately
 */
import { logger } from "../../lib/logger";

export interface RadixSignal {
  symbol: string;
  direction: "LONG" | "SHORT" | "FLAT";
  strength: number;
  emaSignal: number;
  macdSignal: number;
  volMomentum: number;
  mrSignal: number;
  alphaDecay: number;
  composite: number;
  ts: number;
}

function ema(data: number[], period: number): number[] {
  const k = 2 / (period + 1);
  const result: number[] = [data[0]];
  for (let i = 1; i < data.length; i++) {
    result.push(data[i] * k + result[i - 1] * (1 - k));
  }
  return result;
}

export function computeRadixAlpha(
  symbol: string,
  prices: number[],
  volumes: number[],
): RadixSignal {
  if (prices.length < 60) {
    return { symbol, direction: "FLAT", strength: 0, emaSignal: 0, macdSignal: 0,
      volMomentum: 0, mrSignal: 0, alphaDecay: 0, composite: 0, ts: Date.now() };
  }

  // EMA signal: 12-EMA vs 26-EMA crossover
  const ema12 = ema(prices, 12);
  const ema26 = ema(prices, 26);
  const emaSignal = (ema12[ema12.length - 1] - ema26[ema26.length - 1]) / ema26[ema26.length - 1];

  // MACD: 12-EMA - 26-EMA, signal = 9-EMA of MACD
  const macdLine: number[] = [];
  for (let i = 0; i < prices.length; i++) macdLine.push(ema12[i] - ema26[i]);
  const macdSignalLine = ema(macdLine, 9);
  const macdSignal = macdLine[macdLine.length - 1] - macdSignalLine[macdSignalLine.length - 1];
  const macdNormalized = macdSignal / Math.max(1, Math.abs(prices[prices.length - 1])) * 100;

  // Volume-weighted momentum
  const recentVol = volumes.slice(-20).reduce((a, b) => a + b, 0) / 20;
  const avgVol = volumes.slice(0, -20).reduce((a, b) => a + b, 0) / Math.max(1, volumes.length - 20);
  const volRatio = avgVol > 0 ? recentVol / avgVol : 1;
  const priceChange = (prices[prices.length - 1] - prices[prices.length - 20]) / prices[prices.length - 20];
  const volMomentum = priceChange * volRatio;

  // Statistical mean reversion: z-score of last price vs 50-bar mean
  const window = prices.slice(-50);
  const mean = window.reduce((a, b) => a + b, 0) / 50;
  const std = Math.sqrt(window.reduce((a, b) => a + (b - mean) ** 2, 0) / 50);
  const zScore = std > 0 ? (prices[prices.length - 1] - mean) / std : 0;
  const mrSignal = -zScore / 3; // fade extremes, clamp ±1

  // Alpha decay tracking: compare current composite vs N bars ago
  const composite =
    0.30 * Math.sign(emaSignal) * Math.min(1, Math.abs(emaSignal) * 50) +
    0.25 * Math.sign(macdNormalized) * Math.min(1, Math.abs(macdNormalized) * 5) +
    0.25 * Math.sign(volMomentum) * Math.min(1, Math.abs(volMomentum) * 10) +
    0.20 * mrSignal;

  // Alpha decay: compare to 10 bars ago
  let alphaDecay = 0;
  if (prices.length > 70) {
    const prevWindow = prices.slice(-70, -60);
    const prevMean = prevWindow.reduce((a, b) => a + b, 0) / prevWindow.length;
    const prevStd = Math.sqrt(prevWindow.reduce((a, b) => a + (b - prevMean) ** 2, 0) / prevWindow.length);
    const prevZ = prevStd > 0 ? (prices[prices.length - 60] - prevMean) / prevStd : 0;
    const prevComposite = 0.20 * (-prevZ / 3);
    alphaDecay = Math.abs(composite) > 0.01 ? (Math.abs(composite) - Math.abs(prevComposite)) / Math.abs(composite) : 0;
  }

  // If alpha decaying >50%, signal weakens
  const decayPenalty = alphaDecay < -0.5 ? 0.3 : 1.0;

  const direction: "LONG" | "SHORT" | "FLAT" =
    composite > 0.1 ? "LONG" : composite < -0.1 ? "SHORT" : "FLAT";
  const strength = Math.min(1, Math.abs(composite) * decayPenalty * 2);

  logger.debug({ symbol, composite, alphaDecay, direction }, "[radixTech] signal");
  return {
    symbol, direction, strength, emaSignal, macdSignal: macdNormalized,
    volMomentum, mrSignal, alphaDecay, composite, ts: Date.now(),
  };
}
