/**
 * CHINESE MARKET FACTOR MODEL (CH-4) + HIGH-FLYER LOB SIGNALS
 * Source: Mingshi Investment (Prof. Yu Yuan + Prof. Stambaugh, Wharton)
 *         High-Flyer / Lingjun — China's #1 quant firms
 *
 * CH-4 Model: R_i = α + β_MKT·MKT + β_SMB·SMB_LSY + β_VMG·VMG + β_PMN·PMN
 * PMN = Pessimistic Minus Optimistic (11-anomaly behavioral mispricing factor)
 *
 * Key China-specific insights:
 * 1. T+1 constraint: retail can't do intraday roundtrips → quants exploit this
 * 2. 80% retail volume → systematic herding overshoots → mean reversion alpha
 * 3. Shell company premium: standard B/M ratio fails → use E/P + C/P + S/P composite
 * 4. VPR cap: NEVER exceed 15% of avg volume (Lingjun Feb 2024 crash lesson)
 */
import { logger } from "../lib/logger";

export interface CH4FactorReturn {
  date: number;
  mkt: number;      // free-float value-weighted market excess return
  smb: number;      // SMB_LSY — lagged 3 months, free-float adjusted
  vmg: number;      // Value Minus Growth using E/P + C/P + S/P composite
  pmn: number;      // Pessimistic Minus Optimistic (11 behavioral anomalies)
}

export interface CH4AlphaResult {
  symbol: string;
  alpha: number;           // excess return unexplained by CH-4 factors
  betaMkt: number;
  betaSmb: number;
  betaVmg: number;
  betaPmn: number;
  residualStd: number;
  informationRatio: number; // alpha / residualStd
  signal: "ALPHA_BUY" | "ALPHA_SELL" | "NEUTRAL";
  ts: number;
}

export interface RetailHerdingSignal {
  symbol: string;
  retailOrderFlowImbalance: number; // positive = retail buying pressure
  herdingIntensity: number;         // 0..1 — how strong the herding is
  isOvershooting: boolean;          // true = likely to mean-revert
  meanReversionSignal: "SHORT" | "LONG" | "NEUTRAL";
  expectedRevertDays: number;       // Mingshi avg holding period: 5 days
  confidence: number;
  ts: number;
}

export interface VPRGuardResult {
  symbol: string;
  avgVolumePerMinute: number;
  proposedOrderSize: number;
  maxAllowedSize: number;           // 15% of avg volume
  cappedSize: number;
  wasThrottled: boolean;
  throttleReason?: string;
  ts: number;
}

/**
 * CH-4 Factor Regression for China A-shares.
 * Returns alpha (excess return) and factor betas.
 * Key difference from US Fama-French: uses SMB_LSY (lagged, free-float adjusted)
 * and VMG (multi-metric value, not just B/M) to avoid shell company contamination.
 */
export function ch4FactorRegression(
  symbol: string,
  monthlyReturns: number[],    // monthly excess returns (newest last), min 12
  factorReturns: CH4FactorReturn[],
): CH4AlphaResult {
  const T = Math.min(monthlyReturns.length, factorReturns.length);
  if (T < 12) {
    return { symbol, alpha: 0, betaMkt: 1, betaSmb: 0, betaVmg: 0, betaPmn: 0, residualStd: 0.05, informationRatio: 0, signal: "NEUTRAL", ts: Date.now() };
  }

  // OLS: R_i = α + β1·MKT + β2·SMB + β3·VMG + β4·PMN + ε
  const n = 5; // intercept + 4 factors
  const X = factorReturns.slice(0, T).map(f => [1, f.mkt, f.smb, f.vmg, f.pmn]);
  const y = monthlyReturns.slice(0, T);

  // Gauss-Jordan OLS
  const XtX = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) =>
    X.reduce((s, row) => s + (row[i] ?? 0) * (row[j] ?? 0), 0)
  ));
  const Xty = Array.from({ length: n }, (_, i) =>
    X.reduce((s, row, t) => s + (row[i] ?? 0) * (y[t] ?? 0), 0)
  );
  const aug = XtX.map((row, i) => [...row, Xty[i]!]);
  for (let col = 0; col < n; col++) {
    const pivot = aug[col]![col]!;
    if (Math.abs(pivot) < 1e-12) continue;
    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const f = aug[row]![col]! / pivot;
      for (let k = 0; k <= n; k++) aug[row]![k]! -= f * aug[col]![k]!;
    }
    for (let k = 0; k <= n; k++) aug[col]![k]! /= pivot;
  }
  const betas = aug.map(row => row[n]!);
  const [alpha, betaMkt, betaSmb, betaVmg, betaPmn] = betas;

  const residuals = y.map((yi, t) =>
    yi - alpha! - betaMkt! * factorReturns[t]!.mkt - betaSmb! * factorReturns[t]!.smb
       - betaVmg! * factorReturns[t]!.vmg - betaPmn! * factorReturns[t]!.pmn
  );
  const residMean = residuals.reduce((s, r) => s + r, 0) / residuals.length;
  const residualStd = Math.sqrt(residuals.reduce((s, r) => s + (r - residMean) ** 2, 0) / residuals.length) || 0.01;
  const annualizedAlpha = (alpha ?? 0) * 12;
  const informationRatio = residualStd > 0 ? annualizedAlpha / (residualStd * Math.sqrt(12)) : 0;

  const signal: CH4AlphaResult["signal"] =
    informationRatio > 0.5 ? "ALPHA_BUY" :
    informationRatio < -0.5 ? "ALPHA_SELL" : "NEUTRAL";

  return {
    symbol, alpha: annualizedAlpha, betaMkt: betaMkt!, betaSmb: betaSmb!,
    betaVmg: betaVmg!, betaPmn: betaPmn!, residualStd, informationRatio, signal, ts: Date.now(),
  };
}

/**
 * China Retail Herding Detection.
 * 80% of A-share volume is retail → herding creates overshoots → mean reversion.
 * Mingshi avg hold: 5 days. Strategy: detect herding peak → take opposite position.
 *
 * Inputs: retail order flow (from tick data showing small-lot orders),
 * price deviation from fair value, turnover ratio
 */
export function detectRetailHerding(
  symbol: string,
  retailOrderImbalance: number,  // +1 = all retail buying, -1 = all selling
  priceDevFromFairValue: number, // % deviation from estimated fair value
  turnoverRatio: number,         // today vol / avg vol — high = retail frenzy
): RetailHerdingSignal {
  const herdingIntensity = Math.min(1, Math.abs(retailOrderImbalance) * turnoverRatio * 0.5);
  const isOvershooting = herdingIntensity > 0.6 && Math.abs(priceDevFromFairValue) > 0.03;

  let meanReversionSignal: RetailHerdingSignal["meanReversionSignal"] = "NEUTRAL";
  if (isOvershooting) {
    // Retail buying too hard → price overshooting up → SHORT (sell against retail panic buying)
    meanReversionSignal = retailOrderImbalance > 0 ? "SHORT" : "LONG";
  }

  const confidence = isOvershooting ? Math.min(0.80, herdingIntensity * 0.9) : 0;
  // Mingshi's average mean reversion horizon: 5 trading days
  const expectedRevertDays = isOvershooting ? Math.max(2, Math.ceil(5 / herdingIntensity)) : 0;

  if (isOvershooting) {
    logger.info({ symbol, herdingIntensity: herdingIntensity.toFixed(2), meanReversionSignal, expectedRevertDays },
      "[CH-4] 🚨 Retail herding overshoot detected — mean reversion signal"
    );
  }

  return {
    symbol, retailOrderFlowImbalance: retailOrderImbalance, herdingIntensity,
    isOvershooting, meanReversionSignal, expectedRevertDays, confidence, ts: Date.now(),
  };
}

/**
 * Volume Participation Rate Guard.
 * CRITICAL: Lingjun's February 2024 crash dumped ₦2.56B in 1 minute → regulatory freeze.
 * Hard rule: NEVER exceed 15% of average volume per time slice.
 * Auto-throttle if price moves >1σ within any 1-minute window.
 */
export function vprGuard(
  symbol: string,
  proposedOrderSizeUsd: number,
  avgVolumePerMinuteUsd: number,
  currentPriceChange1min: number, // abs % change in last minute
  dailyVolatility: number,         // σ for auto-throttle check
): VPRGuardResult {
  const VPR_CAP = 0.15; // 15% max participation rate
  const maxAllowedSize = avgVolumePerMinuteUsd * VPR_CAP;

  // Auto-throttle if price already moving >1σ in this minute
  const sigmaBreached = Math.abs(currentPriceChange1min) > dailyVolatility / Math.sqrt(390);
  const cappedSize = sigmaBreached ? 0 : Math.min(proposedOrderSizeUsd, maxAllowedSize);
  const wasThrottled = cappedSize < proposedOrderSizeUsd;

  let throttleReason: string | undefined;
  if (sigmaBreached) throttleReason = `1-min price move ${(currentPriceChange1min*100).toFixed(2)}% > 1σ threshold — execution frozen`;
  else if (proposedOrderSizeUsd > maxAllowedSize) throttleReason = `Order size ${proposedOrderSizeUsd} > 15% VPR cap ${maxAllowedSize.toFixed(0)}`;

  if (wasThrottled) {
    logger.warn({ symbol, proposedOrderSizeUsd, cappedSize, throttleReason }, "[VPR] ⚠️ Order throttled");
  }

  return {
    symbol, avgVolumePerMinute: avgVolumePerMinuteUsd, proposedOrderSize: proposedOrderSizeUsd,
    maxAllowedSize, cappedSize, wasThrottled, throttleReason, ts: Date.now(),
  };
}
