/**
 * VOLEON ML STATISTICAL ARBITRAGE (USA — Quant Hunt #24)
 * Voleon Group — ML-powered stat arb, founded by Berkeley professor.
 * 
 * Core: Deep learning for statistical arbitrage with autoencoder signal extraction.
 * - Autoencoder compresses high-dimensional features into latent factors
 * - Neural network predicts residual returns after factor model removal
 * - Portfolio optimization with transaction cost awareness
 * 
 * Architecture (simplified TS implementation):
 * 1. Feature matrix: returns, volatility, volume, microstructure → 50+ features
 * 2. Autoencoder: compress to K latent factors (PCA-like)
 * 3. Residual = actual return - predicted from latent factors
 * 4. Signal: z-score of residual → mean reversion bet
 * 
 * Formula: residual_i = r_i - Σ(β_k * latent_k)
 * Signal: -z(residual_i) if |z| > 2 (mean reversion)
 */
import { logger } from "../../lib/logger";

export interface VoleonSignal {
  symbol: string;
  direction: "LONG" | "SHORT" | "FLAT";
  strength: number;
  latentFactors: number[];
  residualZ: number;
  predictedReturn: number;
  modelConfidence: number;
  ts: number;
}

const NUM_LATENT = 3;
const LOOKBACK = 60;
const ENTRY_Z = 2.0;

export function computeVoleonStatArb(
  symbol: string,
  features: number[][],  // N × K feature matrix (returns, vol, volume, etc.)
): VoleonSignal {
  if (features.length < LOOKBACK || features[0].length < 5) {
    return { symbol, direction: "FLAT", strength: 0, latentFactors: [],
      residualZ: 0, predictedReturn: 0, modelConfidence: 0, ts: Date.now() };
  }

  // Simplified autoencoder: PCA via SVD-like decomposition
  // Use returns (column 0) as primary signal, extract latent factors
  const returns = features.map(f => f[0]);

  // Compute covariance matrix of features
  const numFeatures = Math.min(features[0].length, 10);
  const cov: number[][] = Array.from({ length: numFeatures }, () => new Array(numFeatures).fill(0));
  for (let i = 0; i < numFeatures; i++) {
    for (let j = 0; j < numFeatures; j++) {
      let sum = 0;
      for (let t = 0; t < features.length; t++) {
        sum += features[t][i] * features[t][j];
      }
      cov[i][j] = sum / features.length;
    }
  }

  // Extract top-K latent factors via power iteration (simplified PCA)
  const latentFactors: number[] = [];
  for (let k = 0; k < NUM_LATENT; k++) {
    let v = new Array(numFeatures).fill(1 / Math.sqrt(numFeatures));
    for (let iter = 0; iter < 20; iter++) {
      const newV = new Array(numFeatures).fill(0);
      for (let i = 0; i < numFeatures; i++) {
        for (let j = 0; j < numFeatures; j++) {
          newV[i] += cov[i][j] * v[j];
        }
      }
      const norm = Math.sqrt(newV.reduce((a, b) => a + b * b, 0));
      if (norm > 0) for (let i = 0; i < numFeatures; i++) v[i] = newV[i] / norm;
    }
    // Eigenvalue = v^T * cov * v
    let eigenval = 0;
    for (let i = 0; i < numFeatures; i++) {
      for (let j = 0; j < numFeatures; j++) {
        eigenval += v[i] * cov[i][j] * v[j];
      }
    }
    latentFactors.push(eigenval);

    // Deflate covariance (remove this component)
    for (let i = 0; i < numFeatures; i++) {
      for (let j = 0; j < numFeatures; j++) {
        cov[i][j] -= eigenval * v[i] * v[j];
      }
    }
  }

  // Predicted return from latent factors (simplified linear model)
  const predictedReturn = latentFactors.reduce((a, b) => a + b, 0) * 0.001;

  // Residual: actual - predicted
  const lastReturn = returns[returns.length - 1];
  const residual = lastReturn - predictedReturn;

  // Z-score of residual over lookback
  const recentResiduals = returns.slice(-LOOKBACK).map(r => r - predictedReturn);
  const resMean = recentResiduals.reduce((a, b) => a + b, 0) / recentResiduals.length;
  const resStd = Math.sqrt(recentResiduals.reduce((a, b) => a + (b - resMean) ** 2, 0) / recentResiduals.length);
  const residualZ = resStd > 0 ? (residual - resMean) / resStd : 0;

  // Model confidence: how much variance is explained by latent factors
  const totalVar = returns.reduce((a, b) => a + b * b, 0) / returns.length;
  const explainedVar = latentFactors.reduce((a, b) => a + b, 0);
  const modelConfidence = totalVar > 0 ? Math.min(1, explainedVar / totalVar) : 0;

  // Signal: mean reversion on residual
  const direction: "LONG" | "SHORT" | "FLAT" =
    residualZ < -ENTRY_Z ? "LONG" :
    residualZ > ENTRY_Z ? "SHORT" : "FLAT";
  const strength = Math.min(1, (Math.abs(residualZ) - ENTRY_Z) / 2 * modelConfidence);

  logger.debug({ symbol, residualZ, modelConfidence, direction }, "[voleonML] signal");
  return {
    symbol, direction, strength, latentFactors, residualZ,
    predictedReturn, modelConfidence, ts: Date.now(),
  };
}
