/**
 * INDIA NSE ALPHA ENGINE
 * Source: SEBI Study 2025, Edelweiss Altiva SIF, Nifty200 Momentum Index
 *
 * Key India edges:
 * 1. QMJ Factor: Quality Minus Junk = 0.92%/month alpha in India (dominant anomaly)
 * 2. Options Writing Edge: 91% of retail F&O traders lose money — SELL premium
 * 3. Gamma Exposure (GEX): positive gamma = mean reversion, negative = momentum
 * 4. NSE Momentum Ratio: Return/Vol over 6M + 12M (Nifty200 methodology)
 * 5. Weekly Expiry Pin Risk: Nifty on Thursday, BankNifty on Wednesday
 * 6. OBI Unfiltered: raw order book imbalance predicts 5-min direction (BankNifty)
 */
import { logger } from "../lib/logger";

export interface NSEMomentumScore {
  symbol: string;
  mr6m: number;             // 6-month Momentum Ratio = Return6m / Vol6m
  mr12m: number;            // 12-month Momentum Ratio = Return12m / Vol12m
  z6: number;               // z-score of MR6m in universe
  z12: number;              // z-score of MR12m in universe
  weightedZScore: number;   // 50% z6 + 50% z12
  nms: number;              // Normalized Momentum Score
  marketCapWeight: number;  // NMS × free-float market cap
  signal: "BUY" | "SELL" | "NEUTRAL";
  ts: number;
}

export interface QMJScore {
  symbol: string;
  // Profitability
  roe: number;           // Return on Equity
  roa: number;           // Return on Assets
  grossProfitMargin: number;
  // Safety
  debtToEquity: number;  // lower = safer
  earningsStability: number; // 0..1
  // Growth
  salesGrowth3y: number;
  epsGrowth3y: number;
  // Final
  qualityScore: number;  // 0..1 — higher = better quality
  junkScore: number;     // 0..1 — higher = more junk
  qmjAlpha: number;      // expected monthly alpha (0.92% max)
  signal: "LONG_QUALITY" | "SHORT_JUNK" | "NEUTRAL";
  ts: number;
}

export interface GEXSignal {
  symbol: string;
  totalGex: number;         // Total Gamma Exposure ($M)
  gexFlip: number;          // price at which gamma flips negative
  isPositiveGamma: boolean; // market maker hedging suppresses vol = mean revert
  isNegativeGamma: boolean; // market maker hedging amplifies moves = momentum
  tradingMode: "MEAN_REVERT" | "MOMENTUM_BREAKOUT" | "NEUTRAL";
  keyStrikeLevels: number[]; // pin risk strikes
  ts: number;
}

export interface NSEOptionsFlowSignal {
  symbol: string;
  volOiRatio: number;       // volume / open interest — >1 = aggressive opening
  isSmartMoneySweep: boolean;
  sweepDirection: "CALL_SWEEP" | "PUT_SWEEP" | "NONE";
  deltaPressure: number;    // net delta change in option market makers' books
  expiryDayEffect: boolean; // true on weekly expiry day (Thur for Nifty)
  pinRiskLevel: number;     // nearest major OI strike
  signal: "BUY" | "SELL" | "SELL_PREMIUM" | "NEUTRAL";
  ts: number;
}

/**
 * NSE Momentum Ratio (Nifty200 Momentum 30 methodology).
 * MR_t = Price_Return_t / σ_p (volatility-dampened momentum)
 * NMS: normalized so it's always positive for portfolio weighting.
 */
export function computeNSEMomentum(
  symbol: string,
  returns6m: number[],  // daily returns over 6 months
  returns12m: number[], // daily returns over 12 months
  universeMR6: number[], universeMR12: number[], // cross-section for z-scoring
): NSEMomentumScore {
  const ret6m = returns6m.reduce((s, r) => s + r, 0);
  const ret12m = returns12m.reduce((s, r) => s + r, 0);

  const vol6m = Math.sqrt(returns6m.reduce((s, r) => s + r ** 2, 0) / returns6m.length) * Math.sqrt(252);
  const vol12m = Math.sqrt(returns12m.reduce((s, r) => s + r ** 2, 0) / returns12m.length) * Math.sqrt(252);

  const mr6m = vol6m > 0 ? ret6m / vol6m : 0;
  const mr12m = vol12m > 0 ? ret12m / vol12m : 0;

  // Cross-sectional z-scoring
  const mean6 = universeMR6.reduce((s, v) => s + v, 0) / (universeMR6.length || 1);
  const std6 = Math.sqrt(universeMR6.reduce((s, v) => s + (v - mean6) ** 2, 0) / (universeMR6.length || 1)) || 0.01;
  const mean12 = universeMR12.reduce((s, v) => s + v, 0) / (universeMR12.length || 1);
  const std12 = Math.sqrt(universeMR12.reduce((s, v) => s + (v - mean12) ** 2, 0) / (universeMR12.length || 1)) || 0.01;

  const z6 = (mr6m - mean6) / std6;
  const z12 = (mr12m - mean12) / std12;
  const weightedZScore = 0.5 * z6 + 0.5 * z12;

  // NMS: always positive for weighting
  const nms = weightedZScore >= 0 ? 1 + weightedZScore : 1 / (1 - weightedZScore);

  const signal: NSEMomentumScore["signal"] = weightedZScore > 1.0 ? "BUY" : weightedZScore < -1.0 ? "SELL" : "NEUTRAL";

  return { symbol, mr6m, mr12m, z6, z12, weightedZScore, nms, marketCapWeight: nms, signal, ts: Date.now() };
}

/**
 * Quality Minus Junk (QMJ) Factor.
 * Strongest factor in India at 0.92%/month alpha.
 * Quality = high ROE + high ROA + high margins + low leverage + stable earnings.
 */
export function computeQMJ(
  symbol: string,
  roe: number, roa: number, grossProfitMargin: number,
  debtToEquity: number, earningsStability: number,
  salesGrowth3y: number, epsGrowth3y: number,
): QMJScore {
  // Profitability score (higher = better)
  const profScore = Math.min(1, (roe / 0.25 + roa / 0.15 + grossProfitMargin / 0.40) / 3);

  // Safety score (higher D/E = lower safety)
  const safetyScore = Math.min(1, earningsStability * 0.5 + Math.max(0, 1 - debtToEquity / 2) * 0.5);

  // Growth score
  const growthScore = Math.min(1, Math.max(0, (salesGrowth3y + epsGrowth3y) / 0.30));

  // Combined quality score — equal weight
  const qualityScore = (profScore + safetyScore + growthScore) / 3;
  const junkScore = 1 - qualityScore;

  // Expected alpha: 0.92% per month at quality score = 1.0
  const qmjAlpha = 0.0092 * qualityScore;

  const signal: QMJScore["signal"] =
    qualityScore > 0.65 ? "LONG_QUALITY" :
    qualityScore < 0.35 ? "SHORT_JUNK" : "NEUTRAL";

  return { symbol, roe, roa, grossProfitMargin, debtToEquity, earningsStability, salesGrowth3y, epsGrowth3y, qualityScore, junkScore, qmjAlpha, signal, ts: Date.now() };
}

/**
 * Gamma Exposure (GEX) Signal for NSE.
 * Positive GEX: MMs long gamma → hedge by selling rallies/buying dips → mean reversion
 * Negative GEX: MMs short gamma → hedge by buying rallies/selling dips → momentum
 */
export function computeGEX(
  symbol: string,
  callOIByStrike: Record<number, number>,  // strike → call OI
  putOIByStrike: Record<number, number>,   // strike → put OI
  spotPrice: number,
  impliedVol: number,
  daysToExpiry: number,
): GEXSignal {
  // Simplified GEX: Σ(call OI × gamma) - Σ(put OI × gamma)
  // Using approximate gamma = φ(d1)/(S × σ × √T)
  const T = daysToExpiry / 252;
  const sigSqrtT = impliedVol * Math.sqrt(T) || 0.01;

  let totalGex = 0;
  const strikes = Object.keys(callOIByStrike).map(Number);
  const keyStrikeLevels: number[] = [];

  for (const strike of strikes) {
    const d1 = (Math.log(spotPrice / strike) + 0.5 * impliedVol ** 2 * T) / sigSqrtT;
    // Standard normal PDF approximation
    const gamma = Math.exp(-0.5 * d1 ** 2) / (Math.sqrt(2 * Math.PI) * spotPrice * sigSqrtT);
    const callGex = (callOIByStrike[strike] ?? 0) * gamma * spotPrice ** 2 * 0.01;
    const putGex = (putOIByStrike[strike] ?? 0) * gamma * spotPrice ** 2 * 0.01;
    totalGex += callGex - putGex;

    // Track high-OI strikes as pin risk levels
    if ((callOIByStrike[strike] ?? 0) + (putOIByStrike[strike] ?? 0) > 50000) {
      keyStrikeLevels.push(strike);
    }
  }

  const isPositiveGamma = totalGex > 0;
  const isNegativeGamma = totalGex < 0;
  const tradingMode: GEXSignal["tradingMode"] = isPositiveGamma ? "MEAN_REVERT" : isNegativeGamma ? "MOMENTUM_BREAKOUT" : "NEUTRAL";

  // GEX flip level (nearest strike where gamma changes sign — simplified)
  const gexFlip = keyStrikeLevels.length > 0
    ? keyStrikeLevels.reduce((prev, curr) => Math.abs(curr - spotPrice) < Math.abs(prev - spotPrice) ? curr : prev)
    : spotPrice;

  return { symbol, totalGex, gexFlip, isPositiveGamma, isNegativeGamma, tradingMode, keyStrikeLevels: keyStrikeLevels.slice(0, 5), ts: Date.now() };
}

/**
 * NSE Options Flow Smart Money Detector.
 * Volume/OI > 1 = aggressive opening sweep (smart money).
 * Weekly expiry day pin risk for Nifty (Thursday) and BankNifty (Wednesday).
 */
export function nseOptionsFlowSignal(
  symbol: string,
  callVolume: number, callOI: number, callPremium: number,
  putVolume: number, putOI: number, putPremium: number,
  spotPrice: number,
  todayDayOfWeek: number, // 0=Mon, 4=Fri
): NSEOptionsFlowSignal {
  const callVolOi = callOI > 0 ? callVolume / callOI : 0;
  const putVolOi = putOI > 0 ? putVolume / putOI : 0;

  // Smart money sweep: Vol/OI > 1 AND premium > ₹50L
  const isCallSweep = callVolOi > 1.0 && callPremium > 5_000_000;
  const isPutSweep = putVolOi > 1.0 && putPremium > 5_000_000;
  const isSmartMoneySweep = isCallSweep || isPutSweep;
  const sweepDirection: NSEOptionsFlowSignal["sweepDirection"] =
    isCallSweep && !isPutSweep ? "CALL_SWEEP" :
    isPutSweep && !isCallSweep ? "PUT_SWEEP" : "NONE";

  // Net delta pressure from option market maker hedging
  const deltaPressure = (callPremium - putPremium) / (callPremium + putPremium + 1);

  // Expiry day effect: Nifty = Thursday (4), BankNifty = Wednesday (3)
  const expiryDayEffect =
    (symbol.includes("NIFTY") && !symbol.includes("BANK") && todayDayOfWeek === 4) ||
    (symbol.includes("BANKNIFTY") && todayDayOfWeek === 3);

  // Pin risk: price gravitates to max pain strike near expiry
  const pinRiskLevel = spotPrice; // simplified — would compute max pain in production

  let signal: NSEOptionsFlowSignal["signal"] = "NEUTRAL";
  if (expiryDayEffect) signal = "SELL_PREMIUM"; // Sell options premium near expiry
  else if (sweepDirection === "CALL_SWEEP") signal = "BUY";
  else if (sweepDirection === "PUT_SWEEP") signal = "SELL";

  if (isSmartMoneySweep) {
    logger.info({ symbol, sweepDirection, deltaPressure: deltaPressure.toFixed(2) }, "[NSE] 🏦 Smart money sweep detected");
  }

  return { symbol, volOiRatio: Math.max(callVolOi, putVolOi), isSmartMoneySweep, sweepDirection, deltaPressure, expiryDayEffect, pinRiskLevel, signal, ts: Date.now() };
}
