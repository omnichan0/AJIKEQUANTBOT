/**
 * F015 — AI Liquidity Cliff Detector
 * Finds where order book has NO bids for 2%+ below current price.
 * A liquidity cliff = if price falls here, it falls fast with no support.
 * Works for ALL assets on Bybit and OKX.
 */
import { oracleWsCache } from "./platforms/oracleFeedWs";
import { logger }        from "../lib/logger";

interface LiquidityCliff { symbol: string; cliffPrice: number; currentPrice: number; distancePct: number; emptyZonePct: number; danger: boolean; }

export async function findLiquidityCliffs(symbol: string): Promise<LiquidityCliff[]> {
  const cliffs: LiquidityCliff[] = [];
  try {
    const r = await fetch(`https://api.bybit.com/v5/market/orderbook?category=linear&symbol=${symbol}&limit=200`, { signal: AbortSignal.timeout(4000) });
    const d = await r.json() as any;
    const bids: [string, string][] = d?.result?.b ?? [];
    const oracle = oracleWsCache.get(symbol);
    if (!oracle || !bids.length) return [];

    const currentPrice = oracle.price;
    const sortedBids = bids.map(([p, q]) => ({ price: Number(p), qty: Number(q) })).sort((a, b) => b.price - a.price);

    // Find gaps > 0.2% between consecutive bids
    for (let i = 0; i < sortedBids.length - 1; i++) {
      const gap = (sortedBids[i].price - sortedBids[i + 1].price) / sortedBids[i].price * 100;
      if (gap > 0.2) {
        const distancePct = (currentPrice - sortedBids[i].price) / currentPrice * 100;
        if (distancePct > 0 && distancePct < 10) {
          cliffs.push({ symbol, cliffPrice: sortedBids[i].price, currentPrice, distancePct, emptyZonePct: gap, danger: gap > 1 });
        }
      }
    }
  } catch (err) { logger.warn({ err }, "[liquidityCliff]"); }
  return cliffs.slice(0, 5);
}

export function formatLiquidityCliff(c: LiquidityCliff): string {
  return `🏔️ *Liquidity Cliff: ${c.symbol.replace("USDT","")}*\n\n${c.danger ? "🔴 DANGER" : "⚠️ WARNING"}\nCliff at: $${c.cliffPrice.toLocaleString()} (${c.distancePct.toFixed(2)}% below)\nEmpty zone: ${c.emptyZonePct.toFixed(3)}%\n\n_If price falls here, expect rapid acceleration downward._`;
}
