/**
 * Feature 16 — Liquidity Zone Mapper
 * Maps liquidity voids and order clusters from Bybit orderbook snapshots.
 * Alerts users when price approaches a major liquidity pocket.
 * Liquidity zones = areas with dense limit orders = price magnets.
 */


interface LiquidityZone {
  price: number;
  side: "bid" | "ask";
  totalQty: number;
  strength: "weak" | "medium" | "strong";
  distancePct: number;
}

// Orderbook snapshot: [price, qty][]
export function mapLiquidityZones(
  bids: [number, number][],
  asks: [number, number][],
  currentPrice: number
): LiquidityZone[] {
  const zones: LiquidityZone[] = [];

  const processLevels = (levels: [number, number][], side: "bid" | "ask") => {
    // Find clusters where qty > 3x average
    const avgQty = levels.reduce((s, [, q]) => s + q, 0) / (levels.length || 1);
    for (const [price, qty] of levels) {
      if (qty < avgQty * 3) continue;
      const distancePct = Math.abs((price - currentPrice) / currentPrice * 100);
      const strength = qty > avgQty * 10 ? "strong" : qty > avgQty * 5 ? "medium" : "weak";
      zones.push({ price, side, totalQty: qty, strength, distancePct });
    }
  };

  processLevels(bids, "bid");
  processLevels(asks, "ask");

  return zones.sort((a, b) => a.distancePct - b.distancePct).slice(0, 10);
}

export function checkApproachingZone(
  zones: LiquidityZone[],
  _currentPrice: number,
  thresholdPct = 0.5
): LiquidityZone | null {
  return zones.find(z => z.distancePct <= thresholdPct && z.strength !== "weak") ?? null;
}

export function formatLiquidityMap(symbol: string, zones: LiquidityZone[], currentPrice: number): string {
  if (!zones.length) return `No significant liquidity zones found for ${symbol}.`;

  const lines = zones.slice(0, 8).map(z =>
    `${z.side === "bid" ? "🟢 BID" : "🔴 ASK"} $${z.price.toLocaleString()} ` +
    `(${z.distancePct.toFixed(2)}% away) — ${z.strength.toUpperCase()} zone`
  );

  const strongestBid = zones.find(z => z.side === "bid" && z.strength === "strong");
  const strongestAsk = zones.find(z => z.side === "ask" && z.strength === "strong");

  return (
    `🗺️ *Liquidity Map: ${symbol.replace("USDT","")}*\nCurrent: $${currentPrice.toLocaleString()}\n\n` +
    lines.join("\n") + "\n\n" +
    (strongestBid ? `🎯 Key support: $${strongestBid.price.toLocaleString()}\n` : "") +
    (strongestAsk ? `🎯 Key resistance: $${strongestAsk.price.toLocaleString()}` : "")
  );
}
