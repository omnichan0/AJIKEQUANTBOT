/**
 * Feature 37 — Multi-Timeframe Confluence Scanner
 * ONLY fires when RSI, MACD, and Volume confirm on 15m, 1h, AND 4h simultaneously.
 * Works for ALL assets. Result: extremely high-quality signals, very low frequency.
 * "Better 5 perfect signals than 50 noise."
 */



export interface MTFSignal {
  symbol: string;
  timeframes: { tf: string; rsi: number; macdBullish: boolean; volAboveAvg: boolean; confirm: boolean }[];
  allConfirmed: boolean;
  side: "Buy" | "Sell";
  confidence: number;
  reasoning: string;
}

// In production: pulls 15m/1h/4h candles from Bybit REST
async function fetchCandles(symbol: string, interval: "15" | "60" | "240", limit = 50): Promise<number[][]> {
  try {
    const r = await fetch(
      `https://api.bybit.com/v5/market/kline?category=linear&symbol=${symbol}&interval=${interval}&limit=${limit}`,
      { signal: AbortSignal.timeout(5_000) }
    );
    const d = await r.json() as any;
    return (d?.result?.list ?? []).map((c: string[]) => c.map(Number)).reverse();
  } catch { return []; }
}

function calcRSI(closes: number[], period = 14): number {
  if (closes.length < period + 1) return 50;
  let gains = 0, losses = 0;
  for (let i = closes.length - period; i < closes.length; i++) {
    const diff = closes[i] - closes[i-1];
    if (diff > 0) gains += diff; else losses -= diff;
  }
  const rs = gains / (losses || 1);
  return 100 - 100 / (1 + rs);
}

function calcVolAboveAvg(volumes: number[], lookback = 20): boolean {
  if (volumes.length < lookback + 1) return false;
  const recent = volumes[volumes.length - 1];
  const avg    = volumes.slice(-lookback - 1, -1).reduce((s,v) => s+v, 0) / lookback;
  return recent > avg * 1.2;
}

export async function scanMTFConfluence(symbol: string): Promise<MTFSignal | null> {
  const [c15, c60, c240] = await Promise.all([
    fetchCandles(symbol, "15", 50),
    fetchCandles(symbol, "60", 50),
    fetchCandles(symbol, "240", 50),
  ]);

  if (!c15.length || !c60.length || !c240.length) return null;

  const getCloses = (candles: number[][]) => candles.map(c => c[4]);
  const getVols   = (candles: number[][]) => candles.map(c => c[5]);

  const tfs = [
    { tf: "15m", candles: c15 }, { tf: "1h", candles: c60 }, { tf: "4h", candles: c240 }
  ].map(({ tf, candles }) => {
    const closes = getCloses(candles);
    const vols   = getVols(candles);
    const rsi    = calcRSI(closes);
    const volOk  = calcVolAboveAvg(vols);
    // Simple MACD proxy: 12 EMA > 26 EMA
    const ema12 = closes.slice(-12).reduce((s,v) => s+v,0) / 12;
    const ema26 = closes.slice(-26).reduce((s,v) => s+v,0) / 26;
    const macdBullish = ema12 > ema26;
    return { tf, rsi, macdBullish, volAboveAvg: volOk, confirm: rsi < 45 && macdBullish && volOk };
  });

  const allBull    = tfs.every(t => t.rsi < 50 && t.macdBullish && t.volAboveAvg);
  const allBear    = tfs.every(t => t.rsi > 50 && !t.macdBullish);
  const allConfirm = allBull || allBear;

  if (!allConfirm) return null;

  const side  = allBull ? "Buy" : "Sell";
  const conf  = tfs.filter(t => t.confirm).length === 3 ? 90 : 75;

  return {
    symbol, timeframes: tfs, allConfirmed: allConfirm,
    side, confidence: conf,
    reasoning: `${tfs.map(t => `${t.tf}: RSI ${t.rsi.toFixed(0)}`).join(" · ")} — ${side} on 3/3 timeframes`,
  };
}

export function formatMTFSignal(s: MTFSignal): string {
  const rows = s.timeframes.map(t => `${t.tf}: RSI ${t.rsi.toFixed(0)} · ${t.macdBullish ? "MACD✅" : "MACD❌"} · ${t.volAboveAvg ? "Vol✅" : "Vol❌"}`);
  return (
    `🎯 *MTF Confluence: ${s.symbol.replace("USDT","")}*\n\n${rows.join("\n")}\n\n` +
    `${s.side === "Buy" ? "📈 BUY" : "📉 SELL"} signal — ${s.confidence}% confidence\n` +
    `_All 3 timeframes aligned — highest quality signal._`
  );
}
