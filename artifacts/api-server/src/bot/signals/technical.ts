export interface Candle {
  ts: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

function ema(values: number[], period: number): number[] {
  const out: number[] = new Array(values.length).fill(NaN);
  if (values.length < period) return out;
  const k = 2 / (period + 1);
  let seed = 0;
  for (let i = 0; i < period; i++) seed += values[i]!;
  out[period - 1] = seed / period;
  for (let i = period; i < values.length; i++) {
    out[i] = (values[i]! - out[i - 1]!) * k + out[i - 1]!;
  }
  return out;
}

function rsi(values: number[], period = 14): number {
  if (values.length <= period) return 50;
  let gain = 0;
  let loss = 0;
  for (let i = values.length - period; i < values.length; i++) {
    const diff = values[i]! - values[i - 1]!;
    if (diff >= 0) gain += diff;
    else loss -= diff;
  }
  const avgGain = gain / period;
  const avgLoss = loss / period;
  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

function macdHistogram(closes: number[]): number {
  const fast = ema(closes, 12);
  const slow = ema(closes, 26);
  const macdLine = closes.map((_, i) =>
    Number.isFinite(fast[i]) && Number.isFinite(slow[i]) ? fast[i]! - slow[i]! : NaN,
  );
  const validMacd = macdLine.filter((v) => Number.isFinite(v));
  if (validMacd.length < 9) return 0;
  const signal = ema(validMacd, 9);
  const lastMacd = validMacd[validMacd.length - 1]!;
  const lastSignal = signal[signal.length - 1];
  return Number.isFinite(lastSignal) ? lastMacd - lastSignal! : 0;
}

function bollingerPosition(closes: number[], period = 20, mult = 2): number {
  if (closes.length < period) return 0;
  const window = closes.slice(closes.length - period);
  const mean = window.reduce((a, b) => a + b, 0) / period;
  const variance = window.reduce((a, b) => a + (b - mean) ** 2, 0) / period;
  const std = Math.sqrt(variance);
  if (std === 0) return 0;
  const upper = mean + mult * std;
  const lower = mean - mult * std;
  const last = closes[closes.length - 1]!;
  if (last >= upper) return 1;
  if (last <= lower) return -1;
  return (last - mean) / (mult * std);
}

function atrPct(candles: Candle[], period = 14): number {
  if (candles.length <= period) return 0;
  const trs: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const c = candles[i]!;
    const prev = candles[i - 1]!;
    trs.push(Math.max(c.high - c.low, Math.abs(c.high - prev.close), Math.abs(c.low - prev.close)));
  }
  const recent = trs.slice(-period);
  const atr = recent.reduce((a, b) => a + b, 0) / recent.length;
  const lastClose = candles[candles.length - 1]!.close;
  return lastClose > 0 ? atr / lastClose : 0;
}

function obvTrend(candles: Candle[]): number {
  if (candles.length < 2) return 0;
  let obv = 0;
  const series: number[] = [0];
  for (let i = 1; i < candles.length; i++) {
    const c = candles[i]!;
    const prev = candles[i - 1]!;
    if (c.close > prev.close) obv += c.volume;
    else if (c.close < prev.close) obv -= c.volume;
    series.push(obv);
  }
  const half = Math.floor(series.length / 2);
  const firstHalfAvg = series.slice(0, half).reduce((a, b) => a + b, 0) / Math.max(half, 1);
  const secondHalfAvg = series.slice(half).reduce((a, b) => a + b, 0) / Math.max(series.length - half, 1);
  const spread = Math.abs(firstHalfAvg) + Math.abs(secondHalfAvg) || 1;
  return Math.max(-1, Math.min(1, (secondHalfAvg - firstHalfAvg) / spread));
}

export interface TechnicalDigest {
  trend: "up" | "down" | "flat";
  momentum: "overbought" | "oversold" | "neutral";
  volatilityPct: number;
  compositeScore: number;
  label: "bullish" | "bearish" | "neutral";
}

export function computeTechnicalDigest(candles: Candle[]): TechnicalDigest | null {
  if (candles.length < 30) return null;
  const closes = candles.map((c) => c.close);

  const ema20 = ema(closes, 20);
  const ema50 = ema(closes, Math.min(50, closes.length - 1));
  const lastEma20 = ema20[ema20.length - 1];
  const lastEma50 = ema50[ema50.length - 1];
  let trendScore = 0;
  if (Number.isFinite(lastEma20) && Number.isFinite(lastEma50)) {
    trendScore = lastEma20! > lastEma50! ? 1 : lastEma20! < lastEma50! ? -1 : 0;
  }

  const rsiValue = rsi(closes, 14);
  const rsiScore = rsiValue > 70 ? -0.5 : rsiValue < 30 ? 0.5 : (50 - rsiValue) / 100;

  const macdScore = Math.max(-1, Math.min(1, macdHistogram(closes) / (closes[closes.length - 1]! * 0.01)));
  const bbScore = -bollingerPosition(closes) * 0.5;
  const volScore = obvTrend(candles);
  const volatilityPct = atrPct(candles);

  const compositeScore =
    trendScore * 0.35 + rsiScore * 0.2 + macdScore * 0.2 + bbScore * 0.1 + volScore * 0.15;

  const label: TechnicalDigest["label"] =
    compositeScore > 0.15 ? "bullish" : compositeScore < -0.15 ? "bearish" : "neutral";

  const momentum: TechnicalDigest["momentum"] =
    rsiValue > 70 ? "overbought" : rsiValue < 30 ? "oversold" : "neutral";

  const trend: TechnicalDigest["trend"] = trendScore > 0 ? "up" : trendScore < 0 ? "down" : "flat";

  return { trend, momentum, volatilityPct, compositeScore, label };
}
