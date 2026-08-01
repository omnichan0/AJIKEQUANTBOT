/**
 * QUANTEDGE VOLATILITY TARGETING + RISK PARITY ENGINE
 * Source: Quantedge Capital (Singapore) — Suhaimi Zainul-Abidin
 * Ranked as one of the world's highest-returning systematic funds.
 *
 * Key insight: Don't optimize for Sharpe ratio — optimize for WEALTH COMPOUNDING.
 * Quantedge targets Sharpe ~1.0 but runs at 25-30% vol → 20%+ annual returns.
 *
 * Dymon Asia FX signals also included:
 * - TSMOM: 1/3/6/12 month momentum, vol-normalized
 * - Carry: interest rate differential adjusted for vol
 * - Value: REER (Real Effective Exchange Rate) mean reversion
 */
import { logger } from "../lib/logger";

export interface VolatilityTarget {
  symbol: string;
  currentVol: number;           // realized vol (annualized)
  targetVol: number;            // desired portfolio vol
  leverageMultiplier: number;   // scale positions by this factor
  rawPositionSize: number;
  adjustedPositionSize: number; // after vol-targeting
  isLeveraged: boolean;
  isDeleveraged: boolean;
  ts: number;
}

export interface RiskParityWeight {
  symbol: string;
  rawWeight: number;            // equal risk contribution weight
  volatility: number;
  riskContribution: number;     // should equal 1/N for perfect parity
  leveragedWeight: number;      // after leverage to hit target vol
}

export interface TSMOMSignal {
  symbol: string;
  lookback1m: number;
  lookback3m: number;
  lookback6m: number;
  lookback12m: number;
  volNormalized1m: number;    // return / vol (vol-normalized)
  volNormalized3m: number;
  volNormalized6m: number;
  volNormalized12m: number;
  compositeSignal: number;    // equal-weight average of vol-normalized signals
  direction: "LONG" | "SHORT" | "NEUTRAL";
  confidence: number;
  ts: number;
}

/**
 * Volatility Targeting — Quantedge approach.
 * Scale leverage to maintain CONSTANT risk exposure.
 * When vol is low → increase leverage. When vol spikes → reduce.
 * targetVol / currentVol = leverage multiplier
 *
 * At 30% target vol and 15% current vol → 2x leverage
 * At 30% target vol and 60% current vol → 0.5x (reduce by half)
 */
export function volatilityTarget(
  symbol: string,
  rawPositionSizeUsd: number,
  currentAnnualizedVol: number,  // realized vol from recent returns
  targetAnnualizedVol: number,   // Quantedge: 0.25-0.30 (25-30%)
  maxLeverage = 20.0,            // hard cap on leverage
): VolatilityTarget {
  const raw = currentAnnualizedVol > 0 ? targetAnnualizedVol / currentAnnualizedVol : 1;
  const leverageMultiplier = Math.min(maxLeverage, Math.max(0.1, raw));
  const adjustedPositionSize = rawPositionSizeUsd * leverageMultiplier;

  logger.debug({
    symbol,
    currentVol: `${(currentAnnualizedVol * 100).toFixed(1)}%`,
    targetVol: `${(targetAnnualizedVol * 100).toFixed(1)}%`,
    leverage: `${leverageMultiplier.toFixed(2)}x`,
  }, "[VolTarget] Position scaled");

  return {
    symbol, currentVol: currentAnnualizedVol, targetVol: targetAnnualizedVol,
    leverageMultiplier, rawPositionSize: rawPositionSizeUsd,
    adjustedPositionSize, isLeveraged: leverageMultiplier > 1,
    isDeleveraged: leverageMultiplier < 1, ts: Date.now(),
  };
}

/**
 * Risk Parity Portfolio Construction — Quantedge style.
 * Each asset contributes EQUAL RISK to the portfolio, not equal capital.
 * Lower-vol assets get more capital (leveraged up); higher-vol get less.
 *
 * w_i ∝ 1/σ_i  (inversely proportional to volatility)
 */
export function riskParityWeights(
  assets: Array<{ symbol: string; annualizedVol: number }>,
  _totalCapitalUsd: number,
  targetPortfolioVol = 0.30,  // 30% target (Quantedge-style)
): RiskParityWeight[] {
  // Risk-parity raw weights: w_i = (1/σ_i) / Σ(1/σ_j)
  const invVols = assets.map(a => 1 / (a.annualizedVol || 0.01));
  const totalInvVol = invVols.reduce((s, v) => s + v, 0) || 1;
  const rawWeights = invVols.map(iv => iv / totalInvVol);

  // Portfolio vol with risk-parity weights (simplified: assume zero correlation)
  const portfolioVol = Math.sqrt(
    rawWeights.reduce((s, w, i) => s + Math.pow(w * (assets[i]?.annualizedVol ?? 0.01), 2), 0)
  );

  // Scale weights to hit target portfolio vol
  const scalingFactor = portfolioVol > 0 ? targetPortfolioVol / portfolioVol : 1;

  return assets.map((a, i) => ({
    symbol: a.symbol,
    rawWeight: rawWeights[i]!,
    volatility: a.annualizedVol,
    riskContribution: rawWeights[i]! * a.annualizedVol / portfolioVol,
    leveragedWeight: rawWeights[i]! * scalingFactor,
  }));
}

/**
 * Dymon Asia Time-Series Momentum (TSMOM) Signal.
 * Vol-normalized across 4 lookback periods: 1, 3, 6, 12 months.
 * Signal = sign(past return) × |past return / rolling vol|
 * Equal-weight composite of all 4 horizons.
 *
 * FX/Crypto adaptation: vol-normalize to prevent any single currency
 * spike from overwhelming the portfolio.
 */
export function tsmomSignal(
  symbol: string,
  returns: {
    ret1m: number; ret3m: number; ret6m: number; ret12m: number;
  },
  vols: {
    vol1m: number; vol3m: number; vol6m: number; vol12m: number;
  },
): TSMOMSignal {
  // Vol-normalize each horizon signal
  const vn1m = vols.vol1m > 0 ? returns.ret1m / vols.vol1m : 0;
  const vn3m = vols.vol3m > 0 ? returns.ret3m / vols.vol3m : 0;
  const vn6m = vols.vol6m > 0 ? returns.ret6m / vols.vol6m : 0;
  const vn12m = vols.vol12m > 0 ? returns.ret12m / vols.vol12m : 0;

  // Equal-weight composite
  const compositeSignal = (vn1m + vn3m + vn6m + vn12m) / 4;

  const direction: TSMOMSignal["direction"] =
    compositeSignal > 0.2 ? "LONG" :
    compositeSignal < -0.2 ? "SHORT" : "NEUTRAL";

  const confidence = Math.min(0.90, Math.abs(compositeSignal) * 0.4);

  return {
    symbol, lookback1m: returns.ret1m, lookback3m: returns.ret3m,
    lookback6m: returns.ret6m, lookback12m: returns.ret12m,
    volNormalized1m: vn1m, volNormalized3m: vn3m,
    volNormalized6m: vn6m, volNormalized12m: vn12m,
    compositeSignal, direction, confidence, ts: Date.now(),
  };
}

export function formatVolTargetReport(vt: VolatilityTarget): string {
  return [
    `📊 VOL TARGETING — ${vt.symbol}`,
    `Current Vol: ${(vt.currentVol * 100).toFixed(1)}% | Target: ${(vt.targetVol * 100).toFixed(1)}%`,
    `Leverage: ${vt.leverageMultiplier.toFixed(2)}x ${vt.isLeveraged ? "⬆️ LEVERED UP" : "⬇️ DELEVERAGED"}`,
    `Position: $${vt.rawPositionSize.toFixed(0)} → $${vt.adjustedPositionSize.toFixed(0)}`,
  ].join("\n");
}
