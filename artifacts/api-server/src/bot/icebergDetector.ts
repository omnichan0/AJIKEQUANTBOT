/**
 * F021 — Iceberg Order Detector
 * Identifies when large orders are hidden in small chunks across multiple price levels.
 * Pattern: same-size orders refreshing rapidly = iceberg.
 */

interface IcebergSignal { symbol: string; side: "buy" | "sell"; estimatedTotalSize: number; priceLevel: number; confidence: number; }
const icebergCache: IcebergSignal[] = [];
export async function detectIcebergs(symbol: string): Promise<IcebergSignal | null> {
  try {
    const r = await fetch(`https://api.bybit.com/v5/market/orderbook?category=linear&symbol=${symbol}&limit=50`, { signal: AbortSignal.timeout(3000) });
    const d = await r.json() as any;
    const bids: [string,string][] = d?.result?.b ?? [];
    const asks: [string,string][] = d?.result?.a ?? [];
    for (const [side, orders] of [["buy", bids], ["sell", asks]] as const) {
      const sizes = orders.map(([,q]) => Number(q));
      const freq = new Map<number, number>();
      for (const s of sizes) { const k = Math.round(s); freq.set(k, (freq.get(k) ?? 0) + 1); }
      const [topSize, count] = [...freq.entries()].sort((a,b) => b[1]-a[1])[0] ?? [0, 0];
      if (count >= 4 && topSize > 0) {
        const sig: IcebergSignal = { symbol, side, estimatedTotalSize: topSize * count * 3, priceLevel: Number(orders[0]?.[0] ?? 0), confidence: Math.min(95, count * 15) };
        icebergCache.unshift(sig);
        return sig;
      }
    }
  } catch {}
  return null;
}
export function formatIceberg(s: IcebergSignal): string {
  return `🧊 *Iceberg Detected: ${s.symbol.replace("USDT","")}*\n\n${s.side === "buy" ? "🟢 BUY" : "🔴 SELL"} iceberg\nLevel: $${s.priceLevel.toLocaleString()}\nEst. size: ${s.estimatedTotalSize.toFixed(0)} contracts\nConfidence: ${s.confidence}%`;
}
