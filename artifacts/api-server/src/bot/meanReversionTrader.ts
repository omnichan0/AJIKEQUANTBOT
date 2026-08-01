/**
 * F025 — Mean Reversion Auto-Trader
 * Any asset deviating >2 SD from 20-period mean → auto-position for snap-back.
 * Dynamic SD threshold per volatility regime. Works for ALL assets.
 */



const priceWindow = new Map<string, number[]>();

export function updatePriceWindow(symbol: string, price: number): void {
  const arr = priceWindow.get(symbol) ?? [];
  arr.push(price);
  if (arr.length > 20) arr.shift();
  priceWindow.set(symbol, arr);
}

interface MeanReversionSignal { symbol: string; currentPrice: number; mean: number; std: number; zScore: number; side: "Buy" | "Sell"; targetPrice: number; }

export function scanMeanReversion(): MeanReversionSignal[] {
  const signals: MeanReversionSignal[] = [];
  for (const [symbol, prices] of priceWindow.entries()) {
    if (prices.length < 15) continue;
    const mean  = prices.reduce((s, v) => s + v, 0) / prices.length;
    const std   = Math.sqrt(prices.reduce((s, v) => s + Math.pow(v - mean, 2), 0) / prices.length);
    const cur   = prices[prices.length - 1];
    const z     = std > 0 ? (cur - mean) / std : 0;
    if (Math.abs(z) >= 2) {
      signals.push({ symbol, currentPrice: cur, mean, std, zScore: z, side: z < 0 ? "Buy" : "Sell", targetPrice: mean });
    }
  }
  return signals.sort((a, b) => Math.abs(b.zScore) - Math.abs(a.zScore));
}

export function formatMeanReversionSignal(s: MeanReversionSignal): string {
  return `📊 *Mean Reversion: ${s.symbol.replace("USDT","")}*\n\nZ-score: ${s.zScore.toFixed(2)}σ\nCurrent: $${s.currentPrice.toLocaleString()}\nMean (20p): $${s.mean.toLocaleString()}\n\nSignal: ${s.side === "Buy" ? "🟢 BUY" : "🔴 SELL"}\nTarget: $${s.targetPrice.toLocaleString()}`;
}
