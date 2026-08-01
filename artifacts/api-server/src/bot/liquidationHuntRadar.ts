/**
 * F007 — Liquidation Hunt Radar
 * Detects when market makers are deliberately hunting stop clusters.
 * Pattern: rapid price spike to cluster level → instant reversal.
 * Works across ALL assets.
 */



const priceHistory = new Map<string, Array<{ price: number; ts: number }>>();
const huntAlerts: Array<{ symbol: string; direction: "up" | "down"; huntedLevel: number; detectedAt: Date; returnedPct: number }> = [];

export function recordTick(symbol: string, price: number): void {
  const arr = priceHistory.get(symbol) ?? [];
  arr.push({ price, ts: Date.now() });
  if (arr.length > 600) arr.shift(); // 10 min at 1 tick/s
  priceHistory.set(symbol, arr);
}

export function detectLiquidationHunt(symbol: string): typeof huntAlerts[0] | null {
  const history = priceHistory.get(symbol);
  if (!history || history.length < 60) return null;
  const now      = history[history.length - 1].price;
  const base30s  = history[history.length - 31].price;
  const peak     = Math.max(...history.slice(-30).map(h => h.price));
  const trough   = Math.min(...history.slice(-30).map(h => h.price));
  const upSpike  = (peak - base30s) / base30s * 100;
  const dnSpike  = (base30s - trough) / base30s * 100;
  const returned = Math.abs(now - base30s) / base30s * 100;

  // Hunt = spike >1% then return >80% within 30s
  if (upSpike > 1 && returned < upSpike * 0.3) {
    const alert = { symbol, direction: "up" as const, huntedLevel: peak, detectedAt: new Date(), returnedPct: upSpike };
    huntAlerts.unshift(alert);
    return alert;
  }
  if (dnSpike > 1 && returned < dnSpike * 0.3) {
    const alert = { symbol, direction: "down" as const, huntedLevel: trough, detectedAt: new Date(), returnedPct: dnSpike };
    huntAlerts.unshift(alert);
    return alert;
  }
  return null;
}

export function formatHuntAlert(a: typeof huntAlerts[0]): string {
  return `🎯 *Liquidation Hunt Detected: ${a.symbol.replace("USDT","")}*\n\nDirection: ${a.direction === "up" ? "🔴 Shorts hunted" : "🟢 Longs hunted"}\nHunted level: $${a.huntedLevel.toLocaleString()}\nSpike: ${a.returnedPct.toFixed(2)}%\n\n_Market maker stop-hunt — potential reversal entry._`;
}
