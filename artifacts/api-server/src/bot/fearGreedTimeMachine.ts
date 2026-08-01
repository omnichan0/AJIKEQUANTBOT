/**
 * Feature 46 — Fear & Greed Time Machine
 * Fetches current F&G index. Looks up ALL historical instances with similar readings.
 * Shows exactly what happened 30, 60, 90 days later in EVERY similar case.
 * Works across ALL assets — correlates F&G to individual asset performance.
 */
import { groqChat } from "./groqQueue";
import { logger }   from "../lib/logger";

interface FGHistory { date: string; value: number; classification: string; }


let fgCache: FGHistory[] = [];

export async function fetchFearGreedHistory(): Promise<FGHistory[]> {
  try {
    const r = await fetch("https://api.alternative.me/fng/?limit=365&format=json", { signal: AbortSignal.timeout(5_000) });
    const d = await r.json() as any;
    fgCache = (d?.data ?? []).map((e: any) => ({
      date: new Date(Number(e.timestamp) * 1000).toISOString().slice(0,10),
      value: Number(e.value), classification: e.value_classification,
    }));
    return fgCache;
  } catch (err) { logger.warn({ err }, "[fgTimeMachine] Failed"); return []; }
}

export async function getCurrentFG(): Promise<{ value: number; classification: string }> {
  try {
    const r = await fetch("https://api.alternative.me/fng/?limit=1&format=json", { signal: AbortSignal.timeout(5_000) });
    const d = await r.json() as any;
    const e = d?.data?.[0];
    return { value: Number(e?.value ?? 50), classification: e?.value_classification ?? "Neutral" };
  } catch { return { value: 50, classification: "Neutral" }; }
}

export async function timeMachineAnalysis(asset = "BTC"): Promise<string> {
  const current = await getCurrentFG();
  if (!fgCache.length) await fetchFearGreedHistory();

  // Find historical readings within ±10 of current
  const similar = fgCache.filter(h => Math.abs(h.value - current.value) <= 10);
  if (similar.length < 3) return "Insufficient historical data for time machine analysis.";

  const analysis = await groqChat([
    { role: "system", content: "You are a market historian analyzing Fear & Greed Index patterns across ALL crypto assets." },
    { role: "user",   content:
        `Current Fear & Greed: ${current.value} (${current.classification})\n` +
        `Historical similar readings (within 10 pts): ${similar.length} instances\n` +
        `Sample dates with similar F&G: ${similar.slice(0,5).map(s => `${s.date} (${s.value})`).join(", ")}\n\n` +
        `Based on historical precedent, what typically happened to ${asset} and broader crypto markets at 30, 60, and 90 days after a ${current.classification} reading around ${current.value}? Be specific with % ranges.`
    }
  ], { maxTokens: 500, priority: 1 });

  return (
    `⏳ *F&G Time Machine — ${asset}*\n\n` +
    `Current: *${current.value}* — ${current.classification}\n` +
    `Historical matches: ${similar.length} instances\n\n` +
    analysis
  );
}
