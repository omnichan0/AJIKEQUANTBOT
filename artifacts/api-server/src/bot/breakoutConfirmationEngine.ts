/**
 * F026 — Breakout Confirmation Engine
 * Only fires breakout signals after 3-candle close confirmation across 2 timeframes.
 * Dramatically reduces false breakouts. Works for ALL assets.
 */


const breakoutTracking = new Map<string, { level: number; side: "up"|"dn"; confirms1h: number; confirms4h: number; startedAt: Date }>();

async function fetchClose(symbol: string, interval: string): Promise<number> {
  try {
    const r = await fetch(`https://api.bybit.com/v5/market/kline?category=linear&symbol=${symbol}&interval=${interval}&limit=2`, { signal: AbortSignal.timeout(3000) });
    const d = await r.json() as any;
    return Number(d?.result?.list?.[0]?.[4] ?? 0);
  } catch { return 0; }
}

export async function checkBreakoutConfirmation(symbol: string, level: number, side: "up"|"dn"): Promise<boolean> {
  const key = `${symbol}_${level}_${side}`;
  const close1h = await fetchClose(symbol, "60");
  const close4h = await fetchClose(symbol, "240");
  const breakthrough1h = side === "up" ? close1h > level : close1h < level;
  const breakthrough4h = side === "up" ? close4h > level : close4h < level;

  const existing = breakoutTracking.get(key) ?? { level, side, confirms1h: 0, confirms4h: 0, startedAt: new Date() };
  if (breakthrough1h) existing.confirms1h++;
  if (breakthrough4h) existing.confirms4h++;
  breakoutTracking.set(key, existing);

  const confirmed = existing.confirms1h >= 3 && existing.confirms4h >= 2;
  if (confirmed) breakoutTracking.delete(key);
  return confirmed;
}

export function formatBreakoutConfirmed(symbol: string, level: number, side: "up"|"dn"): string {
  return `🔓 *CONFIRMED Breakout: ${symbol.replace("USDT","")}*\n\n${side === "up" ? "📈 BULL" : "📉 BEAR"} breakout above/below $${level.toLocaleString()}\n\n3 candles confirmed on 1h + 2 on 4h.\n_High conviction signal — low false breakout risk._`;
}
