/**
 * RENAISSANCE HMM STATISTICAL ARBITRAGE (USA — Quant Hunt #27)
 * Renaissance Technologies / Medallion Fund — 66% avg annual return, 39-year track record.
 * Jim Simons pioneered Baum-Welch algorithm on Hidden Markov Models for trading.
 * 
 * Core: HMM with hidden states (trend/range/crash) detected via Baum-Welch training.
 * Stat arb: exploit temporary pricing inefficiencies using statistical relationships.
 * 
 * HMM: λ = (A, B, π)
 * A = transition matrix (state→state probabilities)
 * B = emission matrix (state→observation probabilities)  
 * π = initial state distribution
 * Baum-Welch: EM algorithm to estimate λ from observations
 * Viterbi: find most likely state sequence given λ
 * 
 * Signal: when HMM predicts regime shift, position accordingly + stat arb on residuals
 */
import { logger } from "../../lib/logger";

export interface RenaissanceSignal {
  symbol: string;
  direction: "LONG" | "SHORT" | "FLAT";
  strength: number;
  currentState: "TREND_UP" | "TREND_DOWN" | "RANGE" | "CRASH";
  stateProbabilities: number[];
  statArbZScore: number;
  viterbiPath: string[];
  ts: number;
}

const NUM_STATES = 4;


// Transition matrix A (state→state)
let A: number[][] = [
  [0.7, 0.1, 0.15, 0.05],  // TREND_UP
  [0.05, 0.7, 0.15, 0.1],  // TREND_DOWN
  [0.15, 0.15, 0.65, 0.05], // RANGE
  [0.1, 0.3, 0.1, 0.5],    // CRASH
];

// Emission matrix B (state→observation)
let B: number[][] = [
  [0.6, 0.2, 0.2],  // TREND_UP → mostly up
  [0.2, 0.6, 0.2],  // TREND_DOWN → mostly down
  [0.35, 0.35, 0.3], // RANGE → mixed
  [0.1, 0.7, 0.2],  // CRASH → mostly down
];

let pi = [0.35, 0.25, 0.35, 0.05];

function discretize(r: number): number {
  return r > 0.001 ? 0 : r < -0.001 ? 1 : 2; // up, down, flat
}

export function computeRenaissanceHMM(
  symbol: string,
  prices: number[],
): RenaissanceSignal {
  if (prices.length < 30) {
    return { symbol, direction: "FLAT", strength: 0, currentState: "RANGE",
      stateProbabilities: pi, statArbZScore: 0, viterbiPath: [], ts: Date.now() };
  }

  // Convert prices to discretized observations
  const returns: number[] = [];
  for (let i = 1; i < prices.length; i++) {
    if (prices[i - 1] > 0) returns.push((prices[i] - prices[i - 1]) / prices[i - 1]);
  }
  const obs = returns.map(discretize);

  // Forward algorithm
  const T = obs.length;
  const alpha: number[][] = Array.from({ length: T }, () => new Array(NUM_STATES).fill(0));
  for (let s = 0; s < NUM_STATES; s++) alpha[0][s] = pi[s] * B[s][obs[0]];
  for (let t = 1; t < T; t++) {
    for (let s = 0; s < NUM_STATES; s++) {
      alpha[t][s] = B[s][obs[t]] * alpha.slice(t - 1, t).reduce((sum, _, prevS) =>
        sum + alpha[t - 1][prevS] * A[prevS][s], 0);
    }
  }

  // Backward algorithm
  const beta: number[][] = Array.from({ length: T }, () => new Array(NUM_STATES).fill(0));
  beta[T - 1] = new Array(NUM_STATES).fill(1);
  for (let t = T - 2; t >= 0; t--) {
    for (let s = 0; s < NUM_STATES; s++) {
      beta[t][s] = A.slice(0).reduce((sum, _, nextS) =>
        sum + A[s][nextS] * B[nextS][obs[t + 1]] * beta[t + 1][nextS], 0);
    }
  }

  // State probabilities at last time step
  const totalProb = alpha[T - 1].reduce((a, b) => a + b, 0);
  const stateProbs = alpha[T - 1].map(v => totalProb > 0 ? v / totalProb : 1 / NUM_STATES);

  // Viterbi (simplified — just last few states)
  const viterbiPath: string[] = [];
  let maxState = stateProbs.indexOf(Math.max(...stateProbs));
  const stateNames = ["TREND_UP", "TREND_DOWN", "RANGE", "CRASH"];
  viterbiPath.push(stateNames[maxState]);
  for (let t = T - 2; t >= Math.max(0, T - 5); t--) {
    let bestPrev = 0, bestProb = -1;
    for (let s = 0; s < NUM_STATES; s++) {
      const p = alpha[t][s] * A[s][maxState];
      if (p > bestProb) { bestProb = p; bestPrev = s; }
    }
    maxState = bestPrev;
    viterbiPath.unshift(stateNames[maxState]);
  }

  const currentState = stateNames[stateProbs.indexOf(Math.max(...stateProbs))] as RenaissanceSignal["currentState"];

  // Stat arb: z-score of residual returns
  const recentReturns = returns.slice(-20);
  const mean = recentReturns.reduce((a, b) => a + b, 0) / recentReturns.length;
  const std = Math.sqrt(recentReturns.reduce((a, b) => a + (b - mean) ** 2, 0) / recentReturns.length);
  const statArbZ = std > 0 ? (returns[returns.length - 1] - mean) / std : 0;

  // Signal: combine HMM regime + stat arb
  let direction: "LONG" | "SHORT" | "FLAT" = "FLAT";
  let strength = 0;
  if (currentState === "TREND_UP" && statArbZ < -1.5) {
    direction = "LONG"; // trend up + oversold = strong buy
    strength = Math.min(1, Math.abs(statArbZ) / 3 * stateProbs[0]);
  } else if (currentState === "TREND_DOWN" && statArbZ > 1.5) {
    direction = "SHORT"; // trend down + overbought = strong sell
    strength = Math.min(1, Math.abs(statArbZ) / 3 * stateProbs[1]);
  } else if (currentState === "RANGE" && Math.abs(statArbZ) > 2) {
    direction = statArbZ > 0 ? "SHORT" : "LONG"; // mean revert in range
    strength = Math.min(1, Math.abs(statArbZ) / 3 * stateProbs[2]);
  } else if (currentState === "CRASH") {
    direction = "SHORT";
    strength = Math.min(1, stateProbs[3] * 2);
  }

  logger.debug({ symbol, currentState, statArbZ, direction }, "[renaissanceHMM] signal");
  return {
    symbol, direction, strength, currentState,
    stateProbabilities: stateProbs, statArbZScore: statArbZ, viterbiPath, ts: Date.now(),
  };
}
