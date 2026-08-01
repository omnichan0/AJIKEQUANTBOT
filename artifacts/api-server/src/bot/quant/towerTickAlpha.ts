/**
 * TOWER RESEARCH TICK ALPHA (USA — Quant Hunt #21)
 * Tower Research Capital — HFT pioneer, moving to mid-frequency (25-30% revenue).
 * 
 * Core: Tick-level microstructure alpha with mid-frequency convergence.
 * - Autocorrelation of tick returns → predict next tick
 * - Quote-to-trade ratio detection → toxicity warning
 * - Microprice (weighted by volume) → better fair value than mid
 * - Tick rule classification → aggressive vs passive flow
 * 
 * Formula: microprice = (bid * ask_size + ask * bid_size) / (bid_size + ask_size)
 * Alpha = (microprice - mid) / mid + AC1_coefficient * last_tick_return
 */
import { logger } from "../../lib/logger";

export interface TowerSignal {
  symbol: string;
  direction: "LONG" | "SHORT" | "FLAT";
  strength: number;
  microprice: number;
  midPrice: number;
  micropriceEdge: number;
  autocorrelation: number;
  quoteToTradeRatio: number;
  toxicityScore: number;
  holdingPeriod: "TICK" | "SECONDS" | "MINUTES";
  ts: number;
}

export function computeTowerTick(
  symbol: string,
  bidPrice: number, askPrice: number,
  bidSize: number, askSize: number,
  tickReturns: number[],  // recent tick returns
  quoteCount: number, tradeCount: number,
): TowerSignal {
  const midPrice = (bidPrice + askPrice) / 2;
  const microprice = (bidPrice * askSize + askPrice * bidSize) / (bidSize + askSize);
  const micropriceEdge = midPrice > 0 ? (microprice - midPrice) / midPrice : 0;

  // Autocorrelation of tick returns (lag-1)
  let autocorrelation = 0;
  if (tickReturns.length > 10) {
    const n = tickReturns.length - 1;
    const mean = tickReturns.reduce((a, b) => a + b, 0) / tickReturns.length;
    let cov = 0, varX = 0;
    for (let i = 0; i < n; i++) {
      cov += (tickReturns[i] - mean) * (tickReturns[i + 1] - mean);
      varX += (tickReturns[i] - mean) ** 2;
    }
    autocorrelation = varX > 0 ? cov / varX : 0;
  }

  // Quote-to-trade ratio: high = lots of cancellations = toxic
  const quoteToTradeRatio = tradeCount > 0 ? quoteCount / tradeCount : 1;
  const toxicityScore = Math.min(1, Math.max(0, (quoteToTradeRatio - 1) / 4));

  // Predict next tick: microprice edge + autocorrelation × last return
  const lastReturn = tickReturns[tickReturns.length - 1] ?? 0;
  const predictedMove = micropriceEdge + autocorrelation * lastReturn;

  // Holding period based on signal strength
  const holdingPeriod: "TICK" | "SECONDS" | "MINUTES" =
    Math.abs(predictedMove) > 0.001 ? "TICK" :
    Math.abs(predictedMove) > 0.0005 ? "SECONDS" : "MINUTES";

  const direction: "LONG" | "SHORT" | "FLAT" =
    predictedMove > 0.0003 ? "LONG" :
    predictedMove < -0.0003 ? "SHORT" : "FLAT";
  const strength = Math.min(1, Math.abs(predictedMove) * 500 * (1 - toxicityScore));

  logger.debug({ symbol, microprice, micropriceEdge, autocorrelation, toxicityScore, direction }, "[towerTick] signal");
  return {
    symbol, direction, strength, microprice, midPrice,
    micropriceEdge, autocorrelation, quoteToTradeRatio,
    toxicityScore, holdingPeriod, ts: Date.now(),
  };
}
