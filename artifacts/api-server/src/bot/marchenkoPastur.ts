/**
 * MARCHENKO-PASTUR COVARIANCE DENOISER
 * Methodology: Used by Two Sigma, D.E. Shaw, Renaissance Technologies
 * 
 * Filters fake (noise) correlations from real ones using Random Matrix Theory.
 * Prevents AJIKE from treating statistical noise as real signal in position sizing.
 * 
 * lambda_± = σ² × (1 ± √γ)²  where γ = N/T (assets/observations)
 * Eigenvalues within [lambda_-, lambda_+] are noise → replaced with mean noise value.
 */
import { logger } from "../lib/logger";

export interface DenoiseResult {
  nAssets: number;
  nObservations: number;
  gamma: number;
  lambdaPlus: number;   // upper noise boundary
  lambdaMinus: number;  // lower noise boundary
  noiseEigenvalueCount: number;
  signalEigenvalueCount: number;
  denoisedCovariance: number[][];
  portfolioConcentrationRisk: number;  // 0..1 — higher = more concentrated
}

/**
 * Compute eigenvalues and eigenvectors of a symmetric matrix.
 * Simple implementation using power iteration and deflation.
 * For production: replace with LAPACK or a proper linear algebra lib.
 */
function eigh(matrix: number[][]): { values: number[]; vectors: number[][] } {
  const n = matrix.length;
  // Jacobi eigenvalue algorithm for symmetric matrices
  const A = matrix.map(row => [...row]);
  const V = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)));

  const MAX_ITER = 500;
  for (let iter = 0; iter < MAX_ITER; iter++) {
    // Find largest off-diagonal element
    let maxVal = 0, p = 0, q = 1;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        if (Math.abs(A[i]![j]!) > maxVal) {
          maxVal = Math.abs(A[i]![j]!);
          p = i; q = j;
        }
      }
    }
    if (maxVal < 1e-10) break;

    const theta = (A[q]![q]! - A[p]![p]!) / (2 * A[p]![q]!);
    const t = Math.sign(theta) / (Math.abs(theta) + Math.sqrt(1 + theta ** 2));
    const c = 1 / Math.sqrt(1 + t ** 2);
    const s = t * c;

    // Apply Jacobi rotation
    for (let i = 0; i < n; i++) {
      const Aip = A[i]![p]!, Aiq = A[i]![q]!;
      A[i]![p] = c * Aip - s * Aiq;
      A[i]![q] = s * Aip + c * Aiq;
    }
    for (let i = 0; i < n; i++) {
      A[p]![i] = A[i]![p]!;
      A[q]![i] = A[i]![q]!;
    }
    for (let i = 0; i < n; i++) {
      const Vip = V[i]![p]!, Viq = V[i]![q]!;
      V[i]![p] = (c * Vip - s * Viq) as any;
      V[i]![q] = (s * Vip + c * Viq) as any;
    }
    A[p]![p] = c ** 2 * A[p]![p]! + s ** 2 * A[q]![q]! - 2 * s * c * A[p]![q]!;
    A[q]![q] = s ** 2 * A[p]![p]! + c ** 2 * A[q]![q]!;
    A[p]![q] = 0; A[q]![p] = 0;
  }

  const values = A.map((row, i) => row[i]!);
  return { values, vectors: V };
}

function matMul(A: number[][], B: number[][]): number[][] {
  const n = A.length, m = B[0]!.length;
  return Array.from({ length: n }, (_, i) =>
    Array.from({ length: m }, (_, j) =>
      A[i]!.reduce((sum, _, l) => sum + A[i]![l]! * B[l]![j]!, 0)
    )
  );
}

/**
 * Denoise an empirical covariance matrix using the Marchenko-Pastur theorem.
 * 
 * @param returns Matrix of shape [T][N] — T observations of N assets
 */
export function denoiseCovarianceMatrix(returns: number[][]): DenoiseResult {
  const T = returns.length;    // observations
  const N = returns[0]!.length; // assets
  const gamma = N / T;

  // Step 1: Compute standard deviations and correlation matrix
  const means = Array.from({ length: N }, (_, j) => returns.reduce((s, r) => s + r[j]!, 0) / T);
  const stds  = Array.from({ length: N }, (_, j) =>
    Math.sqrt(returns.reduce((s, r) => s + (r[j]! - means[j]!) ** 2, 0) / T) || 1
  );

  const empCov: number[][] = Array.from({ length: N }, (_, i) =>
    Array.from({ length: N }, (_, j) =>
      returns.reduce((s, r) => s + (r[i]! - means[i]!) * (r[j]! - means[j]!), 0) / T
    )
  );
  const empCorr: number[][] = empCov.map((row, i) =>
    row.map((v, j) => v / (stds[i]! * stds[j]!))
  );

  // Step 2: Eigendecomposition of correlation matrix
  const { values: eigenvalues, vectors: eigenvectors } = eigh(empCorr);
  // Sort descending
  const sortIdx = eigenvalues.map((v, i) => ({ v, i })).sort((a, b) => b.v - a.v);
  const sortedEvals = sortIdx.map(x => Math.max(x.v, 1e-10));
  const sortedEvecs = sortIdx.map(x => eigenvectors.map(row => row[x.i]!));
  const sortedEvecsT = sortedEvecs[0]!.map((_, j) => sortedEvecs.map(row => row[j]!));

  // Step 3: Marchenko-Pastur noise boundary
  // Fit sigma² so that trace is preserved
  const sigma2 = 1.0; // correlation matrix — variance = 1
  const lambdaPlus  = sigma2 * (1 + Math.sqrt(gamma)) ** 2;
  const lambdaMinus = sigma2 * (1 - Math.sqrt(gamma)) ** 2;

  // Step 4: Separate signal from noise eigenvalues
  const isNoise = sortedEvals.map(v => v <= lambdaPlus);
  const noiseEvals = sortedEvals.filter((_, i) => isNoise[i]);
  const avgNoise = noiseEvals.length > 0 ? noiseEvals.reduce((a, b) => a + b, 0) / noiseEvals.length : 1e-6;

  // Step 5: Replace noise eigenvalues with their average (preserves trace)
  const denoisedEvals = sortedEvals.map((v, i) => (isNoise[i] ? avgNoise : v));

  // Step 6: Reconstruct denoised correlation matrix
  const Lambda = Array.from({ length: N }, (_, i) =>
    Array.from({ length: N }, (_, j) => (i === j ? denoisedEvals[i]! : 0))
  );
  const VT = sortedEvecsT;
  const V = sortedEvecs;
  let denoisedCorr = matMul(matMul(VT, Lambda), V.map(row => row)); // V × Λ × V^T

  // Normalize diagonal to 1
  const diagRoot = denoisedCorr.map((row, i) => Math.sqrt(Math.max(row[i]!, 1e-10)));
  denoisedCorr = denoisedCorr.map((row, i) => row.map((v, j) => v / (diagRoot[i]! * diagRoot[j]!)));

  // Step 7: Reconstruct covariance from denoised correlation
  const denoisedCovariance = denoisedCorr.map((row, i) =>
    row.map((v, j) => v * stds[i]! * stds[j]!)
  );

  // Portfolio concentration risk (Herfindahl index on signal eigenvalues)
  const signalEvals = sortedEvals.filter((_, i) => !isNoise[i]);
  const totalSignalVariance = signalEvals.reduce((s, v) => s + v, 0) || 1;
  const concentrationRisk = signalEvals.reduce((s, v) => s + (v / totalSignalVariance) ** 2, 0);

  logger.info({
    N, T, gamma: gamma.toFixed(3),
    lambdaPlus: lambdaPlus.toFixed(3),
    signalEigenvalues: signalEvals.length,
    noiseEigenvalues: noiseEvals.length,
    concentrationRisk: concentrationRisk.toFixed(3),
  }, "[MP] Covariance denoised via Marchenko-Pastur");

  return {
    nAssets: N, nObservations: T, gamma,
    lambdaPlus, lambdaMinus,
    noiseEigenvalueCount: noiseEvals.length,
    signalEigenvalueCount: signalEvals.length,
    denoisedCovariance,
    portfolioConcentrationRisk: concentrationRisk,
  };
}

/**
 * Compute optimal fractional Kelly allocations using denoised covariance.
 * f* = Σ⁻¹ × (μ - r×1)  — multi-asset continuous-time Kelly
 * Uses Half-Kelly (λ=0.5) for safety — captures 75-90% of max growth
 */
export function kellyAllocations(
  expectedExcessReturns: number[],  // per-asset expected returns above risk-free
  denoisedCovariance: number[][],
  fractionalFactor = 0.5,           // 0.5 = Half-Kelly, 0.25 = Quarter-Kelly
): number[] {
  const N = expectedExcessReturns.length;

  // Matrix inversion — simplified for N<=10, use proper lib for larger portfolios
  // For now: use regularized pseudo-inverse via eigendecomposition
  const { values, vectors } = eigh(denoisedCovariance);
  const EPSILON = 1e-8; // regularization

  // Σ⁻¹ × μ via eigendecomposition: Σ = V × Λ × V^T → Σ⁻¹ = V × Λ⁻¹ × V^T
  const rawWeights = Array(N).fill(0).map(() => 0);
  for (let k = 0; k < N; k++) {
    if (Math.abs(values[k]!) < EPSILON) continue;
    const vk = vectors.map(row => row[k]!);
    const dot = vk.reduce((s, vi, i) => s + vi * expectedExcessReturns[i]!, 0);
    const scale = dot / values[k]!;
    for (let i = 0; i < N; i++) {
      rawWeights[i] += scale * vk[i]!;
    }
  }

  return rawWeights.map(w => w * fractionalFactor);
}
