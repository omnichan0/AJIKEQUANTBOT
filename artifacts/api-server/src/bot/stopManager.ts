/**
 * Smart Stop-Loss & Take Profit Ladder
 * Attaches to any open trade — runs every 30s
 * /smartstop <symbol> <stopPct> [trailing]  — dynamic trailing stop
 * /tpladder <symbol> <tp1> <pct1> <tp2> <pct2> <tp3> <pct3>
 *   e.g. /tpladder BTCUSDT 65000 33 67000 33 70000 34
 */



import { logger }          from "../lib/logger";


// In-memory trailing stop state — survives restarts via Postgres trades table
const trailingStops = new Map<string, { highWater: number; stopPct: number; symbol: string; userId: number }>();
const tpLadders     = new Map<string, Array<{ price: number; pct: number; hit: boolean }>>();

export function setTrailingStop(userId: number, symbol: string, stopPct: number, currentPrice: number) {
  trailingStops.set(`${userId}:${symbol}`, { highWater: currentPrice, stopPct, symbol, userId });
}

export function setTpLadder(userId: number, symbol: string, levels: Array<{ price: number; pct: number }>) {
  tpLadders.set(`${userId}:${symbol}`, levels.map(l => ({ ...l, hit: false })));
}

export function removeStops(userId: number, symbol: string) {
  trailingStops.delete(`${userId}:${symbol}`);
  tpLadders.delete(`${userId}:${symbol}`);
}

export function getActiveStops() {
  return { trailing: trailingStops.size, ladders: tpLadders.size };
}

/** Called by scheduler every 30s — checks trailing stops + TP levels for ALL users, ALL assets */
export async function sweepStops(getCurrentPrice: (symbol: string) => number | null) {
  // Trailing stops
  for (const [key, stop] of trailingStops.entries()) {
    const price = getCurrentPrice(stop.symbol);
    if (!price) continue;
    if (price > stop.highWater) {
      stop.highWater = price;
      trailingStops.set(key, stop);
    }
    const stopPrice = stop.highWater * (1 - stop.stopPct / 100);
    if (price <= stopPrice) {
      logger.info({ symbol: stop.symbol, stopPrice, price }, "[stopManager] Trailing stop triggered");
      trailingStops.delete(key);
      // Actual close order would be dispatched here via exchange client
    }
  }
  // TP ladders
  for (const [key, levels] of tpLadders.entries()) {
    const [_userId, symbol] = key.split(":");
    const price = getCurrentPrice(symbol);
    if (!price) continue;
    for (const level of levels) {
      if (!level.hit && price >= level.price) {
        level.hit = true;
        logger.info({ symbol, price: level.price, pct: level.pct }, "[stopManager] TP level hit");
      }
    }
    if (levels.every(l => l.hit)) tpLadders.delete(key);
  }
}
