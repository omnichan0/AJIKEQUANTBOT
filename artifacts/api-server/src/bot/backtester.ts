/**
 * AJIKE Backtester
 * /backtest <SYMBOL> <timeframe> <indicator> <param> <upper> <lower>
 * e.g. /backtest BTCUSDT 1h RSI 14 70 30
 * Works for all linear-perp symbols the connected exchange supports.
 *
 * Honesty notes (read before trusting a result):
 * - Every P&L figure here is NET of an assumed round-trip cost (taker fee ×2 +
 *   slippage). A strategy that only "works" before costs isn't a strategy.
 * - History is pulled via getPublicKlineHistory, which pages backward across
 *   multiple exchange requests — real months/years of data, not one API page.
 * - Results are split into an in-sample half and out-of-sample half so a
 *   strategy that only worked in one regime (e.g. only during a trend, or
 *   only during a chop) is visible as a red flag, not hidden in the average.
 * - Below MIN_TRADES_FOR_SIGNIFICANCE, the verdict is downgraded regardless
 *   of how good the numbers look — a handful of trades is noise, not edge.
 */

import { getExchangeClient } from "./exchanges";
import { logger }            from "../lib/logger";
import type { PublicCandle } from "./exchanges/types";

export interface BacktestResult {
  symbol: string; timeframe: string; indicator: string;
  totalTrades: number; winRate: number; totalPnlPct: number;
  maxDrawdownPct: number; sharpeRatio: number; bestTrade: number; worstTrade: number;
  periodDays: number;
  /** Always true — every trade in this backtester already deducts fees + slippage. */
  netOfCosts: true;
  roundTripCostPct: number;
  inSample: { trades: number; winRate: number; pnlPct: number; sharpeRatio: number };
  outOfSample: { trades: number; winRate: number; pnlPct: number; sharpeRatio: number };
  /** false when totalTrades is too low to draw any real conclusion from. */
  statisticallyMeaningful: boolean;
}

const MIN_TRADES_FOR_SIGNIFICANCE = 30;

// Bybit USDT-perp taker fee is ~0.055% per side; assume both entry and exit
// are taker fills, plus a conservative slippage allowance per side. This is a
// deliberately pessimistic (not optimistic) default — real fills are rarely
// better than assumed, and a strategy needs to survive pessimism to be real.
const TAKER_FEE_PCT = 0.055;
const SLIPPAGE_PCT_PER_SIDE = 0.03;
const ROUND_TRIP_COST_PCT = (TAKER_FEE_PCT + SLIPPAGE_PCT_PER_SIDE) * 2;

const TIMEFRAME_MINUTES: Record<string, number> = {
  "15": 15, "60": 60, "240": 240, "D": 1440,
  "15m": 15, "1h": 60, "4h": 240, "1d": 1440,
};

function normalizeTimeframe(tf: string): "15" | "60" | "240" | "D" {
  const key = tf.toLowerCase();
  if (key === "15" || key === "15m") return "15";
  if (key === "240" || key === "4h") return "240";
  if (key === "d" || key === "1d" || key === "day" || key === "daily") return "D";
  return "60";
}

/**
 * Converts a requested lookback in years into a candle count for the given
 * interval, capped to what's actually achievable. Perpetual futures are a
 * young product — even BTCUSDT perps only go back to ~2019-2020 on most
 * exchanges, and most altcoin perps have far less. Asking for "10 years"
 * on an asset that's only had 3 years of listed history just returns
 * whatever the exchange actually has — getPublicKlineHistory stops paging
 * once the exchange runs out, it doesn't fabricate data.
 */
function yearsToCandles(years: number, interval: "15" | "60" | "240" | "D"): number {
  const minutesPerYear = 365 * 1440;
  const candlesPerYear = minutesPerYear / (TIMEFRAME_MINUTES[interval] ?? 60);
  return Math.round(candlesPerYear * years);
}

function computeRSI(closes: number[], period: number): number[] {
  if (closes.length <= period) return closes.map(() => 50);
  const rsi: number[] = new Array(period).fill(50);
  let avgGain = 0, avgLoss = 0;
  for (let i = 1; i <= period; i++) {
    const d = closes[i]! - closes[i - 1]!;
    if (d > 0) avgGain += d; else avgLoss += Math.abs(d);
  }
  avgGain /= period; avgLoss /= period;
  rsi.push(100 - 100 / (1 + avgGain / (avgLoss || 0.0001)));
  for (let i = period + 1; i < closes.length; i++) {
    const d = closes[i]! - closes[i - 1]!;
    const g = d > 0 ? d : 0, l = d < 0 ? Math.abs(d) : 0;
    avgGain = (avgGain * (period - 1) + g) / period;
    avgLoss = (avgLoss * (period - 1) + l) / period;
    rsi.push(100 - 100 / (1 + avgGain / (avgLoss || 0.0001)));
  }
  return rsi;
}

function computeEMA(closes: number[], period: number): number[] {
  const k = 2 / (period + 1);
  const ema: number[] = [closes[0] ?? 0];
  for (let i = 1; i < closes.length; i++) ema.push(closes[i]! * k + ema[i - 1]! * (1 - k));
  return ema;
}

interface TradeSim {
  side: "long" | "short" | null;
  entryPrice: number;
  entryIndex: number;
}

/** Applies fee+slippage-adjusted P&L for one closed trade, in percent. */
function closedTradePnlPct(side: "long" | "short", entryPrice: number, exitPrice: number): number {
  const raw = side === "long"
    ? (exitPrice - entryPrice) / entryPrice * 100
    : (entryPrice - exitPrice) / entryPrice * 100;
  return raw - ROUND_TRIP_COST_PCT;
}

/** Shared equity-curve simulator so all stats are computed the same way. */
function simulate(pnls: number[]): { equity: number; maxDrawdownPct: number } {
  let peak = 1, equity = 1, maxDD = 0;
  for (const pnl of pnls) {
    equity *= 1 + pnl / 100;
    if (equity > peak) peak = equity;
    const dd = (peak - equity) / peak * 100;
    if (dd > maxDD) maxDD = dd;
  }
  return { equity, maxDrawdownPct: maxDD };
}

function sharpe(pnls: number[]): number {
  if (pnls.length === 0) return 0;
  const mean = pnls.reduce((a, b) => a + b, 0) / pnls.length;
  const std = Math.sqrt(pnls.reduce((a, b) => a + (b - mean) ** 2, 0) / pnls.length);
  return std > 0 ? (mean / std) * Math.sqrt(252) : 0;
}

function statsFor(pnls: number[]) {
  const wins = pnls.filter((p) => p > 0).length;
  return {
    trades: pnls.length,
    winRate: pnls.length ? (wins / pnls.length) * 100 : 0,
    pnlPct: pnls.reduce((a, b) => a + b, 0),
    sharpeRatio: sharpe(pnls),
  };
}

/**
 * Runs one indicator strategy across the full candle series and returns the
 * fee/slippage-adjusted P&L of every closed trade, in chronological order.
 *
 * RSI / EMA: naive threshold cross — enter on oversold/overbought, exit on
 *   cross back through the midpoint. No trend filter — this is the same
 *   simple strategy most public "signal" bots run, kept here as a baseline
 *   so you can see how little edge it has once costs are included.
 *
 * CONFLUENCE: trend-filtered — only takes the RSI signal in the direction
 *   the EMA20/EMA50 trend already agrees with, and exits on trend flip
 *   *or* momentum flip, whichever comes first. This is a genuinely
 *   different strategy (fewer, higher-quality trades) rather than the same
 *   naive threshold cross with a new label.
 */
function runStrategy(
  candles: PublicCandle[],
  indicator: string,
  period: number,
  upper: number,
  lower: number,
): number[] {
  const closes = candles.map((c) => c.close);
  const ind = indicator.toUpperCase();
  const pnls: number[] = [];
  const trade: TradeSim = { side: null, entryPrice: 0, entryIndex: -1 };

  if (ind === "CONFLUENCE") {
    const ema20 = computeEMA(closes, 20);
    const ema50 = computeEMA(closes, Math.min(50, closes.length - 1));
    const rsiSeries = computeRSI(closes, period || 14);
    for (let i = Math.max(50, period); i < closes.length; i++) {
      const price = closes[i]!;
      const uptrend = ema20[i]! > ema50[i]!;
      const downtrend = ema20[i]! < ema50[i]!;
      const rsiVal = rsiSeries[i]!;

      if (!trade.side) {
        if (uptrend && rsiVal < lower) { trade.side = "long"; trade.entryPrice = price; trade.entryIndex = i; }
        else if (downtrend && rsiVal > upper) { trade.side = "short"; trade.entryPrice = price; trade.entryIndex = i; }
      } else {
        const trendFlipped = trade.side === "long" ? downtrend : uptrend;
        const momentumFlipped = trade.side === "long" ? rsiVal > 50 : rsiVal < 50;
        if (trendFlipped || momentumFlipped) {
          pnls.push(closedTradePnlPct(trade.side, trade.entryPrice, price));
          trade.side = null;
        }
      }
    }
    return pnls;
  }

  // RSI / EMA naive threshold cross (baseline comparison strategy)
  let signals: number[] = closes.map(() => 50);
  if (ind === "RSI") signals = computeRSI(closes, period || 14);
  else if (ind === "EMA") signals = computeEMA(closes, period || 14);

  for (let i = period; i < closes.length - 1; i++) {
    const sig = signals[i]!, price = closes[i]!;
    if (!trade.side) {
      if (sig < lower) { trade.side = "long"; trade.entryPrice = price; trade.entryIndex = i; }
      else if (sig > upper) { trade.side = "short"; trade.entryPrice = price; trade.entryIndex = i; }
    } else {
      const exitLong = trade.side === "long" && sig > 50;
      const exitShort = trade.side === "short" && sig < 50;
      if (exitLong || exitShort) {
        pnls.push(closedTradePnlPct(trade.side, trade.entryPrice, price));
        trade.side = null;
      }
    }
  }
  return pnls;
}

export async function runBacktest(params: {
  symbol: string; timeframe?: string; indicator?: string;
  period?: number; upper?: number; lower?: number; exchange?: string;
  /** How many historical candles to pull. If omitted, derived from `years`. */
  historyCandles?: number;
  /**
   * Lookback in years — the more intuitive way to ask for "5 years of data".
   * Ignored if historyCandles is set explicitly. Defaults to ~2 years, since
   * on hourly/15m that's already thousands of candles; use "D" timeframe to
   * go further back (years) without absurd numbers of paginated requests.
   */
  years?: number;
}): Promise<BacktestResult> {
  const {
    symbol, timeframe = "60", indicator = "RSI",
    period = 14, upper = 70, lower = 30,
    exchange = "bybit", years = 2,
  } = params;

  const interval = normalizeTimeframe(timeframe);
  const historyCandles = params.historyCandles ?? yearsToCandles(years, interval);
  const client = getExchangeClient(exchange);

  let candles: PublicCandle[] = [];
  try {
    candles = await client.getPublicKlineHistory(symbol, interval, historyCandles);
  } catch (err) {
    logger.warn({ err, symbol }, "[backtest] Failed to fetch historical klines");
    throw new Error("Could not fetch historical data for that symbol");
  }
  if (candles.length < 60) {
    throw new Error("Not enough historical data for that symbol/timeframe to backtest meaningfully.");
  }

  const periodDays = Math.round((candles.length * (TIMEFRAME_MINUTES[interval] ?? 60)) / 1440);

  const pnls = runStrategy(candles, indicator, period, upper, lower);
  const { maxDrawdownPct } = simulate(pnls);

  const half = Math.floor(pnls.length / 2);
  const inSamplePnls = pnls.slice(0, half);
  const outOfSamplePnls = pnls.slice(half);

  const overall = statsFor(pnls);

  return {
    symbol,
    timeframe: interval,
    indicator: indicator.toUpperCase(),
    totalTrades: overall.trades,
    winRate: overall.winRate,
    totalPnlPct: overall.pnlPct,
    maxDrawdownPct,
    sharpeRatio: overall.sharpeRatio,
    bestTrade: pnls.length ? Math.max(...pnls) : 0,
    worstTrade: pnls.length ? Math.min(...pnls) : 0,
    periodDays,
    netOfCosts: true,
    roundTripCostPct: ROUND_TRIP_COST_PCT,
    inSample: statsFor(inSamplePnls),
    outOfSample: statsFor(outOfSamplePnls),
    statisticallyMeaningful: overall.trades >= MIN_TRADES_FOR_SIGNIFICANCE,
  };
}

export function formatBacktestResult(r: BacktestResult): string {
  const pnlSign = r.totalPnlPct >= 0 ? "+" : "";
  const consistency = r.inSample.trades > 0 && r.outOfSample.trades > 0
    ? (Math.sign(r.inSample.pnlPct) === Math.sign(r.outOfSample.pnlPct)
        ? "✅ Consistent across both halves of the period"
        : "⚠️ Profitable in one half, not the other — likely regime-dependent, not a real edge")
    : "⚠️ Too few trades to split into halves";

  let verdict: string;
  if (!r.statisticallyMeaningful) {
    verdict = `❌ Only ${r.totalTrades} trades in ${r.periodDays} days — not enough to conclude anything. Need ${MIN_TRADES_FOR_SIGNIFICANCE}+ trades minimum before trusting this number.`;
  } else if (r.sharpeRatio > 1 && r.totalPnlPct > 0) {
    verdict = "✅ Looks viable net of costs — still worth forward-testing on demo before real capital.";
  } else if (r.sharpeRatio > 0.3 && r.totalPnlPct > 0) {
    verdict = "⚠️ Marginal — barely clears costs, thin margin for error.";
  } else {
    verdict = "❌ No edge after fees/slippage — refine or discard.";
  }

  return (
    `📊 *Backtest: ${r.symbol} ${r.timeframe} ${r.indicator}*\n\n` +
    `Period: ${r.periodDays} days · ${r.totalTrades} trades\n` +
    `Costs modeled: ${r.roundTripCostPct.toFixed(2)}% round-trip (fees + slippage)\n\n` +
    `Total P&L (net):   ${pnlSign}${r.totalPnlPct.toFixed(2)}%\n` +
    `Win Rate:    ${r.winRate.toFixed(1)}%\n` +
    `Max Drawdown: -${r.maxDrawdownPct.toFixed(2)}%\n` +
    `Sharpe Ratio: ${r.sharpeRatio.toFixed(2)}\n` +
    `Best Trade:  +${r.bestTrade.toFixed(2)}%\n` +
    `Worst Trade: ${r.worstTrade.toFixed(2)}%\n\n` +
    `First half: ${r.inSample.pnlPct.toFixed(1)}% (${r.inSample.trades} trades) · ` +
    `Second half: ${r.outOfSample.pnlPct.toFixed(1)}% (${r.outOfSample.trades} trades)\n` +
    `${consistency}\n\n` +
    `${verdict}`
  );
}
