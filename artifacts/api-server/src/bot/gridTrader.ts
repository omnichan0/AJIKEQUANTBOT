/**
 * Feature N11 — Grid Trading Engine
 * Places buy orders at every N% below price, sell orders at every N% above.
 * Profit = bid-ask spread captured on every oscillation.
 * Best in sideways choppy markets. Auto-pauses if trend breaks out >5%.
 */


import { oracleWsCache }   from "./platforms/oracleFeedWs";

import { logger }          from "../lib/logger";

interface GridConfig {
  userId: number; symbol: string;
  centerPrice: number; gridSpacingPct: number; // e.g. 0.5 = 0.5%
  levels: number;                              // e.g. 10 = 5 above + 5 below
  sizePerGridUsdt: number;
  upperBound: number; lowerBound: number;
  isActive: boolean; ordersPlaced: number; profitUsdt: number;
}

const activeGrids = new Map<string, GridConfig>(); // userId_symbol → config

export function startGrid(
  userId: number, symbol: string, spacingPct: number, levels: number, sizePerGrid: number
): GridConfig {
  const oracle = oracleWsCache.get(symbol);
  if (!oracle) throw new Error("No live price — oracle feed not connected");

  const center = oracle.price;
  const key    = `${userId}_${symbol}`;
  const config: GridConfig = {
    userId, symbol, centerPrice: center,
    gridSpacingPct: spacingPct, levels,
    sizePerGridUsdt: sizePerGrid,
    upperBound: center * (1 + spacingPct / 100 * (levels / 2 + 1)),
    lowerBound: center * (1 - spacingPct / 100 * (levels / 2 + 1)),
    isActive: true, ordersPlaced: 0, profitUsdt: 0,
  };
  activeGrids.set(key, config);
  logger.info({ userId, symbol, center, spacingPct, levels }, "[gridTrader] Grid started");
  return config;
}

export function stopGrid(userId: number, symbol: string): void {
  activeGrids.delete(`${userId}_${symbol}`);
}

export function checkGridHits(symbol: string, price: number): Array<{ userId: number; side: "Buy" | "Sell"; gridPrice: number }> {
  const hits: Array<{ userId: number; side: "Buy" | "Sell"; gridPrice: number }> = [];
  for (const [_key, config] of activeGrids.entries()) {
    if (config.symbol !== symbol || !config.isActive) continue;
    if (price < config.lowerBound || price > config.upperBound) {
      config.isActive = false; // trend breakout — pause grid
      continue;
    }
    // Check if price crossed a grid level
    for (let i = 1; i <= config.levels / 2; i++) {
      const buyLevel  = config.centerPrice * (1 - config.gridSpacingPct / 100 * i);
      const sellLevel = config.centerPrice * (1 + config.gridSpacingPct / 100 * i);
      if (Math.abs(price - buyLevel) / buyLevel < 0.001)  hits.push({ userId: config.userId, side: "Buy",  gridPrice: buyLevel  });
      if (Math.abs(price - sellLevel) / sellLevel < 0.001) hits.push({ userId: config.userId, side: "Sell", gridPrice: sellLevel });
    }
  }
  return hits;
}

export function getActiveGrids(userId: number): GridConfig[] {
  return [...activeGrids.values()].filter(g => g.userId === userId);
}

export function formatGridStatus(g: GridConfig): string {
  return (
    `🔲 *Grid: ${g.symbol.replace("USDT","")}*\n\n` +
    `Center: $${g.centerPrice.toLocaleString()}\n` +
    `Spacing: ${g.gridSpacingPct}% · Levels: ${g.levels}\n` +
    `Range: $${g.lowerBound.toFixed(0)} → $${g.upperBound.toFixed(0)}\n` +
    `Orders placed: ${g.ordersPlaced} · Profit: $${g.profitUsdt.toFixed(2)}\n` +
    `Status: ${g.isActive ? "🟢 Active" : "🔴 Paused (breakout)"}`
  );
}
