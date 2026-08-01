/**
 * SUSQUEHANNA VOLATILITY ARBITRAGE (USA — Quant Hunt #18)
 * Susquehanna International Group (SIG) — global options MM + quant firm.
 * 
 * Core: Volatility arbitrage — exploit IV vs RV mismatch.
 * - If IV > RV: sell options (collect premium), delta-hedge
 * - If IV < RV: buy options (pay premium), delta-hedge
 * 
 * Formula: vol_edge = IV - RV
 * Sharpe ≈ vol_edge / (σ_vol * sqrt(T))
 * Delta hedge: d(N(d1)) per unit spot move — Black-Scholes delta
 * 
 * Key: SIG uses ML + poker-style risk management (founded by poker players).
 */
import { logger } from "../../lib/logger";

export interface VolArbSignal {
  symbol: string;
  direction: "LONG" | "SHORT" | "FLAT";
  strength: number;
  impliedVol: number;
  realizedVol: number;
  volEdge: number;
  deltaHedgeRequired: boolean;
  optionType: "CALL" | "PUT" | "STRADDLE";
  edgeSharpe: number;
  ts: number;
}

export function computeVolArb(
  symbol: string,
  impliedVol: number,    // annualized IV from options chain
  prices: number[],      // for realized vol calculation
  dte = 30,              // days to expiration
): VolArbSignal {
  // Compute realized volatility from price history
  const returns: number[] = [];
  for (let i = 1; i < prices.length; i++) {
    if (prices[i - 1] > 0) returns.push(Math.log(prices[i] / prices[i - 1]));
  }
  if (returns.length < 5) {
    return { symbol, direction: "FLAT", strength: 0, impliedVol, realizedVol: 0,
      volEdge: 0, deltaHedgeRequired: false, optionType: "STRADDLE", edgeSharpe: 0, ts: Date.now() };
  }
  const meanReturn = returns.reduce((a, b) => a + b, 0) / returns.length;
  const variance = returns.reduce((a, b) => a + (b - meanReturn) ** 2, 0) / returns.length;
  const realizedVol = Math.sqrt(variance) * Math.sqrt(252);

  // Volatility edge
  const volEdge = impliedVol - realizedVol;
  const T = dte / 365;

  // Edge Sharpe: vol_edge / (vol_of_vol * sqrt(T))
  // Approximate vol-of-vol as 20% of realized vol
  const volOfVol = Math.max(0.05, realizedVol * 0.2);
  const edgeSharpe = volEdge / (volOfVol * Math.sqrt(T));

  // Signal direction
  let direction: "LONG" | "SHORT" | "FLAT" = "FLAT";
  let optionType: "CALL" | "PUT" | "STRADDLE" = "STRADDLE";
  let strength = 0;

  if (volEdge > 0.02) {
    // IV > RV → sell premium (short vol)
    direction = "SHORT";
    optionType = "STRADDLE"; // sell straddle to be delta-neutral
    strength = Math.min(1, Math.abs(edgeSharpe) * 0.5);
  } else if (volEdge < -0.02) {
    // IV < RV → buy vol
    direction = "LONG";
    optionType = "STRADDLE"; // buy straddle
    strength = Math.min(1, Math.abs(edgeSharpe) * 0.5);
  }

  // Delta hedge always required for vol arb
  const deltaHedgeRequired = direction !== "FLAT";

  logger.debug({ symbol, impliedVol, realizedVol, volEdge, edgeSharpe, direction }, "[susquehannaVolArb] signal");
  return {
    symbol, direction, strength, impliedVol, realizedVol,
    volEdge, deltaHedgeRequired, optionType, edgeSharpe, ts: Date.now(),
  };
}
