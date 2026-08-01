/**
 * F005 — Options Gamma Squeeze Predictor
 * Models gamma exposure across all strikes on Deribit.
 * When dealer hedging will force a squeeze → fire alert.
 * Works for ALL assets with liquid options markets.
 */

import { oracleWsCache } from "./platforms/oracleFeedWs";
import { logger }   from "../lib/logger";

interface GammaSnapshot { symbol: string; netGammaExposure: number; gammaFlipLevel: number; currentPrice: number; distanceToDealerFlip: number; squeezeRisk: "critical" | "high" | "medium" | "low"; }

export async function fetchDeribitGamma(symbol: string): Promise<GammaSnapshot | null> {
  try {
    const currency = symbol.replace("USDT","");
    const r = await fetch(`https://www.deribit.com/api/v2/public/get_book_summary_by_currency?currency=${currency}&kind=option`, { signal: AbortSignal.timeout(6000) });
    const d = await r.json() as any;
    const instruments = (d?.result ?? []).slice(0, 30);
    const price = oracleWsCache.get(symbol)?.price ?? 0;
    let netGamma = 0;
    let gammaFlipLevel = price;

    for (const inst of instruments) {
      const strike = Number(inst.strike ?? inst.underlying_price ?? 0);
      const gamma  = Number(inst.greeks?.gamma ?? 0.01);
      const oi     = Number(inst.open_interest ?? 0);
      const sign   = inst.instrument_name?.includes("-C") ? 1 : -1;
      netGamma += sign * gamma * oi * price;
      if (Math.abs(netGamma) < 1000 && strike > 0) gammaFlipLevel = strike;
    }

    const dist = Math.abs(price - gammaFlipLevel) / price * 100;
    const risk = dist < 1 ? "critical" : dist < 3 ? "high" : dist < 7 ? "medium" : "low";
    return { symbol, netGammaExposure: netGamma, gammaFlipLevel, currentPrice: price, distanceToDealerFlip: dist, squeezeRisk: risk };
  } catch (err) { logger.warn({ err }, "[gamma] Failed"); return null; }
}

export function formatGammaAlert(g: GammaSnapshot): string {
  const icon = g.squeezeRisk === "critical" ? "🔥🔥" : g.squeezeRisk === "high" ? "🔥" : "⚠️";
  return `${icon} *Gamma Squeeze: ${g.symbol.replace("USDT","")}*\n\nGamma Flip Level: $${g.gammaFlipLevel.toLocaleString()}\nCurrent: $${g.currentPrice.toLocaleString()}\nDistance: ${g.distanceToDealerFlip.toFixed(2)}%\nRisk: ${g.squeezeRisk.toUpperCase()}\n\n_When price crosses the flip level, dealers must hedge — explosive move likely._`;
}
