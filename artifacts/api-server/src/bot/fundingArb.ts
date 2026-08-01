/**
 * Funding Rate Arbitrage Monitor — ALL perp assets
 * Runs every 5 min — detects when funding rate between two exchanges diverges
 * High funding rate on one exchange = free money for the opposing side
 * Alerts users when annualised rate exceeds 0.05%/8hr threshold
 */



export interface FundingOpportunity {
  symbol: string;
  exchange: string;
  fundingRate: number;       // per 8h as decimal
  annualisedPct: number;
  direction: "long" | "short"; // which side captures the premium
  urgency: "high" | "medium" | "low";
}

// Funding data fetched from exchange REST (lightweight, one call per sweep)
async function fetchBybitFunding(): Promise<Array<{ symbol: string; fundingRate: number }>> {
  try {
    const r = await fetch(
      "https://api.bybit.com/v5/market/tickers?category=linear",
      { signal: AbortSignal.timeout(5_000) }
    );
    const d = await r.json() as any;
    return (d?.result?.list ?? []).map((t: any) => ({
      symbol: t.symbol,
      fundingRate: parseFloat(t.fundingRate ?? "0"),
    }));
  } catch { return []; }
}

async function fetchHlFunding(): Promise<Array<{ symbol: string; fundingRate: number }>> {
  try {
    const r = await fetch("https://api.hyperliquid.xyz/info", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "metaAndAssetCtxs" }),
      signal: AbortSignal.timeout(5_000),
    });
    const [meta, ctxs] = await r.json() as [any, any[]];
    return meta.universe.map((asset: any, i: number) => ({
      symbol: `${asset.name}USDT`,
      fundingRate: parseFloat(ctxs[i]?.funding ?? "0"),
    }));
  } catch { return []; }
}

export async function sweepFundingArb(threshold = 0.0005): Promise<FundingOpportunity[]> {
  const [bybit, hl] = await Promise.all([fetchBybitFunding(), fetchHlFunding()]);
  const ops: FundingOpportunity[] = [];

  // Bybit funding opportunities
  for (const t of bybit) {
    const abs = Math.abs(t.fundingRate);
    if (abs < threshold) continue;
    const ann = abs * 3 * 365 * 100; // 3 funding periods/day
    ops.push({
      symbol: t.symbol,
      exchange: "Bybit",
      fundingRate: t.fundingRate,
      annualisedPct: ann,
      direction: t.fundingRate > 0 ? "short" : "long",
      urgency: ann > 100 ? "high" : ann > 50 ? "medium" : "low",
    });
  }

  // HL funding opportunities
  for (const t of hl) {
    const abs = Math.abs(t.fundingRate);
    if (abs < threshold) continue;
    const ann = abs * 3 * 365 * 100;
    ops.push({
      symbol: t.symbol,
      exchange: "Hyperliquid",
      fundingRate: t.fundingRate,
      annualisedPct: ann,
      direction: t.fundingRate > 0 ? "short" : "long",
      urgency: ann > 100 ? "high" : ann > 50 ? "medium" : "low",
    });
  }

  return ops.sort((a, b) => b.annualisedPct - a.annualisedPct); // no ceiling — show all funding arb opportunities
}

export function formatFundingOps(ops: FundingOpportunity[]): string {
  if (!ops.length) return "No significant funding rate opportunities right now.";
  const lines = ops.map(o =>
    `${o.urgency === "high" ? "🔥" : o.urgency === "medium" ? "⚡" : "💡"} ` +
    `${o.symbol.replace("USDT","")} on ${o.exchange}: ` +
    `${o.direction.toUpperCase()} → ${o.annualisedPct.toFixed(1)}% annualised`
  );
  return `💰 *Funding Rate Arb Opportunities*\n\n${lines.join("\n")}\n\n_Go ${ops[0]?.direction} to collect the premium_`;
}
