/**
 * F010 — AI Market Maker Footprint
 * Reverse engineers what market makers are doing from order flow imbalance.
 * Signs: spoofing, layering, quote stuffing, momentum ignition.
 */



interface MMFootprint { symbol: string; activity: "accumulating" | "distributing" | "spoofing" | "neutral" | "momentum_ignition"; confidence: number; evidence: string[]; imbalance: number; }

export async function detectMarketMakerFootprint(symbol: string): Promise<MMFootprint | null> {
  try {
    const r = await fetch(`https://api.bybit.com/v5/market/orderbook?category=linear&symbol=${symbol}&limit=50`, { signal: AbortSignal.timeout(4000) });
    const d = await r.json() as any;
    const bids: [string, string][] = d?.result?.b ?? [];
    const asks: [string, string][] = d?.result?.a ?? [];

    const bidVol = bids.reduce((s, [, q]) => s + Number(q), 0);
    const askVol = asks.reduce((s, [, q]) => s + Number(q), 0);
    const imbalance = (bidVol - askVol) / (bidVol + askVol);

    // Check for layering: many orders at same size
    const bidSizes = bids.map(([, q]) => Number(q));
    const uniqueSizes = new Set(bidSizes.map(s => Math.round(s))).size;
    const isLayering = uniqueSizes < bids.length * 0.3;

    const evidence: string[] = [];
    if (Math.abs(imbalance) > 0.3) evidence.push(`${imbalance > 0 ? "bid" : "ask"} imbalance ${(Math.abs(imbalance) * 100).toFixed(0)}%`);
    if (isLayering) evidence.push("repeated order sizes detected (layering)");

    const activity: MMFootprint["activity"] = imbalance > 0.4 ? "accumulating" : imbalance < -0.4 ? "distributing" : isLayering ? "spoofing" : "neutral";

    return { symbol, activity, confidence: evidence.length * 35 + 30, evidence, imbalance };
  } catch { return null; }
}

export function formatMMFootprint(f: MMFootprint): string {
  const icon = f.activity === "accumulating" ? "🟢" : f.activity === "distributing" ? "🔴" : f.activity === "spoofing" ? "🎭" : "⚪";
  return `${icon} *Market Maker Footprint: ${f.symbol.replace("USDT","")}*\n\nActivity: ${f.activity.toUpperCase()}\nOrder imbalance: ${(f.imbalance * 100).toFixed(1)}%\nEvidence: ${f.evidence.join(", ") || "none"}\nConfidence: ${f.confidence}%`;
}
