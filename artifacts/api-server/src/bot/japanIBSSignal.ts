/**
 * JAPAN-SPECIFIC SIGNALS ENGINE
 * Source: Nomura Global Quantitative Research (Akihiro Murakami)
 *         Larry Connors RSI(2), IBS research on Nikkei/TOPIX
 *
 * Key Japan edges (confirmed by research):
 * 1. IBS (Internal Bar Strength) — buy <0.1, sell >0.9
 * 2. RSI(2) — buy <10, sell >90 (extreme mean reversion on Nikkei)
 * 3. Earnings Revision Factor — (upward - downward) / total, 3-month lookback
 * 4. 12-1 Momentum — skip most recent month (severe 1-month reversal in Japan)
 * 5. JPY Carry Unwind: VIX > 20-25 → AUTO DELEVERAGE entire portfolio
 * 
 * Japan momentum alpha decays fully at 12-month horizon — trade 1-3 months only
 */
import { logger } from "../lib/logger";

export interface IBSSignal {
  symbol: string;
  ibs: number;           // (Close - Low) / (High - Low)
  signal: "STRONG_BUY" | "BUY" | "NEUTRAL" | "SELL" | "STRONG_SELL";
  entryPrice: number;
  exitTarget: number;    // 5-day SMA as exit target for RSI(2) combo
  ts: number;
}

export interface RSI2Signal {
  symbol: string;
  rsi2: number;
  signal: "BUY" | "SELL" | "NEUTRAL";
  strength: number;
  ts: number;
}

export interface EarningsRevisionFactor {
  symbol: string;
  upwardRevisions: number;
  downwardRevisions: number;
  totalCoverage: number;
  revisionRatio: number;     // (up - down) / total — Nomura's #1 signal in Japan
  signal: "STRONG_BUY" | "BUY" | "NEUTRAL" | "SELL" | "STRONG_SELL";
  ts: number;
}

export interface JapanMomentumSignal {
  symbol: string;
  momentum12_1: number;   // 12-month return excluding most recent month
  momentum6_1: number;    // 6-month return excluding most recent month
  isValid: boolean;       // false if past 12-month horizon (full reversal)
  signal: "BUY" | "SELL" | "NEUTRAL";
  ts: number;
}

export interface JPYCarryUnwindAlert {
  vixLevel: number;
  isUnwindRisk: boolean;
  deleverageSignal: boolean;
  deleverageMagnitude: number; // 0..1 — fraction to reduce positions
  reasoning: string;
  ts: number;
}

/**
 * Internal Bar Strength (IBS).
 * Formula: IBS = (Close - Low) / (High - Low)
 * 
 * Buy: IBS < 0.1 (closed near day's low = oversold, bounce expected)
 * Strong Buy: IBS < 0.05
 * Sell: IBS > 0.9 (closed near day's high = overbought, fade expected)
 * 
 * Particularly powerful on Japanese index ETFs (EWJ, Nikkei 225 futures).
 */
export function computeIBS(
  symbol: string,
  _open: number, high: number, low: number, close: number,
  sma5: number,   // 5-day SMA for exit target
): IBSSignal {
  const range = high - low;
  const ibs = range > 0 ? (close - low) / range : 0.5;

  let signal: IBSSignal["signal"] = "NEUTRAL";
  if (ibs < 0.05) signal = "STRONG_BUY";
  else if (ibs < 0.10) signal = "BUY";
  else if (ibs > 0.95) signal = "STRONG_SELL";
  else if (ibs > 0.90) signal = "SELL";

  if (signal !== "NEUTRAL") {
    logger.debug({ symbol, ibs: ibs.toFixed(3), signal }, "[IBS] Signal fired");
  }

  return { symbol, ibs, signal, entryPrice: close, exitTarget: sma5, ts: Date.now() };
}

/**
 * RSI(2) — Larry Connors' Short-Term RSI.
 * 2-period RSI is extremely effective on Nikkei 225 and TOPIX.
 * Buy: RSI(2) < 10 (or extreme < 5)
 * Sell/Exit: price closes above 5-day SMA OR RSI(2) > 90
 */
export function computeRSI2(
  symbol: string,
  prices: number[],   // daily closes, newest last
): RSI2Signal {
  if (prices.length < 5) return { symbol, rsi2: 50, signal: "NEUTRAL", strength: 0, ts: Date.now() };

  const ret = prices.slice(-3).map((p, i, arr) => i === 0 ? 0 : p - arr[i - 1]!);
  const gain2 = Math.max(0, ret[2] ?? 0);
  const loss2 = Math.max(0, -(ret[2] ?? 0));
  const gain1 = Math.max(0, ret[1] ?? 0);
  const loss1 = Math.max(0, -(ret[1] ?? 0));

  const avgGain = (gain1 + gain2) / 2;
  const avgLoss = (loss1 + loss2) / 2;
  const rs = avgLoss > 0 ? avgGain / avgLoss : 100;
  const rsi2 = 100 - 100 / (1 + rs);

  let signal: RSI2Signal["signal"] = "NEUTRAL";
  let strength = 0;

  if (rsi2 < 10) { signal = "BUY"; strength = (10 - rsi2) / 10; }
  else if (rsi2 > 90) { signal = "SELL"; strength = (rsi2 - 90) / 10; }

  return { symbol, rsi2, signal, strength: Math.min(1, strength), ts: Date.now() };
}

/**
 * Earnings Revision Factor — Nomura's #1 signal in Japan.
 * (Upward Revisions - Downward Revisions) / Total Analyst Coverage
 * 3-month rolling lookback.
 * Strong Buy: ratio > 0.30
 * Strong Sell: ratio < -0.30
 */
export function computeEarningsRevision(
  symbol: string,
  upwardRevisions3m: number,
  downwardRevisions3m: number,
  totalAnalystCoverage: number,
): EarningsRevisionFactor {
  const total = upwardRevisions3m + downwardRevisions3m;
  if (totalAnalystCoverage === 0 || total === 0) {
    return { symbol, upwardRevisions: upwardRevisions3m, downwardRevisions: downwardRevisions3m, totalCoverage: totalAnalystCoverage, revisionRatio: 0, signal: "NEUTRAL", ts: Date.now() };
  }

  const revisionRatio = (upwardRevisions3m - downwardRevisions3m) / totalAnalystCoverage;

  let signal: EarningsRevisionFactor["signal"] = "NEUTRAL";
  if (revisionRatio > 0.30) signal = "STRONG_BUY";
  else if (revisionRatio > 0.10) signal = "BUY";
  else if (revisionRatio < -0.30) signal = "STRONG_SELL";
  else if (revisionRatio < -0.10) signal = "SELL";

  return { symbol, upwardRevisions: upwardRevisions3m, downwardRevisions: downwardRevisions3m, totalCoverage: totalAnalystCoverage, revisionRatio, signal, ts: Date.now() };
}

/**
 * Japan 12-1 Momentum.
 * KEY DIFFERENCE: Skip most recent month (1-month reversal is extreme in Japan).
 * Alpha decays fully at 12-month forward horizon — only trade 1-3 months.
 * BOJ ETF purchases distort signals — factor in regime.
 */
export function japanMomentum12_1(
  symbol: string,
  prices: number[],    // monthly prices, newest last (need 14+ months)
  monthsHeld: number,  // how long we've held position (>3 months = caution)
): JapanMomentumSignal {
  if (prices.length < 14) return { symbol, momentum12_1: 0, momentum6_1: 0, isValid: false, signal: "NEUTRAL", ts: Date.now() };

  const current = prices[prices.length - 2]!;  // t-1 (skip most recent month)
  const prev12 = prices[prices.length - 14]!;  // t-13
  const prev6 = prices[prices.length - 8]!;    // t-7

  const momentum12_1 = (current - prev12) / prev12;
  const momentum6_1 = (current - prev6) / prev6;

  // Signal validity: Japan momentum alpha decays after 3 months, reverses at 12
  const isValid = monthsHeld < 3;

  let signal: JapanMomentumSignal["signal"] = "NEUTRAL";
  if (isValid) {
    if (momentum12_1 > 0.10 && momentum6_1 > 0.05) signal = "BUY";
    else if (momentum12_1 < -0.10 && momentum6_1 < -0.05) signal = "SELL";
  }

  return { symbol, momentum12_1, momentum6_1, isValid, signal, ts: Date.now() };
}

/**
 * JPY Carry Unwind Alert.
 * VIX > 20: start deleveraging (50% reduction)
 * VIX > 25: aggressive deleveraging (80% reduction)
 * This protects against JPY carry unwind cascade (like Aug 2024 crash).
 */
export function jpyCarryUnwindAlert(
  vixLevel: number,
  usdJpyImpliedVol: number,  // USD/JPY options implied vol — rising = carry unwind risk
): JPYCarryUnwindAlert {
  const isUnwindRisk = vixLevel > 20 || usdJpyImpliedVol > 12;
  const deleverageSignal = vixLevel > 20;

  let deleverageMagnitude = 0;
  let reasoning = "Normal conditions — full carry exposure";

  if (vixLevel > 30) {
    deleverageMagnitude = 1.0;
    reasoning = "🚨 VIX >30 — MAXIMUM JPY CARRY UNWIND RISK. Close ALL carry positions NOW";
  } else if (vixLevel > 25) {
    deleverageMagnitude = 0.80;
    reasoning = "⚠️ VIX >25 — Aggressive carry deleverage (80% reduction)";
  } else if (vixLevel > 20) {
    deleverageMagnitude = 0.50;
    reasoning = "⚡ VIX >20 — Systematic carry reduction (50%). Hedge with JPY calls";
  }

  if (deleverageSignal) {
    logger.warn({ vixLevel, usdJpyImpliedVol, deleverageMagnitude }, "[JPY] Carry unwind risk signal");
  }

  return { vixLevel, isUnwindRisk, deleverageSignal, deleverageMagnitude, reasoning, ts: Date.now() };
}

/** Combine IBS + RSI(2) for Japan index trading (confirmed high-performance combo) */
export function japanIndexSignal(
  symbol: string,
  ohlcv: { open: number; high: number; low: number; close: number; volume: number },
  prices20d: number[],
  rsiPrices: number[],
): { signal: "BUY" | "SELL" | "NEUTRAL"; strength: number; reason: string } {
  const sma5 = prices20d.slice(-5).reduce((s, v) => s + v, 0) / 5;
  const ibs = computeIBS(symbol, ohlcv.open, ohlcv.high, ohlcv.low, ohlcv.close, sma5);
  const rsi2 = computeRSI2(symbol, rsiPrices);

  // Both agree = stronger signal
  if ((ibs.signal === "BUY" || ibs.signal === "STRONG_BUY") && rsi2.signal === "BUY") {
    return { signal: "BUY", strength: (1 - ibs.ibs) * 0.5 + rsi2.strength * 0.5, reason: `IBS=${ibs.ibs.toFixed(2)} + RSI(2)=${rsi2.rsi2.toFixed(0)}` };
  }
  if ((ibs.signal === "SELL" || ibs.signal === "STRONG_SELL") && rsi2.signal === "SELL") {
    return { signal: "SELL", strength: ibs.ibs * 0.5 + rsi2.strength * 0.5, reason: `IBS=${ibs.ibs.toFixed(2)} + RSI(2)=${rsi2.rsi2.toFixed(0)}` };
  }
  // Single signal
  if (ibs.signal === "STRONG_BUY") return { signal: "BUY", strength: 0.7, reason: `IBS extreme: ${ibs.ibs.toFixed(3)}` };
  if (ibs.signal === "STRONG_SELL") return { signal: "SELL", strength: 0.7, reason: `IBS extreme: ${ibs.ibs.toFixed(3)}` };

  return { signal: "NEUTRAL", strength: 0, reason: "No Japan-specific signal" };
}
