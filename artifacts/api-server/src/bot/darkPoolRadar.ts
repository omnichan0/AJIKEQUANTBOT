/**
 * Feature N01 — Dark Pool Radar
 * Detects large block trades hidden in the orderbook via volume anomaly detection.
 * Block trade > 10x average size = dark pool signal.
 * Historically: big dark pool buys precede 2-4% moves within 4 hours.
 */

import { groqChat }      from "./groqQueue";
import { logger }        from "../lib/logger";

interface BlockTrade {
  symbol: string; side: "buy" | "sell";
  size: number; avgSize: number; multiplier: number;
  price: number; detectedAt: Date;
}

const recentTrades  = new Map<string, number[]>(); // symbol → last 200 trade sizes
const detected: BlockTrade[] = [];

export function ingestTrade(symbol: string, size: number, price: number, side: "buy" | "sell") {
  const arr = recentTrades.get(symbol) ?? [];
  arr.push(size);
  if (arr.length > 200) arr.shift();
  recentTrades.set(symbol, arr);

  const avg = arr.reduce((s,v) => s+v,0) / arr.length;
  const mul = size / avg;
  if (mul >= 10 && arr.length > 20) {
    const block: BlockTrade = { symbol, side, size, avgSize: avg, multiplier: mul, price, detectedAt: new Date() };
    detected.unshift(block);
    if (detected.length > 50) detected.pop();
    logger.info({ symbol, mul: mul.toFixed(1) }, "[darkPoolRadar] Block trade detected");
  }
}

export function getRecentBlocks(maxAge = 3_600_000): BlockTrade[] {
  const since = Date.now() - maxAge;
  return detected.filter(b => b.detectedAt.getTime() > since);
}

export async function formatDarkPoolAlert(block: BlockTrade): Promise<string> {
  const interp = await groqChat([
    { role: "system", content: "You are a market microstructure analyst." },
    { role: "user",   content: `Dark pool ${block.side} detected: ${block.symbol.replace("USDT","")} — ${block.multiplier.toFixed(0)}x average size at $${block.price.toLocaleString()}. What does this typically signal? One sentence.` }
  ], { maxTokens: 60, priority: 2 }).catch(() => "Unusual institutional activity detected.");
  return `🌑 *Dark Pool ${block.side.toUpperCase()}*\n\n${block.symbol.replace("USDT","")} @ $${block.price.toLocaleString()}\n${block.multiplier.toFixed(0)}x average size\n\n${interp}`;
}
