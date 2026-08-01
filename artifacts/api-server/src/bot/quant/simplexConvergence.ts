/**
 * SIMPLEX CONVERGENCE TRADING (Japan — 20-Country Quant Hunt #4)
 * Simplex Asset Management — convergence trading (similar to LTCM methodology).
 * 
 * Core: Build quantitative models of relationships between securities,
 * place trades when spread deviates from model fair value, profit on convergence.
 * 
 * Formula: spread_t = asset_A - β * asset_B
 * Fair value: μ(spread) = rolling mean
 * Signal: z-score = (spread_t - μ) / σ(spread)
 * Entry: |z| > 2.0, Exit: |z| < 0.5
 */
import { logger } from "../../lib/logger";

export interface ConvergenceSignal {
  pair: string;
  direction: "LONG" | "SHORT" | "FLAT";
  strength: number;
  spread: number;
  zScore: number;
  beta: number;
  halfLife: number;
  ts: number;
}

const ENTRY_Z = 2.0;
const EXIT_Z = 0.5;
const MIN_HALF_LIFE = 5;
const LOOKBACK = 60;

export function computeConvergence(
  symbolA: string,
  pricesA: number[],
  symbolB: string,
  pricesB: number[],
): ConvergenceSignal {
  const n = Math.min(pricesA.length, pricesB.length);
  if (n < LOOKBACK) {
    return {
      pair: `${symbolA}/${symbolB}`, direction: "FLAT", strength: 0,
      spread: 0, zScore: 0, beta: 1, halfLife: 0, ts: Date.now(),
    };
  }

  // Compute rolling beta via OLS regression: A = α + β * B
  const window = LOOKBACK;
  const aSlice = pricesA.slice(-window);
  const bSlice = pricesB.slice(-window);
  const meanB = bSlice.reduce((a, b) => a + b, 0) / window;
  const meanA = aSlice.reduce((a, b) => a + b, 0) / window;
  let cov = 0, varB = 0;
  for (let i = 0; i < window; i++) {
    cov += (aSlice[i] - meanA) * (bSlice[i] - meanB);
    varB += (bSlice[i] - meanB) ** 2;
  }
  const beta = varB > 0 ? cov / varB : 1.0;

  // Compute spread series
  const spreads: number[] = [];
  for (let i = 0; i < window; i++) {
    spreads.push(aSlice[i] - beta * bSlice[i]);
  }
  const spreadMean = spreads.reduce((a, b) => a + b, 0) / window;
  const spreadStd = Math.sqrt(spreads.reduce((a, b) => a + (b - spreadMean) ** 2, 0) / window);
  const currentSpread = spreads[spreads.length - 1];
  const zScore = spreadStd > 0 ? (currentSpread - spreadMean) / spreadStd : 0;

  // Ornstein-Uhlenbeck half-life estimation
  let halfLife = 0;
  if (spreads.length > 10) {
    const ds: number[] = [];
    const sPrev = spreads.slice(0, -1);
    const sCurr = spreads.slice(1);
    for (let i = 0; i < sPrev.length; i++) {
      ds.push(sCurr[i] - sPrev[i]);
    }
    const meanDS = ds.reduce((a, b) => a + b, 0) / ds.length;
    let cov2 = 0, varPrev = 0;
    for (let i = 0; i < sPrev.length; i++) {
      cov2 += (ds[i] - meanDS) * (sPrev[i] - spreadMean);
      varPrev += (sPrev[i] - spreadMean) ** 2;
    }
    const ouSpeed = varPrev > 0 ? -Math.log(1 + cov2 / varPrev) : -0.01;
    halfLife = ouSpeed < 0 ? -1 / ouSpeed : Infinity;
  }

  // Signal generation
  let direction: "LONG" | "SHORT" | "FLAT" = "FLAT";
  let strength = 0;
  if (Math.abs(zScore) >= ENTRY_Z && halfLife >= MIN_HALF_LIFE && isFinite(halfLife)) {
    direction = zScore > 0 ? "SHORT" : "LONG"; // spread too wide → short A long B (or vice versa)
    strength = Math.min(1, (Math.abs(zScore) - ENTRY_Z) / 2 + 0.5);
  } else if (Math.abs(zScore) < EXIT_Z) {
    direction = "FLAT"; // converged — exit
    strength = 0;
  }

  logger.debug({ pair: `${symbolA}/${symbolB}`, direction, zScore, halfLife }, "[simplexConvergence] signal");
  return {
    pair: `${symbolA}/${symbolB}`, direction, strength,
    spread: currentSpread, zScore, beta, halfLife, ts: Date.now(),
  };
}
