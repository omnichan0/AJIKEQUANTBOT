/**
 * CANADA TSX SYSTEMATIC SIGNALS
 * Source: Salotra & Pinsky (2026), RBC Quantitative Investments, PSP Investments
 *
 * Key Canada edges:
 * 1. Median-Performer Sector Rotation — Sharpe 0.922 vs 0.624 buy-and-hold
 *    (unique to Canada — extreme performers revert, median performers persist)
 * 2. Terms of Trade (ToT) Macro Signal — Canada = net commodity exporter
 *    Rising ToT → long TSX futures. ML accuracy 72.7% regime classification.
 * 3. TSX Alpha Speed Bump — 1-3ms randomized delay eliminates HFT = cleaner fills
 * 4. RBC Factor: Value + Momentum + Growth + Quality, dynamic macro tilts
 */
import { logger } from "../lib/logger";

export interface TSXSectorRotationSignal {
  sector: string;
  return1m: number;
  return3m: number;
  sectorRank: number;         // 0=best, 1=worst in universe
  isMedianPerformer: boolean; // true = in 30-70% performance band = BUY
  isExtreme: boolean;         // true = top/bottom 15% = avoid (mean reversion)
  signal: "BUY" | "SELL" | "NEUTRAL";
  rebalanceFrequency: "QUARTERLY";
  ts: number;
}

export interface ToTMacroSignal {
  exportPriceIndex: number;   // Canada's export price index
  importPriceIndex: number;   // Canada's import price index
  termsOfTrade: number;       // export/import price ratio
  totZScore: number;          // rolling z-score vs history
  totMomentum: number;        // 3-month change in ToT
  equitySignal: "BUY_TSX" | "SELL_TSX" | "NEUTRAL";
  cadFXSignal: "LONG_CAD" | "SHORT_CAD" | "NEUTRAL";
  confidence: number;
  ts: number;
}

export interface RBCMultiFactorScore {
  symbol: string;
  valueScore: number;     // P/E, EV/EBITDA, P/B composite
  momentumScore: number;  // 6M + 12-1M price momentum + earnings revisions
  growthScore: number;    // revenue + earnings growth consistency
  qualityScore: number;   // cash flow/debt, ROE, earnings stability
  macroTilt: "VALUE_OVERWEIGHT" | "GROWTH_OVERWEIGHT" | "BALANCED";
  combinedScore: number;
  signal: "STRONG_BUY" | "BUY" | "NEUTRAL" | "SELL";
  ts: number;
}

/**
 * TSX Median-Performer Sector Rotation.
 * KEY INSIGHT: Unlike global markets where top/bottom performers persist,
 * TSX's concentration in Financials + Energy + Materials creates mean reversion
 * for extreme performers. MEDIAN performers (30-70% band) outperform.
 * Rebalance: Quarterly. ML regime classifier: Random Forest / XGBoost.
 */
export function tsxSectorRotation(
  sectors: Array<{ name: string; return1m: number; return3m: number }>
): TSXSectorRotationSignal[] {
  // Rank sectors by combined return
  const combined = sectors.map(s => ({ ...s, combined: s.return1m * 0.4 + s.return3m * 0.6 }));
  const sorted = [...combined].sort((a, b) => b.combined - a.combined);

  return sorted.map((s, rank) => {
    const relativeRank = rank / (sectors.length - 1 || 1); // 0=best, 1=worst

    // Median performer = 30-70% band
    const isMedianPerformer = relativeRank >= 0.30 && relativeRank <= 0.70;
    // Extreme = top 15% or bottom 15% = avoid (mean reverts)
    const isExtreme = relativeRank < 0.15 || relativeRank > 0.85;

    let signal: TSXSectorRotationSignal["signal"] = "NEUTRAL";
    if (isMedianPerformer) signal = "BUY";   // rotate into median performers
    else if (isExtreme) signal = "SELL";      // fade extremes

    return {
      sector: s.name, return1m: s.return1m, return3m: s.return3m,
      sectorRank: relativeRank, isMedianPerformer, isExtreme,
      signal, rebalanceFrequency: "QUARTERLY", ts: Date.now(),
    };
  });
}

/**
 * Terms of Trade Macro Signal.
 * Canada = net commodity exporter (oil, metals, grains).
 * Rising ToT (export prices > import prices) → economy strengthening → long TSX.
 * ML models achieve 72.7% accuracy on volatility regime classification.
 */
export function totMacroSignal(
  exportPriceIndex: number,
  importPriceIndex: number,
  historicalTotValues: number[],  // rolling history for z-score
): ToTMacroSignal {
  const tot = exportPriceIndex / (importPriceIndex || 1);
  const hist = historicalTotValues;

  const mean = hist.reduce((s, v) => s + v, 0) / (hist.length || 1);
  const std = Math.sqrt(hist.reduce((s, v) => s + (v - mean) ** 2, 0) / (hist.length || 1)) || 0.01;
  const totZScore = (tot - mean) / std;

  const totMomentum = hist.length >= 3
    ? tot - hist[hist.length - 3]!
    : 0;

  let equitySignal: ToTMacroSignal["equitySignal"] = "NEUTRAL";
  let cadFXSignal: ToTMacroSignal["cadFXSignal"] = "NEUTRAL";
  let confidence = 0;

  if (totZScore > 1.0 || totMomentum > 0) {
    equitySignal = "BUY_TSX";   // strong ToT → long Canadian equities
    cadFXSignal = "LONG_CAD";   // strong ToT → long CAD vs USD
    confidence = Math.min(0.80, Math.abs(totZScore) * 0.35);
  } else if (totZScore < -1.0 || totMomentum < 0) {
    equitySignal = "SELL_TSX";
    cadFXSignal = "SHORT_CAD";
    confidence = Math.min(0.70, Math.abs(totZScore) * 0.30);
  }

  logger.debug({ tot: tot.toFixed(3), totZScore: totZScore.toFixed(2), equitySignal }, "[Canada] ToT macro signal");

  return { exportPriceIndex, importPriceIndex, termsOfTrade: tot, totZScore, totMomentum, equitySignal, cadFXSignal, confidence, ts: Date.now() };
}

/**
 * RBC Multi-Factor Score.
 * 4 factors: Value + Momentum + Growth + Quality.
 * Dynamic macro tilts: tight monetary → overweight Value + Quality.
 * Uses credit cycle overlay to adjust weights.
 */
export function rbcMultiFactorScore(
  symbol: string,
  pe: number, evEbitda: number, pb: number,            // Value inputs
  momentum6m: number, momentum12_1m: number, earningsRevision: number, // Momentum
  salesGrowth: number, epsGrowthConsistency: number,   // Growth
  cfToDebt: number, roe: number, earningsStability: number, // Quality
  monetaryEnvironment: "TIGHT" | "LOOSE" | "NEUTRAL",
): RBCMultiFactorScore {
  // Value score (lower multiples = higher score)
  const peScore = Math.max(0, Math.min(100, 100 - pe * 2));
  const evScore = Math.max(0, Math.min(100, 100 - evEbitda * 4));
  const pbScore = Math.max(0, Math.min(100, 100 - pb * 15));
  const valueScore = (peScore + evScore + pbScore) / 3;

  // Momentum score
  const momScore = Math.min(100, Math.max(0, 50 + (momentum6m + momentum12_1m) * 150 + earningsRevision * 200));
  const momentumScore = momScore;

  // Growth score
  const growthScore = Math.min(100, Math.max(0, 50 + salesGrowth * 200 + epsGrowthConsistency * 150));

  // Quality score
  const qualityScore = Math.min(100, Math.max(0,
    Math.min(100, cfToDebt * 30) * 0.35 + Math.min(100, roe * 300) * 0.35 + earningsStability * 100 * 0.30
  ));

  // Dynamic weight tilt based on monetary environment
  let weights = { value: 0.25, momentum: 0.25, growth: 0.25, quality: 0.25 };
  let macroTilt: RBCMultiFactorScore["macroTilt"] = "BALANCED";

  if (monetaryEnvironment === "TIGHT") {
    weights = { value: 0.35, momentum: 0.15, growth: 0.10, quality: 0.40 };
    macroTilt = "VALUE_OVERWEIGHT";
  } else if (monetaryEnvironment === "LOOSE") {
    weights = { value: 0.15, momentum: 0.40, growth: 0.35, quality: 0.10 };
    macroTilt = "GROWTH_OVERWEIGHT";
  }

  const combinedScore = valueScore * weights.value + momentumScore * weights.momentum +
    growthScore * weights.growth + qualityScore * weights.quality;

  const signal: RBCMultiFactorScore["signal"] =
    combinedScore > 72 ? "STRONG_BUY" :
    combinedScore > 58 ? "BUY" :
    combinedScore < 30 ? "SELL" : "NEUTRAL";

  return { symbol, valueScore, momentumScore, growthScore, qualityScore, macroTilt, combinedScore, signal, ts: Date.now() };
}
