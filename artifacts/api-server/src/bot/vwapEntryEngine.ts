/**
 * F023 — VWAP-Based Auto-Entry
 * Waits for price to touch VWAP before entering, on any timeframe any asset.
 * VWAP calculated from daily session candles. Touch + momentum confirm = entry.
 */
import { oracleWsCache } from "./platforms/oracleFeedWs";

const vwapCache = new Map<string, number>();
export async function computeDailyVWAP(symbol: string): Promise<number> {
  try {
    const r = await fetch(`https://api.bybit.com/v5/market/kline?category=linear&symbol=${symbol}&interval=60&limit=24`, { signal: AbortSignal.timeout(4000) });
    const d = await r.json() as any;
    const candles: number[][] = (d?.result?.list ?? []).map((c: string[]) => c.map(Number)).reverse();
    let cumTPV = 0, cumVol = 0;
    for (const [, _o, h, l, c, v] of candles) {
      const tp = (h + l + c) / 3;
      cumTPV += tp * v; cumVol += v;
    }
    const vwap = cumVol > 0 ? cumTPV / cumVol : 0;
    vwapCache.set(symbol, vwap);
    return vwap;
  } catch { return 0; }
}
export function checkVWAPTouch(symbol: string): { touching: boolean; vwap: number; price: number; side: "above"|"below" } {
  const vwap  = vwapCache.get(symbol) ?? 0;
  const price = oracleWsCache.get(symbol)?.price ?? 0;
  const pct   = vwap > 0 ? Math.abs(price - vwap) / vwap * 100 : 999;
  return { touching: pct < 0.1, vwap, price, side: price >= vwap ? "above" : "below" };
}
export function formatVWAPSignal(symbol: string): string {
  const { vwap, price, side, touching } = checkVWAPTouch(symbol);
  return `📏 *VWAP: ${symbol.replace("USDT","")}*\n\nVWAP: $${vwap.toLocaleString()}\nPrice: $${price.toLocaleString()}\nStatus: ${touching ? "🎯 AT VWAP — potential entry" : `${(Math.abs(price-vwap)/vwap*100).toFixed(2)}% ${side} VWAP`}`;
}
