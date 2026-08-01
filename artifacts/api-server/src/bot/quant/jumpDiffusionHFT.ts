/**
 * JUMP-DIFFUSION HFT DETECTION (Russia — 20-Country Quant Hunt #10)
 * Yandex School of Data Analysis / Sberbank CIB — HFT research.
 * 
 * Core: Merton-style jump-diffusion model to detect regime shifts in
 * high-frequency data. When a "jump" is detected (discontinuity in price),
 * the system switches from mean-reversion to momentum mode.
 * 
 * Model: dS = μSdt + σSdW + S(Y_N - 1)dN(t)
 * Where N(t) is a Poisson process with intensity λ
 * Jump detection: |r_t| > μ_r + k*σ_r (bipower variation test)
 * 
 * Bipower variation: BV = (π/2) * Σ|r_i| * |r_{i-1}|
 * Jump component = RV - BV (realized variance minus bipower variation)
 */
import { logger } from "../../lib/logger";

export interface JumpDiffusionSignal {
  symbol: string;
  direction: "LONG" | "SHORT" | "FLAT";
  strength: number;
  jumpDetected: boolean;
  jumpMagnitude: number;
  regime: "DIFFUSION" | "JUMP" | "POST_JUMP";
  poissonIntensity: number;
  bipowerVariation: number;
  ts: number;
}

const JUMP_THRESHOLD = 4.0; // σ above mean
const LOOKBACK_TICKS = 50;

export function computeJumpDiffusion(
  symbol: string,
  tickPrices: number[],
): JumpDiffusionSignal {
  if (tickPrices.length < LOOKBACK_TICKS) {
    return {
      symbol, direction: "FLAT", strength: 0, jumpDetected: false,
      jumpMagnitude: 0, regime: "DIFFUSION", poissonIntensity: 0,
      bipowerVariation: 0, ts: Date.now(),
    };
  }

  // Compute tick returns
  const returns: number[] = [];
  for (let i = 1; i < tickPrices.length; i++) {
    if (tickPrices[i - 1] > 0) {
      returns.push(Math.log(tickPrices[i] / tickPrices[i - 1]));
    }
  }
  if (returns.length < 10) {
    return {
      symbol, direction: "FLAT", strength: 0, jumpDetected: false,
      jumpMagnitude: 0, regime: "DIFFUSION", poissonIntensity: 0,
      bipowerVariation: 0, ts: Date.now(),
    };
  }

  // Realized variance (RV)
  const rv = returns.reduce((a, b) => a + b * b, 0) / returns.length;

  // Bipower variation (BV) — robust to jumps
  const bv = (Math.PI / 2) * returns.slice(1).reduce((sum, r, i) => sum + Math.abs(r) * Math.abs(returns[i]), 0) / (returns.length - 1);

  // Jump component = RV - BV (non-negative by construction in theory)
  const jumpComponent = Math.max(0, rv - bv);
  const jumpDetected = jumpComponent > bv * 0.5; // jump if > 50% of BV

  // Last return z-score
  const lastReturn = returns[returns.length - 1];
  const meanReturn = returns.reduce((a, b) => a + b, 0) / returns.length;
  const stdReturn = Math.sqrt(returns.reduce((a, b) => a + (b - meanReturn) ** 2, 0) / returns.length);
  const zScore = stdReturn > 0 ? (lastReturn - meanReturn) / stdReturn : 0;

  // Jump magnitude
  const jumpMagnitude = Math.abs(zScore) > JUMP_THRESHOLD ? Math.abs(zScore) / JUMP_THRESHOLD : 0;

  // Poisson intensity estimate (jumps per unit time)
  const jumpCount = returns.filter(r => Math.abs(r - meanReturn) > stdReturn * JUMP_THRESHOLD).length;
  const poissonIntensity = jumpCount / returns.length;

  // Regime detection
  let regime: "DIFFUSION" | "JUMP" | "POST_JUMP" = "DIFFUSION";
  if (jumpDetected && Math.abs(zScore) > JUMP_THRESHOLD) regime = "JUMP";
  else if (jumpDetected && Math.abs(zScore) < JUMP_THRESHOLD * 0.5) regime = "POST_JUMP";

  // Signal: in JUMP regime → follow momentum, in DIFFUSION → fade, POST_JUMP → wait
  let direction: "LONG" | "SHORT" | "FLAT" = "FLAT";
  let strength = 0;
  if (regime === "JUMP") {
    direction = zScore > 0 ? "LONG" : "SHORT";
    strength = Math.min(1, jumpMagnitude * 0.5);
  } else if (regime === "DIFFUSION") {
    // Mean reversion in normal regime
    if (Math.abs(zScore) > 2) {
      direction = zScore > 0 ? "SHORT" : "LONG";
      strength = Math.min(0.5, Math.abs(zScore) * 0.1);
    }
  }

  logger.debug({ symbol, direction, regime, jumpDetected, jumpMagnitude }, "[jumpDiffusion] signal");
  return {
    symbol, direction, strength, jumpDetected, jumpMagnitude, regime,
    poissonIntensity, bipowerVariation: bv, ts: Date.now(),
  };
}
