/**
 * Feature 15 — Orderflow Footprint Reader
 * Reads cumulative delta from Bybit tick data.
 * Detects institutional absorption vs distribution in real time.
 * Absorption = large buys absorbed at a level = bullish.
 * Distribution = large sells hitting bids = bearish.
 */



interface Tick { price: number; qty: number; side: "buy" | "sell"; timestamp: number; }
interface FootprintLevel { price: number; buyVolume: number; sellVolume: number; delta: number; absorption: boolean; distribution: boolean; }

const tickBuffer = new Map<string, Tick[]>(); // symbol → last 500 ticks

export function ingestTick(symbol: string, tick: Tick) {
  const buf = tickBuffer.get(symbol) ?? [];
  buf.push(tick);
  if (buf.length > 500) buf.shift();
  tickBuffer.set(symbol, buf);
}

export function buildFootprint(symbol: string, levels = 20): FootprintLevel[] {
  const ticks = tickBuffer.get(symbol);
  if (!ticks || ticks.length < 10) return [];

  // Group ticks into price levels (round to nearest 10)
  const levelMap = new Map<number, FootprintLevel>();
  for (const t of ticks) {
    const lvl = Math.round(t.price / 10) * 10;
    const existing = levelMap.get(lvl) ?? { price: lvl, buyVolume: 0, sellVolume: 0, delta: 0, absorption: false, distribution: false };
    if (t.side === "buy")  existing.buyVolume  += t.qty;
    else                   existing.sellVolume += t.qty;
    existing.delta = existing.buyVolume - existing.sellVolume;
    levelMap.set(lvl, existing);
  }

  // Identify absorption / distribution
  const sorted = [...levelMap.values()].sort((a, b) => b.price - a.price).slice(0, levels);
  const maxVol = Math.max(...sorted.map(l => l.buyVolume + l.sellVolume));
  for (const l of sorted) {
    const totalVol = l.buyVolume + l.sellVolume;
    if (totalVol > maxVol * 0.6) {
      l.absorption   = l.delta > 0; // heavy buying at a level = absorption
      l.distribution = l.delta < 0; // heavy selling at a level = distribution
    }
  }

  return sorted;
}

export function formatFootprintSignal(symbol: string): string {
  const footprint = buildFootprint(symbol, 10);
  if (!footprint.length) return `No tick data for ${symbol} yet.`;

  const absorbing    = footprint.filter(l => l.absorption).length;
  const distributing = footprint.filter(l => l.distribution).length;
  const totalDelta   = footprint.reduce((s, l) => s + l.delta, 0);

  const signal = totalDelta > 0 && absorbing > distributing
    ? "🟢 INSTITUTIONAL ABSORPTION — Buyers are absorbing supply aggressively"
    : totalDelta < 0 && distributing > absorbing
    ? "🔴 INSTITUTIONAL DISTRIBUTION — Smart money is offloading positions"
    : "⚪ NEUTRAL FLOW — No clear institutional footprint";

  return `👣 *Orderflow Footprint: ${symbol.replace("USDT","")}*\n\nCumulative Delta: ${totalDelta > 0 ? "+" : ""}${totalDelta.toFixed(0)}\nAbsorption levels: ${absorbing}\nDistribution levels: ${distributing}\n\n${signal}`;
}
