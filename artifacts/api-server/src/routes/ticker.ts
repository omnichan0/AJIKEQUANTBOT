/**
 * Live price ticker — ALL assets from all connected brokers + oracle feeds
 * Pulls from oracleWsCache (Pyth/HL/dYdX) + Bybit REST as fallback
 * GET /api/ticker          → all symbols
 * GET /api/ticker/:symbol  → single symbol
 */
import { Router, type Request, type Response } from "express";
import { oracleWsCache } from "../bot/platforms/oracleFeedWs";
import { logger } from "../lib/logger";

const router = Router();

// Normalise cache key "pyth:BTCUSDT" → { symbol, price, source, at }
function getAllPrices() {
  const seen = new Map<string, { symbol: string; price: number; sources: string[]; at: number }>();

  for (const [key, val] of oracleWsCache.entries()) {
    const [source, symbol] = key.split(":");
    if (!symbol) continue;
    const existing = seen.get(symbol);
    if (!existing) {
      seen.set(symbol, { symbol, price: val.price, sources: [source], at: val.at });
    } else {
      // Average multi-source prices, track all sources
      existing.price  = (existing.price + val.price) / 2;
      existing.sources.push(source);
      if (val.at > existing.at) existing.at = val.at;
    }
  }

  return Array.from(seen.values())
    .sort((a, b) => a.symbol.localeCompare(b.symbol));
}

// GET /api/ticker — all live prices
router.get("/ticker", (_req: Request, res: Response) => {
  try {
    const prices = getAllPrices();
    res.json({
      count: prices.length,
      updatedAt: Date.now(),
      prices,
    });
  } catch (err) {
    logger.error({ err }, "[ticker] Failed to fetch prices");
    res.status(500).json({ error: "Failed to fetch prices" });
  }
});

// GET /api/ticker/:symbol — single symbol e.g. BTCUSDT
router.get("/ticker/:symbol", (req: Request, res: Response) => {
  const symbol = (Array.isArray(req.params.symbol) ? req.params.symbol[0] : req.params.symbol as string).toUpperCase();
  const prices = getAllPrices();
  const match  = prices.find(p => p.symbol === symbol || p.symbol === `${symbol}USDT`);
  if (!match) return res.status(404).json({ error: "Symbol not found", symbol });
  return res.json(match);
});

export default router;
