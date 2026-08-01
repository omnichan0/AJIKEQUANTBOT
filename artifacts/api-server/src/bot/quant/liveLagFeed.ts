/**
 * AJIKE LIVE LAG FEED
 * 
 * Broadcasts a real-time comparison frame showing:
 * - Bybit price (fastest source)
 * - Binance price (second source)
 * - Oracle prices (GMX, Hyperliquid, dYdX, Helix — the lagging targets)
 * - Lag in bps and milliseconds
 * - Visual direction indicator (who's leading, who's lagging)
 * 
 * This feeds the MiniApp WS so users can SEE the lag AJIKE exploits —
 * the gap between where Bybit/Binance already are and where oracles haven't caught up.
 * 
 * Frame structure (sent to MiniApp via WS):
 * {
 *   type: "lag_feed",
 *   symbols: [{
 *     symbol: "BTCUSDT",
 *     bybit: { price: 65100, ageMs: 50 },
 *     binance: { price: 65105, ageMs: 80 },
 *     oracle: { gmx: 65050, hyperliquid: 65080, dydx: 0, ageMs: 1200 },
 *     lagBps: { gmx: 76, hyperliquid: 30 },
 *     consensus: 65102,
 *     direction: "LONG",
 *     edgeBps: 76
 *   }]
 * }
 */
import { bybitPrices } from "../platforms/oracleLag";
import { binancePrices } from "../platforms/binanceFeed";
import { oracleWsCache } from "../platforms/oracleFeedWs";

export interface LagFrame {
  type: "lag_feed";
  ts: number;
  symbols: Array<{
    symbol: string;
    bybit: { price: number; ageMs: number };
    binance: { price: number; ageMs: number };
    oracle: Record<string, { price: number; ageMs: number }>;
    lagBps: Record<string, number>;
    consensus: number;
    direction: "LONG" | "SHORT" | "FLAT";
    edgeBps: number;
    dualConfirmed: boolean;
  }>;
}

const TOP_SYMBOLS = ["BTCUSDT", "ETHUSDT", "SOLUSDT", "BNBUSDT", "XRPUSDT", "DOGEUSDT"];

/**
 * Build a lag comparison frame from live data.
 * Called on every WS broadcast tick — the MiniApp renders this in real-time.
 */
export function buildLagFrame(): LagFrame {
  const now = Date.now();
  const symbols = TOP_SYMBOLS.map(symbol => {
    const bybit = bybitPrices.get(symbol);
    const binance = binancePrices.get(symbol);
    
    const bybitPrice = bybit?.price ?? 0;
    const binancePrice = binance?.price ?? 0;
    
    // Oracle prices from WS cache
    const oracle: Record<string, { price: number; ageMs: number }> = {};
    const oraclePrefixes = ["gmx:", "hyperliquid:", "dydx:", "helix:"];
    for (const prefix of oraclePrefixes) {
      const key = prefix + symbol;
      const entry = oracleWsCache.get(key);
      if (entry?.price) {
        const provider = prefix.slice(0, -1);
        oracle[provider] = { price: entry.price, ageMs: now - (entry.at ?? now) };
      }
    }
    
    // Consensus price (Bybit + Binance weighted)
    const consensus = bybitPrice > 0 && binancePrice > 0
      ? (bybitPrice * 0.5 + binancePrice * 0.5)
      : bybitPrice > 0 ? bybitPrice
      : binancePrice > 0 ? binancePrice : 0;
    
    // Lag in bps for each oracle
    const lagBps: Record<string, number> = {};
    for (const [provider, data] of Object.entries(oracle)) {
      if (data.price > 0 && consensus > 0) {
        lagBps[provider] = Math.abs(consensus - data.price) / consensus * 10000;
      }
    }
    
    // Best edge = max lag across oracles
    const edgeBps = Object.values(lagBps).length > 0
      ? Math.max(...Object.values(lagBps))
      : 0;
    
    // Direction: if consensus > oracle → oracle will catch up UP → LONG
    let direction: "LONG" | "SHORT" | "FLAT" = "FLAT";
    if (consensus > 0) {
      const oraclePrices = Object.values(oracle).map(o => o.price).filter(p => p > 0);
      if (oraclePrices.length > 0) {
        const avgOracle = oraclePrices.reduce((a, b) => a + b, 0) / oraclePrices.length;
        if (consensus > avgOracle * 1.0005) direction = "LONG";
        else if (consensus < avgOracle * 0.9995) direction = "SHORT";
      }
    }
    
    // Dual confirmation: both Bybit and Binance agree within 0.05%
    const dualConfirmed = bybitPrice > 0 && binancePrice > 0
      ? Math.abs(bybitPrice - binancePrice) / Math.max(bybitPrice, binancePrice) < 0.0005
      : false;
    
    return {
      symbol,
      bybit: { price: bybitPrice, ageMs: bybit ? now - bybit.at : 99999 },
      binance: { price: binancePrice, ageMs: binance ? now - binance.at : 99999 },
      oracle,
      lagBps,
      consensus,
      direction,
      edgeBps,
      dualConfirmed,
    };
  }).filter(s => s.bybit.price > 0 || s.binance.price > 0);
  
  return { type: "lag_feed", ts: now, symbols };
}

/**
 * Format lag frame for text display (Telegram/WhatsApp)
 */
export function formatLagFrame(frame: LagFrame): string {
  const lines = frame.symbols.map(s => {
    const bybitStr = s.bybit.price > 0 ? `$${s.bybit.price.toLocaleString()}` : "---";
    const binanceStr = s.binance.price > 0 ? `$${s.binance.price.toLocaleString()}` : "---";
    const edgeStr = s.edgeBps > 0 ? `${s.edgeBps.toFixed(1)} bps` : "none";
    const dirIcon = s.direction === "LONG" ? "UP" : s.direction === "SHORT" ? "DOWN" : "=";
    const dualStr = s.dualConfirmed ? "DUAL" : "SINGLE";
    return `${s.symbol.replace("USDT","").padEnd(6)} Bybit:${bybitStr.padEnd(12)} Binance:${binanceStr.padEnd(12)} Edge:${edgeStr.padEnd(10)} ${dirIcon} ${dualStr}`;
  });
  return [
    `AJIKE Live Lag Feed`,
    `${frame.symbols.length} symbols | ${new Date(frame.ts).toISOString().slice(11,19)}Z`,
    ``,
    ...lines,
  ].join("\n");
}
