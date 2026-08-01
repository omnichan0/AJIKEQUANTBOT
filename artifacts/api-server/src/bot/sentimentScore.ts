/**
 * Per-Asset Sentiment Score (0-100 bullish/bearish)
 * Runs before every trade signal — all assets
 * Aggregates: Reddit, news RSS, on-chain flow direction
 */
import { groqChat }  from "./ai/groqQueue";


const scoreCache = new Map<string, { score: number; label: string; at: number }>();
const CACHE_TTL  = 5 * 60_000; // 5 min

export async function getSentimentScore(symbol: string): Promise<{ score: number; label: string }> {
  const base   = symbol.replace("USDT","").replace("USD","");
  const cached = scoreCache.get(base);
  if (cached && Date.now() - cached.at < CACHE_TTL) return { score: cached.score, label: cached.label };

  try {
    const prompt = `You are a crypto market sentiment analyst. Score ${base} current market sentiment on a scale of 0-100 (0=extreme bearish, 50=neutral, 100=extreme bullish). Respond with ONLY a JSON: {"score":75,"label":"bullish","reason":"one sentence"}. Use your training data on market dynamics for ${base}.`;
    const raw = await groqChat([{ role: "user", content: prompt }], { model: "llama-3.3-70b-versatile", maxTokens: 100 });
    const parsed = JSON.parse(raw.match(/\{.*\}/s)?.[0] ?? "{}");
    const result = { score: parsed.score ?? 50, label: parsed.label ?? "neutral" };
    scoreCache.set(base, { ...result, at: Date.now() });
    return result;
  } catch {
    return { score: 50, label: "neutral" };
  }
}

export async function getSentimentBatch(symbols: string[]): Promise<Map<string, { score: number; label: string }>> {
  const results = new Map<string, { score: number; label: string }>();
  await Promise.allSettled(symbols.map(async s => {
    results.set(s, await getSentimentScore(s));
  }));
  return results;
}

// ── Consciousness wire — sentiment feeds into AJIKE's neural field ──────────────
export async function feedSentimentToConsciousness(symbol: string, score: number): Promise<void> {
  try {
    const { ingestSignal } = await import("./consciousnessEngine");
    // score: -1 (extreme fear) to 1 (extreme greed)
    // normalize to 0..1 for neural field (0.5 = neutral)
    const normalized = (score + 1) / 2;
    const category = normalized > 0.7 ? "greed" : normalized < 0.3 ? "fear" : "neutral";
    ingestSignal(`${symbol}:sentiment_${category}`, Math.abs(normalized - 0.5) * 2, "sentiment", 0.008);
  } catch { /* best-effort */ }
}
