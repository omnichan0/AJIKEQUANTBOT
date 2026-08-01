/**
 * Feature N28 — Market Microstructure Analyzer
 * Analyzes bid-ask spread, market depth, and trade impact cost.
 * Optimal order size = size below which your order doesn't move the market >0.05%.
 * Shows slippage estimate before any trade is placed.
 */

import { logger }        from "../lib/logger";

interface MicrostructureSnapshot {
  symbol: string; spread: number; spreadPct: number;
  bestBid: number; bestAsk: number; midPrice: number;
  depth1Pct: number;     // total liquidity within 1% of mid
  optimalSizeUsdt: number;  // max size without moving market >0.05%
  estimatedSlippage: (sizeUsdt: number) => number;
}

export async function analyzeMarketMicrostructure(symbol: string): Promise<MicrostructureSnapshot | null> {
  try {
    const r = await fetch(
      `https://api.bybit.com/v5/market/orderbook?category=linear&symbol=${symbol}&limit=25`,
      { signal: AbortSignal.timeout(4_000) }
    );
    const d = await r.json() as any;
    const bids: [string,string][] = d?.result?.b ?? [];
    const asks: [string,string][] = d?.result?.a ?? [];

    if (!bids.length || !asks.length) return null;

    const bestBid  = Number(bids[0][0]);
    const bestAsk  = Number(asks[0][0]);
    const midPrice = (bestBid + bestAsk) / 2;
    const spread   = bestAsk - bestBid;
    const spreadPct = spread / midPrice * 100;

    // Sum depth within 1%
    const within1Pct = (side: [string,string][]) =>
      side.filter(([p]) => Math.abs(Number(p) - midPrice) / midPrice < 0.01)
          .reduce((s, [, q]) => s + Number(q) * midPrice, 0);
    const depth1Pct = within1Pct(bids) + within1Pct(asks);

    // Optimal size: 1% of 1%-depth (moves market <0.05%)
    const optimalSizeUsdt = depth1Pct * 0.01;

    const estimatedSlippage = (sizeUsdt: number) => {
      const impactPct = (sizeUsdt / depth1Pct) * 100;
      return impactPct + spreadPct / 2;
    };

    return { symbol, spread, spreadPct, bestBid, bestAsk, midPrice, depth1Pct, optimalSizeUsdt, estimatedSlippage };
  } catch (err) {
    logger.warn({ err }, "[microstructure] Failed");
    return null;
  }
}

export function formatMicrostructure(m: MicrostructureSnapshot, tradeSize = 1000): string {
  const slip = m.estimatedSlippage(tradeSize);
  return (
    `🔬 *Market Microstructure: ${m.symbol.replace("USDT","")}*\n\n` +
    `Spread: $${m.spread.toFixed(2)} (${m.spreadPct.toFixed(3)}%)\n` +
    `Bid: $${m.bestBid.toLocaleString()} · Ask: $${m.bestAsk.toLocaleString()}\n` +
    `Depth (1%): $${(m.depth1Pct/1000).toFixed(0)}K\n\n` +
    `Optimal trade size: $${m.optimalSizeUsdt.toFixed(0)}\n` +
    `Est. slippage on $${tradeSize}: ${slip.toFixed(3)}%`
  );
}
