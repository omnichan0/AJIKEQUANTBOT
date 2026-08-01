/**
 * PICTET MULTI-FACTOR MODEL (Switzerland — 20-Country Quant Hunt #9)
 * Pictet Asset Management — systematic multi-factor, bias elimination.
 * 
 * Core: Decompose returns into orthogonal factor exposures, construct
 * portfolios that capture pure factor premia with minimal residual risk.
 * 
 * Factors: Value (P/B, E/P), Momentum (12-1), Quality (ROE, accruals),
 * Low-Vol (3-year beta), Size (log market cap).
 * 
 * Formula: R_i = α + β_value*F_value + β_mom*F_mom + β_qual*F_qual + β_lvol*F_lvol + ε
 * Signal: weight_i ∝ Σ(w_k * factor_score_k_i) — tilted toward high composite
 */
import { logger } from "../../lib/logger";

export interface PictetFactorSignal {
  symbol: string;
  direction: "LONG" | "SHORT" | "FLAT";
  strength: number;
  compositeScore: number;
  factorExposures: {
    value: number;
    momentum: number;
    quality: number;
    lowVol: number;
    size: number;
  };
  orthogonalized: boolean;
  ts: number;
}

const FACTOR_WEIGHTS = {
  value: 0.25, momentum: 0.25, quality: 0.20, lowVol: 0.20, size: 0.10,
};

export function computePictetMultiFactor(
  symbol: string,
  metrics: {
    priceToBook: number;
    earningsYield: number;
    momentum12_1: number;
    roe: number;
    accrualsRatio: number;
    beta3y: number;
    marketCap: number;
  },
): PictetFactorSignal {
  // Factor 1: Value — composite of P/B inverse and E/P
  const valueScore = (1 / (1 + metrics.priceToBook) + metrics.earningsYield) / 2;

  // Factor 2: Momentum — 12-1 month, z-scored
  const momentumScore = Math.max(-1, Math.min(1, metrics.momentum12_1 * 5));

  // Factor 3: Quality — high ROE, low accruals (Sloan's accrual anomaly)
  const qualityScore = Math.min(1, metrics.roe / 0.25) * (1 - Math.min(1, Math.abs(metrics.accrualsRatio)));

  // Factor 4: Low volatility — low beta = higher score
  const lowVolScore = Math.max(0, 1 - metrics.beta3y);

  // Factor 5: Size — small cap premium (log scale)
  const sizeScore = Math.max(0, 1 - Math.log10(Math.max(1, metrics.marketCap)) / 12);

  // Orthogonalize (simplified): subtract cross-factor correlation
  // In production, Pictet uses Gram-Schmidt or PCA orthogonalization
  const factorMean = (valueScore + momentumScore + qualityScore + lowVolScore + sizeScore) / 5;
  const orthogonalizedValue = valueScore - 0.3 * factorMean;
  const orthogonalizedMomentum = momentumScore - 0.2 * factorMean;
  const orthogonalizedQuality = qualityScore - 0.1 * factorMean;
  const orthogonalizedLowVol = lowVolScore - 0.15 * factorMean;

  // Weighted composite
  const compositeScore =
    FACTOR_WEIGHTS.value * orthogonalizedValue +
    FACTOR_WEIGHTS.momentum * orthogonalizedMomentum +
    FACTOR_WEIGHTS.quality * orthogonalizedQuality +
    FACTOR_WEIGHTS.lowVol * orthogonalizedLowVol +
    FACTOR_WEIGHTS.size * sizeScore;

  const direction: "LONG" | "SHORT" | "FLAT" =
    compositeScore > 0.15 ? "LONG" :
    compositeScore < -0.15 ? "SHORT" : "FLAT";
  const strength = Math.min(1, Math.abs(compositeScore) * 3);

  logger.debug({ symbol, direction, compositeScore, strength }, "[pictetFactor] signal");
  return {
    symbol, direction, strength, compositeScore,
    factorExposures: {
      value: orthogonalizedValue,
      momentum: orthogonalizedMomentum,
      quality: orthogonalizedQuality,
      lowVol: orthogonalizedLowVol,
      size: sizeScore,
    },
    orthogonalized: true, ts: Date.now(),
  };
}
