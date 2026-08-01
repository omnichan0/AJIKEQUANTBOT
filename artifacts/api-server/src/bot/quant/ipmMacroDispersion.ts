/**
 * IPM MACRO DISPERSION ENGINE (Sweden — 20-Country Quant Hunt #8)
 * Informed Portfolio Management (IPM) — systematic fundamental relative value macro.
 * Brummer/Lynx — multi-model systematic trend following, $6B+ AUM.
 * 
 * Core: Exploit dispersion in macroeconomic fundamentals across countries.
 * Instead of forecasting absolute values, rank countries RELATIVE to each other.
 * 
 * Signals: PPP deviation, real interest rate differential, CA balance/GDP,
 * terms of trade, macro surprise index.
 * 
 * Formula: signal_i = Σ(w_k * normalize(fundamental_k_i)) - cross_sectional_mean
 * Long top quartile, short bottom quartile (cross-sectional rank approach)
 */
import { logger } from "../../lib/logger";

export interface MacroDispersionSignal {
  currency: string;
  direction: "LONG" | "SHORT" | "FLAT";
  strength: number;
  compositeRank: number;
  factors: {
    pppDeviation: number;
    realRateDiff: number;
    caBalanceGdp: number;
    termsOfTrade: number;
    macroSurprise: number;
  };
  crossSectionalRank: number;
  ts: number;
}

const FACTOR_WEIGHTS = {
  pppDeviation: 0.25,
  realRateDiff: 0.25,
  caBalanceGdp: 0.20,
  termsOfTrade: 0.15,
  macroSurprise: 0.15,
};

export function computeMacroDispersion(
  currency: string,
  fundamentals: {
    pppDeviation: number;       // % deviation from PPP fair value
    realRateDiff: number;        // real interest rate vs world average
    caBalanceGdp: number;        // current account as % of GDP
    termsOfTrade: number;        // ToT change YoY
    macroSurprise: number;       // Citi-style surprise index
  },
  crossSectionalData: Array<{ currency: string; composite: number }>,
): MacroDispersionSignal {
  // Normalize each factor to 0..1 range (rough z-score normalization)
  const norm = (v: number, scale: number) => Math.max(-1, Math.min(1, v / scale));

  const factors = {
    pppDeviation: norm(fundamentals.pppDeviation, 20),     // ±20% scale
    realRateDiff: norm(fundamentals.realRateDiff, 5),      // ±5% scale
    caBalanceGdp: norm(fundamentals.caBalanceGdp, 10),     // ±10% of GDP
    termsOfTrade: norm(fundamentals.termsOfTrade, 15),     // ±15% YoY
    macroSurprise: norm(fundamentals.macroSurprise, 50),    // ±50 surprise index
  };

  // Weighted composite
  const compositeRank =
    FACTOR_WEIGHTS.pppDeviation * factors.pppDeviation +
    FACTOR_WEIGHTS.realRateDiff * factors.realRateDiff +
    FACTOR_WEIGHTS.caBalanceGdp * factors.caBalanceGdp +
    FACTOR_WEIGHTS.termsOfTrade * factors.termsOfTrade +
    FACTOR_WEIGHTS.macroSurprise * factors.macroSurprise;

  // Cross-sectional rank
  const sorted = [...crossSectionalData].sort((a, b) => b.composite - a.composite);
  const rank = sorted.findIndex(d => d.currency === currency);
  const crossSectionalRank = sorted.length > 0 ? (rank + 1) / sorted.length : 0.5;

  // Signal: long top quartile, short bottom quartile
  const direction: "LONG" | "SHORT" | "FLAT" =
    crossSectionalRank <= 0.25 ? "LONG" :
    crossSectionalRank >= 0.75 ? "SHORT" : "FLAT";
  const strength = Math.min(1, Math.abs(compositeRank) * 2);

  logger.debug({ currency, direction, compositeRank, crossSectionalRank }, "[ipmMacro] signal");
  return {
    currency, direction, strength, compositeRank, factors, crossSectionalRank, ts: Date.now(),
  };
}
