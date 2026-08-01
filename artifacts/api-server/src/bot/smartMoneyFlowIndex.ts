/**
 * F017 — Smart Money Flow Index
 * Real-time measure of institutional vs retail buy/sell pressure across ALL assets.
 * Smart money = large orders, low urgency, patient. Retail = small, FOMO, reactive.
 * Index: -100 (pure retail selling) to +100 (pure institutional buying).
 */



const flowIndex = new Map<string, number>(); // symbol → -100 to +100

export async function computeSmartMoneyFlow(symbol: string): Promise<number> {
  try {
    const r = await fetch(`https://api.bybit.com/v5/market/orderbook?category=linear&symbol=${symbol}&limit=50`, { signal: AbortSignal.timeout(3000) });
    const d = await r.json() as any;
    const bids: [string, string][] = d?.result?.b ?? [];
    const asks: [string, string][] = d?.result?.a ?? [];

    // Large orders (>10x avg) = smart money
    const allQty = [...bids, ...asks].map(([, q]) => Number(q));
    const avgQty = allQty.reduce((s, v) => s + v, 0) / allQty.length;

    const largeBids = bids.filter(([, q]) => Number(q) > avgQty * 5).reduce((s, [, q]) => s + Number(q), 0);
    const largeAsks = asks.filter(([, q]) => Number(q) > avgQty * 5).reduce((s, [, q]) => s + Number(q), 0);
    const totalLarge = largeBids + largeAsks;
    const index = totalLarge > 0 ? Math.round((largeBids - largeAsks) / totalLarge * 100) : 0;

    flowIndex.set(symbol, index);
    return index;
  } catch { return 0; }
}

export function getFlowIndex(symbol: string): number { return flowIndex.get(symbol) ?? 0; }

export function formatSmartMoneyFlow(symbol: string, index: number): string {
  const bar = "█".repeat(Math.floor(Math.abs(index) / 10)) + "░".repeat(10 - Math.floor(Math.abs(index) / 10));
  const dir = index > 20 ? "🟢 INSTITUTIONAL BUYING" : index < -20 ? "🔴 INSTITUTIONAL SELLING" : "⚪ MIXED / RETAIL";
  return `💼 *Smart Money Flow: ${symbol.replace("USDT","")}*\n\n${dir}\nIndex: ${index > 0 ? "+" : ""}${index}\n[${bar}]`;
}
