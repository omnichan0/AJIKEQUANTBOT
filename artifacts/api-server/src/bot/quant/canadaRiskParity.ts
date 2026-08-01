/**
 * CANADA RISK PARITY PORTFOLIO (Canada — 20-Country Quant Hunt #14)
 * Graham Capital / Canadian systematic shops.
 * 
 * Core: Sophisticated portfolio construction with risk budgeting.
 * - Equal risk contribution across assets
 * - Smart diversification (not just equal weight)
 * - Dynamic risk management with drawdown controls
 * 
 * Formula: ERC weight: w_i * (Σw)_i / σ_p² = 1/N for all i
 * Iterative solution: w_i ← w_i * [σ_target / σ_i]^α
 * Drawdown control: reduce all weights proportionally when DD > threshold
 */
import { logger } from "../../lib/logger";

export interface CanadaRiskParitySignal {
  portfolioDirection: "LONG" | "SHORT" | "FLAT";
  strength: number;
  assetWeights: Record<string, number>;
  riskContributions: Record<string, number>;
  portfolioVol: number;
  maxDrawdown: number;
  drawdownAdjustment: number;
  ts: number;
}

const MAX_DRAWDOWN_THRESHOLD = 0.10;
const REBALANCE_ALPHA = 0.5;

export function computeCanadaRiskParity(
  assets: Array<{ symbol: string; prices: number[] }>,
  currentDrawdown = 0,
): CanadaRiskParitySignal {
  const n = assets.length;
  if (n === 0) {
    return {
      portfolioDirection: "FLAT", strength: 0, assetWeights: {},
      riskContributions: {}, portfolioVol: 0, maxDrawdown: 0,
      drawdownAdjustment: 1, ts: Date.now(),
    };
  }

  // Compute individual asset volatilities
  const vols = assets.map(a => {
    const returns: number[] = [];
    for (let i = 1; i < a.prices.length; i++) {
      if (a.prices[i - 1] > 0) returns.push((a.prices[i] - a.prices[i - 1]) / a.prices[i - 1]);
    }
    const mean = returns.reduce((s, r) => s + r, 0) / Math.max(1, returns.length);
    return Math.sqrt(returns.reduce((s, r) => s + (r - mean) ** 2, 0) / Math.max(1, returns.length)) * Math.sqrt(252);
  });

  // Equal Risk Contribution (ERC) — iterative
  let weights = new Array(n).fill(1 / n);
  for (let iter = 0; iter < 50; iter++) {
    // Risk contribution of each asset ≈ w_i * σ_i (simplified, ignoring correlations)
    const riskContribs = weights.map((w, i) => w * Math.max(1e-10, vols[i]));
    const totalRisk = riskContribs.reduce((a, b) => a + b, 0);
    if (totalRisk === 0) break;
    const targetContrib = totalRisk / n;
    weights = weights.map((w, i) => {
      const adjFactor = Math.pow(targetContrib / Math.max(1e-10, riskContribs[i]), REBALANCE_ALPHA);
      return w * adjFactor;
    });
    // Normalize
    const sum = weights.reduce((a, b) => a + b, 0);
    weights = weights.map(w => w / sum);
  }

  // Portfolio volatility (simplified — assumes zero correlation for diversification benefit)
  const portfolioVol = Math.sqrt(weights.reduce((s, w, i) => s + (w * vols[i]) ** 2, 0));

  // Risk contributions
  const riskContributions: Record<string, number> = {};
  const assetWeights: Record<string, number> = {};
  for (let i = 0; i < n; i++) {
    assetWeights[assets[i].symbol] = weights[i];
    riskContributions[assets[i].symbol] = weights[i] * vols[i] / Math.max(1e-10, portfolioVol);
  }

  // Drawdown control: scale down weights when DD exceeds threshold
  const drawdownAdjustment = currentDrawdown > MAX_DRAWDOWN_THRESHOLD
    ? Math.max(0, 1 - (currentDrawdown - MAX_DRAWDOWN_THRESHOLD) * 5)
    : 1;

  // Scale weights by drawdown adjustment
  for (const k of Object.keys(assetWeights)) {
    assetWeights[k] *= drawdownAdjustment;
  }

  const portfolioDirection: "LONG" | "SHORT" | "FLAT" =
    drawdownAdjustment > 0.3 ? "LONG" : "FLAT";
  const strength = Math.min(1, drawdownAdjustment * (1 - currentDrawdown));

  logger.debug({ portfolioVol, drawdownAdjustment, maxDrawdown: currentDrawdown }, "[canadaRiskParity] signal");
  return {
    portfolioDirection: portfolioDirection, strength, assetWeights,
    riskContributions, portfolioVol, maxDrawdown: currentDrawdown,
    drawdownAdjustment, ts: Date.now(),
  };
}
