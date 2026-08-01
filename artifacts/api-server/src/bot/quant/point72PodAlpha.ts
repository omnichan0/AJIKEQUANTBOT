/**
 * POINT72 POD ALPHA AGGREGATION (USA — Quant Hunt #25)
 * Point72 / Cubist Systematic — $41.5B AUM, 190+ teams, 3000+ employees.
 * 
 * Core: Multi-pod alpha aggregation with IC-weighted position sizing.
 * - Each "pod" generates independent alpha signals
 * - Signals aggregated with Information Coefficient (IC) weighting
 * - Diversification across pods reduces single-strategy risk
 * - Risk limits per pod: max drawdown, concentration, leverage
 * 
 * Formula: combined_alpha = Σ(IC_i × alpha_i) / Σ(|IC_i|)
 * Position: w_i = combined_alpha_i / risk_budget
 * 
 * IC = correlation(predicted, actual) — higher IC = higher weight
 */
import { logger } from "../../lib/logger";

export interface PodSignal {
  podName: string;
  alpha: number;       // predicted return
  ic: number;          // information coefficient (-1 to 1)
  riskBudget: number;  // fraction of total risk allocated
}

export interface Point72Signal {
  symbol: string;
  direction: "LONG" | "SHORT" | "FLAT";
  strength: number;
  combinedAlpha: number;
  podContributions: Array<{ pod: string; alpha: number; ic: number; weight: number }>;
  totalIC: number;
  diversificationRatio: number;
  ts: number;
}

export function computePoint72Alpha(
  symbol: string,
  podSignals: PodSignal[],
): Point72Signal {
  if (podSignals.length === 0) {
    return { symbol, direction: "FLAT", strength: 0, combinedAlpha: 0,
      podContributions: [], totalIC: 0, diversificationRatio: 0, ts: Date.now() };
  }

  // IC-weighted alpha combination
  let totalIC = 0;
  let weightedAlpha = 0;
  for (const pod of podSignals) {
    totalIC += Math.abs(pod.ic);
    weightedAlpha += pod.ic * pod.alpha;
  }
  const combinedAlpha = totalIC > 0 ? weightedAlpha / totalIC : 0;

  // Pod contributions
  const podContributions = podSignals.map(pod => ({
    pod: pod.podName,
    alpha: pod.alpha,
    ic: pod.ic,
    weight: totalIC > 0 ? Math.abs(pod.ic) / totalIC : 0,
  }));

  // Diversification ratio: effective number of independent pods
  const weights = podContributions.map(p => p.weight);
  const herfindahl = weights.reduce((a, b) => a + b * b, 0);
  const diversificationRatio = herfindahl > 0 ? 1 / (herfindahl * podSignals.length) : 0;

  // Signal
  const direction: "LONG" | "SHORT" | "FLAT" =
    combinedAlpha > 0.002 ? "LONG" :
    combinedAlpha < -0.002 ? "SHORT" : "FLAT";
  const strength = Math.min(1, Math.abs(combinedAlpha) * 100 * diversificationRatio);

  logger.debug({ symbol, combinedAlpha, totalIC, diversificationRatio, direction }, "[point72] signal");
  return {
    symbol, direction, strength, combinedAlpha,
    podContributions, totalIC, diversificationRatio, ts: Date.now(),
  };
}
