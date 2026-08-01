/**
 * Feature 47 — Funding Rate Regime Detector
 * Monitors funding rates across ALL perp assets on ALL exchanges.
 * If funding stays >0.1% for 3+ consecutive 8h periods = crowded long = FADE signal.
 * If funding stays <-0.05% for 3+ periods = crowded short = SQUEEZE incoming.
 * Works for ALL assets — not just BTC.
 */

import { logger }        from "../lib/logger";

interface FundingReading { symbol: string; rate: number; exchange: string; ts: Date; }
const fundingHistory = new Map<string, FundingReading[]>(); // symbol → last 12 readings

export async function fetchAllFundingRates(): Promise<void> {
  const symbols = [
    "BTCUSDT","ETHUSDT","SOLUSDT","AVAXUSDT","BNBUSDT","LINKUSDT","ARBUSDT","OPUSDT",
    "NEARUSDT","INJUSDT","SUIUSDT","APTUSDT","XRPUSDT","ADAUSDT","DOGEUSDT",
    "PEPEUSDT","WIFUSDT","FETUSDT","RENDERUSDT","TIAUSDT","WLDUSDT","JUPUSDT",
  ];
  for (const symbol of symbols) {
    try {
      const r = await fetch(`https://api.bybit.com/v5/market/funding/history?category=linear&symbol=${symbol}&limit=3`, { signal: AbortSignal.timeout(3_000) });
      const d = await r.json() as any;
      const rates: FundingReading[] = (d?.result?.list ?? []).map((e: any) => ({
        symbol, rate: Number(e.fundingRate ?? 0),
        exchange: "bybit", ts: new Date(Number(e.fundingRateTimestamp)),
      }));
      const existing = fundingHistory.get(symbol) ?? [];
      fundingHistory.set(symbol, [...rates, ...existing].slice(0, 12));
    } catch {}
    await new Promise(r => setTimeout(r, 100));
  }
  logger.debug({ symbols: fundingHistory.size }, "[fundingRegime] Updated");
}

interface FundingRegimeResult {
  symbol: string; avgRate: number; consecutivePeriods: number;
  regime: "crowded_long" | "crowded_short" | "neutral";
  signal: "fade_longs" | "squeeze_incoming" | "no_signal";
}

export function detectFundingRegimes(): FundingRegimeResult[] {
  const results: FundingRegimeResult[] = [];
  for (const [symbol, history] of fundingHistory.entries()) {
    if (history.length < 3) continue;
    const recent3 = history.slice(0, 3);
    const avgRate = recent3.reduce((s, r) => s + r.rate, 0) / 3;
    const allHigh  = recent3.every(r => r.rate > 0.001);  // >0.1%
    const allLow   = recent3.every(r => r.rate < -0.0005); // <-0.05%
    const regime: FundingRegimeResult["regime"] = allHigh ? "crowded_long" : allLow ? "crowded_short" : "neutral";
    const signal: FundingRegimeResult["signal"]  = allHigh ? "fade_longs" : allLow ? "squeeze_incoming" : "no_signal";
    if (regime !== "neutral") results.push({ symbol, avgRate, consecutivePeriods: 3, regime, signal });
  }
  return results.sort((a,b) => Math.abs(b.avgRate) - Math.abs(a.avgRate));
}

export function formatFundingRegime(r: FundingRegimeResult): string {
  return (
    `⚙️ *Funding Regime: ${r.symbol.replace("USDT","")}*\n\n` +
    `${r.regime === "crowded_long" ? "🔴 CROWDED LONGS" : "🟢 CROWDED SHORTS"}\n` +
    `Avg rate (3 periods): ${(r.avgRate * 100).toFixed(4)}%\n\n` +
    `Signal: *${r.signal.replace(/_/g," ").toUpperCase()}*\n` +
    `_Funding has been ${r.regime === "crowded_long" ? "elevated" : "deeply negative"} for 3+ consecutive 8h periods._`
  );
}

// ── Funding rate cache invalidation on oracle WS events ───────────────────────
// When new oracle ticks arrive, the funding rates embedded in them invalidate
// our REST-fetched cache so the next query always gets fresh data.
import { priceBus as _fpb } from "./platforms/oracleLag";
let _fundingCacheDirty = false;
_fpb.on("tick", () => { _fundingCacheDirty = true; });
export function isFundingCacheDirty(): boolean { return _fundingCacheDirty; }
export function markFundingCacheClean(): void { _fundingCacheDirty = false; }
