/**
 * Feature 43 — Protocol Revenue Dashboard
 * Tracks REAL protocol revenue (fees earned) vs TVL for top 30 DeFi protocols.
 * Revenue up + price flat = undervalued = accumulation signal.
 * Revenue down + price up = overvalued = trim signal.
 * Data: DeFiLlama fees API (free).
 */

import { logger }   from "../lib/logger";

interface ProtocolRevenue {
  name: string; symbol: string;
  dailyFees: number; weeklyFees: number; monthlyFees: number;
  tvlUsd: number; priceUsd: number;
  peRatio: number;  // annualised fees / market cap proxy
  signal: "accumulate" | "trim" | "hold" | "watch";
  updatedAt: Date;
}

let revenueCache: ProtocolRevenue[] = [];

export async function fetchProtocolRevenues(): Promise<ProtocolRevenue[]> {
  try {
    const r = await fetch("https://api.llama.fi/overview/fees?excludeTotalDataChart=true&excludeTotalDataChartBreakdown=true&dataType=dailyFees", {
      signal: AbortSignal.timeout(8_000)
    });
    const d = await r.json() as any;
    const protocols = (d?.protocols ?? []).slice(0, 30);

    revenueCache = protocols.map((p: any): ProtocolRevenue => {
      const daily   = Number(p.total24h ?? 0);
      const weekly  = Number(p.total7d  ?? daily * 7);
      const monthly = Number(p.total30d ?? daily * 30);
      const annRevenue = monthly * 12;
      const tvl       = Number(p.tvl ?? p.totalAllTime ?? 0);
      // P/E proxy: if TVL approximates mktcap, P/E = mktcap / annRevenue
      const peRatio   = annRevenue > 0 ? tvl / annRevenue : 999;
      const signal: ProtocolRevenue["signal"] = daily > 1_000_000 && peRatio < 20 ? "accumulate" : peRatio > 100 ? "trim" : daily > 100_000 ? "watch" : "hold";
      return { name: p.name, symbol: p.displayName ?? p.name, dailyFees: daily, weeklyFees: weekly, monthlyFees: monthly, tvlUsd: tvl, priceUsd: 0, peRatio, signal, updatedAt: new Date() };
    });
    logger.info({ count: revenueCache.length }, "[protocolRevenue] Updated");
    return revenueCache;
  } catch (err) { logger.warn({ err }, "[protocolRevenue] Failed"); return []; }
}

export function getAccumulateSignals(): ProtocolRevenue[] {
  return revenueCache.filter(p => p.signal === "accumulate").sort((a,b) => b.dailyFees - a.dailyFees);
}

export function formatRevenueDashboard(top = 8): string {
  const sorted = revenueCache.sort((a,b) => b.dailyFees - a.dailyFees).slice(0, top);
  if (!sorted.length) return "Revenue data loading — use /protocol_revenue to fetch.";
  const lines = sorted.map((p, i) =>
    `${i+1}. *${p.name}*: $${(p.dailyFees/1000).toFixed(0)}K/day · P/E: ${p.peRatio === 999 ? "∞" : p.peRatio.toFixed(0)} · ${p.signal === "accumulate" ? "🟢 ACCUM" : p.signal === "trim" ? "🔴 TRIM" : "⚪ HOLD"}`
  );
  return `💰 *Protocol Revenue Dashboard*\n\n${lines.join("\n")}`;
}
