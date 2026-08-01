/**
 * AFRICAN MARKET ALPHA ENGINE
 * Source: Research on NGX (Nigeria), GSE (Ghana), NSE (Kenya), JSE (South Africa)
 * 
 * AJIKE's home market edge — anomalies that global quants miss because they use
 * incorrect free-float data from Bloomberg/Reuters.
 * 
 * Key edges:
 * - Nigeria: Verified Free-Float factor (+15.3% alpha over ASI since 2013)
 * - Nigeria: 5-factor AI score (Quality/Value/Momentum/Growth/Volatility)
 * - Kenya NSE: Medium-term momentum (3-12 months), Friday Effect
 * - Ghana GSE: Weak-form inefficiency, Day-of-week volatility, Low-Beta anomaly
 * - JSE: Value + Size + Momentum factor quantile portfolios
 */
import { logger } from "../lib/logger";

export type AfricanMarket = "NGX" | "NSE_KENYA" | "GSE" | "JSE";

export interface NGXFreeFloatSignal {
  symbol: string;
  reportedMarketCap: number;      // what Bloomberg says
  verifiedFreeFloat: number;      // actual tradeable float
  freeFloatRatio: number;         // verified/reported — low = structural mispricing
  isMispriced: boolean;           // float < 0.3 = likely mispriced by global vendors
  alphaEstimate: number;          // estimated annual alpha vs ASI
  signal: "BUY" | "SELL" | "NEUTRAL";
  ts: number;
}

export interface AfricanCalendarSignal {
  market: AfricanMarket;
  dayOfWeek: number;              // 0=Mon, 4=Fri
  isFridayEffect: boolean;        // NSE Kenya: Friday returns statistically higher
  isDayOfWeekVolatilityDay: boolean; // GSE: mid-week volatility clustering
  expectedReturnBias: number;     // positive = bias toward upward returns
  expectedVolatilityBias: number; // positive = higher volatility expected
  signal: "BUY" | "SELL" | "NEUTRAL" | "HIGH_VOL_BREAKOUT";
  ts: number;
}

export interface JSEMultiFactorScore {
  symbol: string;
  valueScore: number;        // low P/E, high ROIC, high FCF yield
  sizeScore: number;         // market cap percentile (inverted: small = higher score)
  momentumScore: number;     // 12-1 month return
  qualityScore: number;      // ROIC + revenue growth + debt/equity
  combinedScore: number;     // equal-weight composite
  signal: "STRONG_BUY" | "BUY" | "NEUTRAL" | "SELL";
  ts: number;
}

export interface NGXAlphaScore {
  symbol: string;
  qualityScore: number;      // 0-100
  valueScore: number;        // 0-100
  momentumScore: number;     // 0-100
  growthScore: number;       // 0-100
  volatilityScore: number;   // 0-100 (inverted: low vol = high score)
  compositeScore: number;    // 5-factor equal weight
  regime: "BULLISH" | "BEARISH" | "RANGE";
  signal: "BUY" | "SELL" | "NEUTRAL";
  ts: number;
}

/**
 * Nigeria NGX Free-Float Verification Signal.
 * Core insight: ~₦84 trillion of NGX's ₦129 trillion market cap is non-tradeable.
 * Global vendors (Bloomberg, Reuters) miscalculate float → contaminated signals.
 * Correct free-float weighting has generated +15.3% alpha over ASI since 2013.
 * Venoble VNG-EDGE strategy: +32.5% annualized.
 */
export function ngxFreeFloatSignal(
  symbol: string,
  reportedMarketCapNGN: number,
  _estimatedFreeFloatPct: number,   // 0..1 — what fraction is actually tradeable
  governmentOrFounderOwnershipPct: number, // 0..1 — non-tradeable block
): NGXFreeFloatSignal {
  const verifiedFreeFloat = reportedMarketCapNGN * (1 - governmentOrFounderOwnershipPct);
  const freeFloatRatio = verifiedFreeFloat / reportedMarketCapNGN;

  // Stocks with very low verified free float are structurally mispriced
  // because indices weight them at full market cap, but they can't be traded
  const isMispriced = freeFloatRatio < 0.3;

  // Higher mispricing = higher potential alpha when correctly weighted
  const alphaEstimate = isMispriced ? 0.153 * (1 - freeFloatRatio) * 3 : 0;

  // Signal: underweighted in ASI due to non-tradeable shares → systematic buy
  const signal: NGXFreeFloatSignal["signal"] =
    isMispriced && freeFloatRatio > 0.05 ? "BUY" :
    freeFloatRatio > 0.7 ? "NEUTRAL" : "NEUTRAL";

  logger.debug({ symbol, freeFloatRatio: freeFloatRatio.toFixed(2), isMispriced }, "[NGX] Free-float analysis");

  return {
    symbol, reportedMarketCap: reportedMarketCapNGN, verifiedFreeFloat,
    freeFloatRatio, isMispriced, alphaEstimate, signal, ts: Date.now(),
  };
}

/**
 * NGX 5-Factor AI Score (NGX Alpha Terminal style).
 * Scores stocks on Quality, Value, Momentum, Growth, Volatility.
 * Also detects market regime (Bullish/Bearish/Range) to adjust exposure.
 */
export function ngxAlphaScore(
  symbol: string,
  roic: number,          // Return on Invested Capital
  fcfYield: number,      // Free Cash Flow Yield
  peRatio: number,       // Price-to-Earnings (lower = better value)
  pbRatio: number,       // Price-to-Book
  revenueGrowth12m: number, // YoY revenue growth
  momentum3m: number,    // 3-month price return
  momentum12m: number,   // 12-month price return
  vol30d: number,        // 30-day price volatility (lower = higher score)
  marketRegime: "BULLISH" | "BEARISH" | "RANGE",
): NGXAlphaScore {
  // Quality: high ROIC + high FCF yield
  const qualityScore = Math.min(100, ((roic / 0.20) * 40 + (fcfYield / 0.08) * 60));

  // Value: low P/E + low P/B (inverted and normalized)
  const peScore = Math.max(0, 100 - (peRatio / 30) * 100);
  const pbScore = Math.max(0, 100 - (pbRatio / 5) * 100);
  const valueScore = (peScore + pbScore) / 2;

  // Momentum: 3m + 12m weighted
  const momScore = Math.min(100, Math.max(0, 50 + (momentum3m * 200) + (momentum12m * 50)));
  const momentumScore = momScore;

  // Growth: revenue growth rate
  const growthScore = Math.min(100, Math.max(0, 50 + revenueGrowth12m * 300));

  // Volatility (inverted — low vol = high score)
  const volatilityScore = Math.max(0, 100 - (vol30d / 0.05) * 100);

  const compositeScore = (qualityScore + valueScore + momentumScore + growthScore + volatilityScore) / 5;

  // Regime-adjusted signal
  let signal: NGXAlphaScore["signal"] = "NEUTRAL";
  if (marketRegime === "BULLISH" && compositeScore > 65) signal = "BUY";
  else if (marketRegime === "BEARISH" && compositeScore < 40) signal = "SELL";
  else if (compositeScore > 70) signal = "BUY";
  else if (compositeScore < 30) signal = "SELL";

  return {
    symbol, qualityScore, valueScore, momentumScore, growthScore, volatilityScore,
    compositeScore, regime: marketRegime, signal, ts: Date.now(),
  };
}

/**
 * African Calendar Anomaly Signals.
 * Kenya NSE: Friday Effect — statistically higher returns + volatility on Fridays
 * Ghana GSE: Mid-week volatility clustering (Tuesday-Wednesday)
 * Trading these calendar effects is a pure structural edge — no prediction needed.
 */
export function africanCalendarSignal(market: AfricanMarket): AfricanCalendarSignal {
  const now = new Date();
  const dayOfWeek = now.getDay(); // 0=Sun, 1=Mon, 5=Fri

  let isFridayEffect = false;
  let isDayOfWeekVolatilityDay = false;
  let expectedReturnBias = 0;
  let expectedVolatilityBias = 0;
  let signal: AfricanCalendarSignal["signal"] = "NEUTRAL";

  if (market === "NSE_KENYA") {
    // Friday Effect: returns significantly higher on Fridays
    isFridayEffect = dayOfWeek === 5;
    if (isFridayEffect) {
      expectedReturnBias = 0.008; // +0.8% expected Friday return premium
      expectedVolatilityBias = 0.005;
      signal = "BUY"; // buy Thursday close, sell Friday close
    }
    // Also: 3-12 month momentum strong due to slow info diffusion
    // Low-Price Anomaly: penny stocks outperform on NSE Kenya
  }

  if (market === "GSE") {
    // Day-of-week volatility clustering: typically Tuesday-Wednesday on GSE
    isDayOfWeekVolatilityDay = dayOfWeek === 2 || dayOfWeek === 3;
    if (isDayOfWeekVolatilityDay) {
      expectedVolatilityBias = 0.012; // significantly higher vol
      signal = "HIGH_VOL_BREAKOUT"; // trade the breakout
    }
    // Low-Beta Anomaly: beta < 1.0 outperforms on GSE (opposite of CAPM)
  }

  if (market === "NGX") {
    // No strong day-of-week effect documented for NGX
    // Main edge is the free-float data quality advantage
    expectedReturnBias = 0;
  }

  return {
    market, dayOfWeek, isFridayEffect, isDayOfWeekVolatilityDay,
    expectedReturnBias, expectedVolatilityBias, signal, ts: Date.now(),
  };
}

/**
 * JSE Multi-Factor Score — Value + Size + Momentum (South African equity market).
 * Allan Gray approach: systematic contrarianism + ROIC + FCF yield screens.
 */
export function jseMultiFactorScore(
  symbol: string,
  peRatio: number,
  roic: number,
  fcfYield: number,
  marketCapRank: number,  // 0..1 percentile (0=smallest)
  momentum12_1: number,
): JSEMultiFactorScore {
  const valueScore = Math.max(0, Math.min(100, (1 / peRatio) * 500 + roic * 200 + fcfYield * 300));
  const sizeScore = (1 - marketCapRank) * 100; // smaller = higher score
  const momentumScore = Math.min(100, Math.max(0, 50 + momentum12_1 * 200));
  const qualityScore = Math.min(100, roic * 300 + fcfYield * 400);

  const combinedScore = (valueScore * 0.35 + sizeScore * 0.20 + momentumScore * 0.30 + qualityScore * 0.15);

  const signal: JSEMultiFactorScore["signal"] =
    combinedScore > 70 ? "STRONG_BUY" :
    combinedScore > 55 ? "BUY" :
    combinedScore < 30 ? "SELL" : "NEUTRAL";

  return { symbol, valueScore, sizeScore, momentumScore, qualityScore, combinedScore, signal, ts: Date.now() };
}

export function formatAfricanAlphaReport(market: AfricanMarket, cal: AfricanCalendarSignal): string {
  const emoji = { NGX: "🇳🇬", NSE_KENYA: "🇰🇪", GSE: "🇬🇭", JSE: "🇿🇦" }[market];
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  return [
    `${emoji} AFRICAN MARKET ALPHA — ${market}`,
    `Day: ${days[cal.dayOfWeek]}`,
    cal.isFridayEffect ? `⚡ FRIDAY EFFECT ACTIVE — Expected +${(cal.expectedReturnBias*100).toFixed(1)}% return premium` : "",
    cal.isDayOfWeekVolatilityDay ? `💥 VOLATILITY DAY — Expected vol +${(cal.expectedVolatilityBias*100).toFixed(1)}%` : "",
    `Signal: ${cal.signal}`,
  ].filter(Boolean).join("\n");
}
