/**
 * Feature N19 — Perpetual Basis Arbitrage
 * Monitors spread between perpetual future and spot price.
 * Perp premium > 0.5% = sell perp, buy spot → delta-neutral profit.
 * Perp discount > 0.3% = buy perp, sell spot → risk-free funding capture.
 * Monitors: Binance (via spot), Bybit perps, Hyperliquid.
 */
import { oracleWsCache }  from "./platforms/oracleFeedWs";


interface BasisArb {
  symbol: string; spotPrice: number; perpPrice: number;
  basis: number; basisPct: number; direction: "contango" | "backwardation" | "flat";
  opportunity: boolean; annualisedYieldPct: number;
}

const SYMBOLS = ["BTCUSDT","ETHUSDT","SOLUSDT","AVAXUSDT","BNBUSDT"];

export async function scanPerpBasis(): Promise<BasisArb[]> {
  const results: BasisArb[] = [];
  for (const symbol of SYMBOLS) {
    const oracle = oracleWsCache.get(symbol);
    if (!oracle) continue;

    try {
      // Get Bybit mark price (perp) via REST — fast, no auth needed
      const r = await fetch(
        `https://api.bybit.com/v5/market/tickers?category=linear&symbol=${symbol}`,
        { signal: AbortSignal.timeout(3_000) }
      );
      const d = await r.json() as any;
      const ticker = d?.result?.list?.[0];
      if (!ticker) continue;

      const perpPrice = Number(ticker.markPrice ?? ticker.lastPrice ?? 0);
      const spotPrice = oracle.price;
      const basis     = perpPrice - spotPrice;
      const basisPct  = (basis / spotPrice) * 100;

      results.push({
        symbol, spotPrice, perpPrice, basis, basisPct,
        direction: basisPct > 0.05 ? "contango" : basisPct < -0.05 ? "backwardation" : "flat",
        opportunity: Math.abs(basisPct) > 0.3,
        annualisedYieldPct: Math.abs(basisPct) * 365 * (24 / 8), // funding every 8h
      });
    } catch {}
  }
  return results.sort((a, b) => Math.abs(b.basisPct) - Math.abs(a.basisPct));
}

export function formatBasisArb(arb: BasisArb): string {
  const icon = arb.direction === "contango" ? "📈" : arb.direction === "backwardation" ? "📉" : "➡️";
  return (
    `⚖️ *Perp Basis: ${arb.symbol.replace("USDT","")}*\n\n` +
    `${icon} ${arb.direction.toUpperCase()}\n` +
    `Spot: $${arb.spotPrice.toLocaleString()} · Perp: $${arb.perpPrice.toLocaleString()}\n` +
    `Basis: ${arb.basisPct > 0 ? "+" : ""}${arb.basisPct.toFixed(3)}%\n` +
    `Est. annualised yield: ${arb.annualisedYieldPct.toFixed(1)}%\n\n` +
    `${arb.opportunity ? "🎯 *Arb opportunity — basis exceeds threshold*" : "_Below threshold_"}`
  );
}
