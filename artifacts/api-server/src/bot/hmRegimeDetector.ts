/**
 * HIDDEN MARKOV MODEL REGIME DETECTOR
 * Methodology: Renaissance Technologies (Medallion Fund), Two Sigma, D.E. Shaw
 * Renaissance famously used HMMs from speech recognition applied to markets.
 * Detects 3 market regimes: LOW_VOL_BULL, HIGH_VOL_BEAR, SIDEWAYS_MEAN_REVERT
 * Each regime has different Kelly μ and Σ parameters → AJIKE adapts automatically.
 */
import { logger } from "../lib/logger";

export type MarketRegime = "LOW_VOL_BULL" | "HIGH_VOL_BEAR" | "SIDEWAYS_MEAN_REVERT";

export interface RegimeState {
  regime: MarketRegime;
  probability: number;        // confidence in current regime 0..1
  probabilities: Record<MarketRegime, number>;  // full posterior
  kellyMultiplier: number;    // position size multiplier for this regime
  entryProbability: number;   // min signal confidence required to trade
  suggestedStrategy: string;  // what AJIKE should be doing
  regimeDuration: number;     // how many ticks we've been in this regime
  ts: number;
}

interface RegimeParams {
  meanReturn: number;
  volatility: number;
  kellyMultiplier: number;
  entryProbability: number;
  suggestedStrategy: string;
}

// ── Regime-specific parameters (calibrated from crypto bull/bear cycles) ────
const REGIME_PARAMS: Record<MarketRegime, RegimeParams> = {
  LOW_VOL_BULL: {
    meanReturn: 0.002,       // +0.2%/day expected
    volatility: 0.015,       // 1.5% daily vol
    kellyMultiplier: 1.2,    // size up — high-confidence environment
    entryProbability: 0.55,  // lower bar for entries — trend is friend
    suggestedStrategy: "Momentum / trend following — ride the wave. Size up. Add on dips.",
  },
  HIGH_VOL_BEAR: {
    meanReturn: -0.003,      // -0.3%/day expected
    volatility: 0.045,       // 4.5% daily vol
    kellyMultiplier: 0.3,    // size WAY down — protect capital
    entryProbability: 0.80,  // high bar — only high-conviction shorts
    suggestedStrategy: "Shorts only + funding arb + cash preservation. Reduce size to 30%.",
  },
  SIDEWAYS_MEAN_REVERT: {
    meanReturn: 0.0,         // flat drift
    volatility: 0.025,       // moderate vol
    kellyMultiplier: 0.7,    // moderate size
    entryProbability: 0.65,  // moderate confidence needed
    suggestedStrategy: "Mean reversion / range trading. Sell overbought, buy oversold. No momentum chasing.",
  },
};

// ── HMM Transition Matrix (probability of regime changes) ──────────────────
// Rows = current regime, Cols = next regime
// [LOW_VOL_BULL, HIGH_VOL_BEAR, SIDEWAYS]
const TRANSITION_MATRIX: number[][] = [
  [0.90, 0.05, 0.05],  // Bull tends to stay Bull (90%)
  [0.10, 0.80, 0.10],  // Bear tends to stay Bear (80%)
  [0.20, 0.15, 0.65],  // Sideways less sticky (65%)
];

interface HMMState {
  posteriors: number[];     // P(regime | observations) for each regime
  prevFeatures: number[];
  regimeDuration: number;
  currentRegime: MarketRegime;
}

const regimes: MarketRegime[] = ["LOW_VOL_BULL", "HIGH_VOL_BEAR", "SIDEWAYS_MEAN_REVERT"];
const hmmStates = new Map<string, HMMState>();

/**
 * Gaussian emission probability — how likely are these features given this regime?
 * P(x | regime) = N(x; μ_regime, σ_regime)
 */
function gaussianEmission(feature: number, mean: number, std: number): number {
  const z = (feature - mean) / std;
  return Math.exp(-0.5 * z * z) / (std * Math.sqrt(2 * Math.PI));
}

/**
 * Extract features from recent market data for HMM emission.
 * Features: [realizedVol, trendStrength, volumeRatio, fundingRate]
 */
export function extractFeatures(
  prices: number[],              // recent close prices (last 20)
  volumes: number[],             // recent volumes
  fundingRate8h = 0.0001,        // current funding rate
): number[] {
  if (prices.length < 5) return [0.02, 0, 1, 0.0001];

  // Realized volatility (std of log returns)
  const logReturns = prices.slice(1).map((p, i) => Math.log(p / prices[i]!));
  const meanReturn = logReturns.reduce((s, v) => s + v, 0) / logReturns.length;
  const realizedVol = Math.sqrt(logReturns.reduce((s, v) => s + (v - meanReturn) ** 2, 0) / logReturns.length);

  // Trend strength: slope of prices (positive = uptrend)
  const n = prices.length;
  const xMean = (n - 1) / 2;
  const slope = prices.reduce((s, p, i) => s + (i - xMean) * (p - prices[Math.floor(xMean)]!), 0) /
    prices.reduce((s, _, i) => s + (i - xMean) ** 2, 0);
  const trendStrength = slope / (prices[0]! || 1);  // normalized slope

  // Volume ratio: recent vs historical
  const recentVol = volumes.slice(-5).reduce((s, v) => s + v, 0) / 5;
  const historicalVol = volumes.reduce((s, v) => s + v, 0) / volumes.length;
  const volumeRatio = recentVol / (historicalVol || 1);

  return [realizedVol, trendStrength, volumeRatio, fundingRate8h];
}

/**
 * Run HMM forward algorithm to update regime posteriors.
 * Uses Viterbi-like approach with emission probabilities per regime.
 */
export function detectRegime(
  symbol: string,
  prices: number[],
  volumes: number[],
  fundingRate8h = 0.0001,
): RegimeState {
  const features = extractFeatures(prices, volumes, fundingRate8h);
  const [realizedVol, trendStrength, , fr] = features;

  let state = hmmStates.get(symbol);
  if (!state) {
    state = {
      posteriors: [1/3, 1/3, 1/3],
      prevFeatures: features,
      regimeDuration: 0,
      currentRegime: "SIDEWAYS_MEAN_REVERT",
    };
    hmmStates.set(symbol, state);
  }

  // ── Emission probabilities for each regime ────────────────────────────────
  // Based on regime-specific expected features
  const emissionProbs = [
    // LOW_VOL_BULL: low vol, positive trend, normal/high vol, positive funding
    gaussianEmission(realizedVol!, 0.015, 0.008) *
    Math.max(0.01, gaussianEmission(trendStrength!, 0.001, 0.0005)) *
    Math.max(0.01, gaussianEmission(fr!, 0.0002, 0.0001)),

    // HIGH_VOL_BEAR: high vol, negative trend, high volume, low/negative funding
    gaussianEmission(realizedVol!, 0.045, 0.015) *
    Math.max(0.01, gaussianEmission(trendStrength!, -0.001, 0.0005)) *
    Math.max(0.01, gaussianEmission(fr!, -0.0001, 0.0002)),

    // SIDEWAYS: moderate vol, flat trend, moderate volume
    gaussianEmission(realizedVol!, 0.025, 0.010) *
    Math.max(0.01, gaussianEmission(trendStrength!, 0, 0.0003)) *
    Math.max(0.01, gaussianEmission(fr!, 0.0001, 0.0001)),
  ];

  // ── Forward algorithm: P(regime_t | obs_1..t) ─────────────────────────────
  const predicted = regimes.map((_, k) =>
    regimes.reduce((s, _, j) => s + state!.posteriors[j]! * TRANSITION_MATRIX[j]![k]!, 0)
  );
  const updated = predicted.map((p, k) => p * (emissionProbs[k] || 0.001));
  const totalProb = updated.reduce((s, v) => s + v, 0) || 1;
  const posteriors = updated.map(v => v / totalProb);

  // ── Determine dominant regime ─────────────────────────────────────────────
  const maxProb = Math.max(...posteriors);
  const regimeIdx = posteriors.indexOf(maxProb);
  const newRegime = regimes[regimeIdx]!;

  if (newRegime === state.currentRegime) {
    state.regimeDuration++;
  } else {
    logger.info({ symbol, from: state.currentRegime, to: newRegime, prob: maxProb.toFixed(3) },
      "[HMM] ⚡ Regime change detected"
    );
    state.regimeDuration = 0;
    state.currentRegime = newRegime;
  }

  state.posteriors = posteriors;
  state.prevFeatures = features;
  hmmStates.set(symbol, state);

  const params = REGIME_PARAMS[newRegime];
  return {
    regime: newRegime,
    probability: maxProb,
    probabilities: {
      LOW_VOL_BULL: posteriors[0]!,
      HIGH_VOL_BEAR: posteriors[1]!,
      SIDEWAYS_MEAN_REVERT: posteriors[2]!,
    },
    kellyMultiplier: params.kellyMultiplier,
    entryProbability: params.entryProbability,
    suggestedStrategy: params.suggestedStrategy,
    regimeDuration: state.regimeDuration,
    ts: Date.now(),
  };
}

export function formatRegimeReport(r: RegimeState): string {
  const emoji = r.regime === "LOW_VOL_BULL" ? "🟢" : r.regime === "HIGH_VOL_BEAR" ? "🔴" : "🟡";
  return [
    `${emoji} MARKET REGIME: ${r.regime.replace(/_/g, " ")}`,
    `Confidence: ${(r.probability * 100).toFixed(1)}%`,
    `Kelly Multiplier: ${r.kellyMultiplier}x`,
    `Entry Bar: ${(r.entryProbability * 100).toFixed(0)}% signal confidence`,
    `Duration: ${r.regimeDuration} ticks`,
    `Strategy: ${r.suggestedStrategy}`,
    `\nPosteriors: Bull ${(r.probabilities.LOW_VOL_BULL*100).toFixed(0)}% | Bear ${(r.probabilities.HIGH_VOL_BEAR*100).toFixed(0)}% | Sideways ${(r.probabilities.SIDEWAYS_MEAN_REVERT*100).toFixed(0)}%`,
  ].join("\n");
}
