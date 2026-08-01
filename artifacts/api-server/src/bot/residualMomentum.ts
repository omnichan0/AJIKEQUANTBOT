/**
 * ROBECO RESIDUAL MOMENTUM ENGINE
 * Source: Robeco Asset Management (Netherlands) — David Blitz, Pim van Vliet
 * One of the most transparent quant firms — they publish everything.
 *
 * Key insight: Raw price momentum crashes when market styles rotate.
 * Residual Momentum standardizes by IDIOSYNCRATIC RISK (not total vol) →
 * much more robust, avoids momentum crashes.
 *
 * Formula: ResidualMomentumScore = Σ(ε_{t-12→t-2}) / σ(ε_36mo)
 * = "Residual Sharpe Ratio" — steady consistent outperformance beats volatile luck
 *
 * Also implements Robeco Conservative Formula:
 * 36mo vol filter → low-vol universe → rank by Net Payout Yield + 12-1mo Momentum
 */
import { logger } from "../lib/logger";

export interface FactorReturn {
  date: number;    // timestamp
  mkt: number;     // market excess return
  smb: number;     // small minus big
  hml: number;     // high minus low (value)
}

export interface ResidualMomentumResult {
  symbol: string;
  score: number;             // Residual Momentum Score (higher = stronger momentum)
  zscore: number;            // cross-sectional z-score vs universe
  rawMomentum12_1: number;   // simple 12-1 month price return
  residualStd: number;       // idiosyncratic volatility (36mo)
  signal: "STRONG_BUY" | "BUY" | "NEUTRAL" | "SELL" | "STRONG_SELL";
  rank: number;              // rank within universe (0=best, 1=worst)
  ts: number;
}

export interface ConservativeFormulaResult {
  symbol: string;
  historicalVol36mo: number;
  netPayoutYield: number;    // div yield + net buyback yield
  momentum12_1: number;      // 12-1 month return
  combinedRank: number;      // lower = better
  inLowVolUniverse: boolean; // passed vol filter
  selected: boolean;         // in final top-100 selection
}

/**
 * Run OLS regression of asset returns on factor returns.
 * Returns alpha, betas, and residuals.
 * R_i = α + β_mkt·MKT + β_smb·SMB + β_hml·HML + ε
 */
export function factorRegression(
  assetReturns: number[],   // monthly excess returns, length T
  factorReturns: FactorReturn[],
): {
  alpha: number;
  betaMkt: number; betaSmb: number; betaHml: number;
  residuals: number[];
  residualStd: number;
} {
  const T = Math.min(assetReturns.length, factorReturns.length);
  if (T < 12) return { alpha: 0, betaMkt: 1, betaSmb: 0, betaHml: 0, residuals: [], residualStd: 0.05 };

  // Design matrix X = [1, MKT, SMB, HML]
  const X = factorReturns.slice(0, T).map(f => [1, f.mkt, f.smb, f.hml]);
  const y = assetReturns.slice(0, T);

  // OLS: β = (X'X)^{-1} X'y — simplified 4x4 system
  // Using normal equations directly
  const n = 4;
  const XtX = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) =>
    X.reduce((s, row) => s + row[i]! * row[j]!, 0)
  ));
  const Xty = Array.from({ length: n }, (_, i) =>
    X.reduce((s, row, t) => s + row[i]! * y[t]!, 0)
  );

  // Gauss-Jordan solve for small 4x4
  const aug = XtX.map((row, i) => [...row, Xty[i]!]);
  for (let col = 0; col < n; col++) {
    const pivot = aug[col]![col]!;
    if (Math.abs(pivot) < 1e-10) continue;
    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const factor = aug[row]![col]! / pivot;
      for (let k = 0; k <= n; k++) aug[row]![k]! -= factor * aug[col]![k]!;
    }
    for (let k = 0; k <= n; k++) aug[col]![k]! /= pivot;
  }
  const betas = aug.map(row => row[n]!);
  const [alpha, betaMkt, betaSmb, betaHml] = [betas[0]!, betas[1]!, betas[2]!, betas[3]!];

  const residuals = y.map((yi, t) =>
    yi - alpha - betaMkt * factorReturns[t]!.mkt - betaSmb * factorReturns[t]!.smb - betaHml * factorReturns[t]!.hml
  );
  const residualMean = residuals.reduce((s, r) => s + r, 0) / residuals.length;
  const residualStd = Math.sqrt(residuals.reduce((s, r) => s + (r - residualMean) ** 2, 0) / residuals.length) || 0.01;

  return { alpha, betaMkt, betaSmb, betaHml, residuals, residualStd };
}

/**
 * Compute Residual Momentum Score for a single asset.
 * Uses last 36 months of returns for regression, then sums residuals t-12 to t-2.
 * Score = Σ(ε_{t-12 to t-2}) / σ(ε_36mo)
 */
export function computeResidualMomentum(
  symbol: string,
  monthlyReturns: number[],   // last 36 months of monthly excess returns (newest last)
  factorReturns: FactorReturn[], // matching 36 months of factor returns
): ResidualMomentumResult {
  if (monthlyReturns.length < 13) {
    return { symbol, score: 0, zscore: 0, rawMomentum12_1: 0, residualStd: 0.05, signal: "NEUTRAL", rank: 0.5, ts: Date.now() };
  }

  const { residuals, residualStd } = factorRegression(monthlyReturns, factorReturns);

  // Sum residuals from t-12 to t-2 (skip most recent month t-1)
  const relevantResiduals = residuals.slice(Math.max(0, residuals.length - 12), residuals.length - 1);
  const residualSum = relevantResiduals.reduce((s, r) => s + r, 0);
  const score = residualStd > 0 ? residualSum / residualStd : 0;

  // Raw 12-1 month price momentum for comparison
  const rawMomentum12_1 = monthlyReturns.slice(-12, -1).reduce((s, r) => s + r, 0);

  // Signal classification (z-score will be set by cross-sectional ranking)
  let signal: ResidualMomentumResult["signal"] = "NEUTRAL";
  if (score > 2.0) signal = "STRONG_BUY";
  else if (score > 0.8) signal = "BUY";
  else if (score < -2.0) signal = "STRONG_SELL";
  else if (score < -0.8) signal = "SELL";

  logger.debug({ symbol, score: score.toFixed(3), signal }, "[ResidualMom] Computed");

  return { symbol, score, zscore: score, rawMomentum12_1, residualStd, signal, rank: 0.5, ts: Date.now() };
}

/**
 * Cross-sectional ranking: z-score all assets relative to each other.
 * Robeco trades TOP decile long, BOTTOM decile short.
 */
export function rankResidualMomentum(results: ResidualMomentumResult[]): ResidualMomentumResult[] {
  const scores = results.map(r => r.score);
  const mean = scores.reduce((s, v) => s + v, 0) / scores.length;
  const std = Math.sqrt(scores.reduce((s, v) => s + (v - mean) ** 2, 0) / scores.length) || 1;

  const sorted = [...results].sort((a, b) => b.score - a.score);

  return sorted.map((r, i) => ({
    ...r,
    zscore: (r.score - mean) / std,
    rank: i / (sorted.length - 1 || 1),
    signal: i < sorted.length * 0.1 ? "STRONG_BUY" :
      i < sorted.length * 0.3 ? "BUY" :
      i >= sorted.length * 0.9 ? "STRONG_SELL" :
      i >= sorted.length * 0.7 ? "SELL" : "NEUTRAL",
  }));
}

/**
 * Robeco Conservative Formula implementation.
 * Step 1: Filter to lowest 50% volatility (36-month std dev of monthly returns)
 * Step 2: Rank by Net Payout Yield + 12-1mo Momentum
 * Step 3: Top 100 by combined rank, equal-weight, quarterly rebalance
 */
export function conservativeFormula(
  universe: Array<{
    symbol: string;
    monthlyReturns36: number[];
    dividendYield: number;
    netBuybackYield: number;
  }>
): ConservativeFormulaResult[] {
  // Step 1: Compute 36-month historical vol
  const withVol = universe.map(u => {
    const mean = u.monthlyReturns36.reduce((s, r) => s + r, 0) / u.monthlyReturns36.length;
    const vol = Math.sqrt(u.monthlyReturns36.reduce((s, r) => s + (r - mean) ** 2, 0) / u.monthlyReturns36.length);
    const mom12_1 = u.monthlyReturns36.slice(-12, -1).reduce((s, r) => s + r, 0);
    const netPayoutYield = u.dividendYield + u.netBuybackYield;
    return { ...u, vol, mom12_1, netPayoutYield };
  });

  // Step 2: Vol filter — bottom 50%
  const sortedByVol = [...withVol].sort((a, b) => a.vol - b.vol);
  const lowVolUniverse = sortedByVol.slice(0, Math.ceil(sortedByVol.length * 0.5));

  // Step 3: Rank by yield and momentum, average ranks
  const sortedByYield = [...lowVolUniverse].sort((a, b) => b.netPayoutYield - a.netPayoutYield);
  const sortedByMom = [...lowVolUniverse].sort((a, b) => b.mom12_1 - a.mom12_1);
  const yieldRanks = new Map(sortedByYield.map((u, i) => [u.symbol, i]));
  const momRanks = new Map(sortedByMom.map((u, i) => [u.symbol, i]));

  const withRanks = lowVolUniverse.map(u => ({
    ...u,
    combinedRank: ((yieldRanks.get(u.symbol) ?? 999) + (momRanks.get(u.symbol) ?? 999)) / 2,
  }));

  const finalSorted = [...withRanks].sort((a, b) => a.combinedRank - b.combinedRank);
  const top100Symbols = new Set(finalSorted.slice(0, 100).map(u => u.symbol));

  return withVol.map(u => ({
    symbol: u.symbol,
    historicalVol36mo: u.vol,
    netPayoutYield: u.netPayoutYield,
    momentum12_1: u.mom12_1,
    combinedRank: withRanks.find(w => w.symbol === u.symbol)?.combinedRank ?? 999,
    inLowVolUniverse: lowVolUniverse.some(l => l.symbol === u.symbol),
    selected: top100Symbols.has(u.symbol),
  }));
}
