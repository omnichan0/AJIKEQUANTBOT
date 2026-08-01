/**
 * F018 — AI Bubble Probability Meter
 * Per-asset bubble score 0-100 based on valuation, momentum, social, and positioning.
 * 0 = deep value, 100 = extreme bubble territory.
 */
import { groqChat }        from "./groqQueue";
import { oracleWsCache }   from "./platforms/oracleFeedWs";


interface BubbleScore { symbol: string; score: number; components: { valuation: number; momentum: number; social: number; positioning: number }; verdict: string; }

const bubbleCache = new Map<string, BubbleScore>();

export async function computeBubbleScore(symbol: string, socialSentiment = 50): Promise<BubbleScore> {
  const oracle = oracleWsCache.get(symbol);
  if (!oracle) return { symbol, score: 50, components: { valuation: 50, momentum: 50, social: 50, positioning: 50 }, verdict: "Insufficient data" };

  // Simple momentum score from price history
  const raw = await groqChat([
    { role: "system", content: "You are a bubble analyst. Score this asset's bubble probability. Return JSON: { valuation: 0-100, momentum: 0-100, social: 0-100, positioning: 0-100, verdict: 'brief explanation' }" },
    { role: "user", content: `Asset: ${symbol}\nCurrent price: $${oracle.price.toLocaleString()}\nSocial sentiment score: ${socialSentiment}/100\n\nScore the bubble probability for each component.` }
  ], { maxTokens: 800, priority: 2 });

  const match = raw.match(/\{[\s\S]*?\}/);
  let parsed = { valuation: 50, momentum: 50, social: socialSentiment, positioning: 50, verdict: "Moderate risk." };
  if (match) { try { parsed = { ...parsed, ...JSON.parse(match[0]) }; } catch {} }

  const score = Math.round((parsed.valuation + parsed.momentum + parsed.social + parsed.positioning) / 4);
  const result: BubbleScore = { symbol, score, components: { valuation: parsed.valuation, momentum: parsed.momentum, social: parsed.social, positioning: parsed.positioning }, verdict: parsed.verdict };
  bubbleCache.set(symbol, result);
  return result;
}

export function formatBubbleScore(b: BubbleScore): string {
  const icon = b.score >= 80 ? "🫧🫧" : b.score >= 60 ? "🫧" : b.score >= 40 ? "⚪" : "💎";
  return `${icon} *Bubble Meter: ${b.symbol.replace("USDT","")}*\n\nScore: *${b.score}/100*\n\nValuation: ${b.components.valuation}/100\nMomentum: ${b.components.momentum}/100\nSocial: ${b.components.social}/100\nPositioning: ${b.components.positioning}/100\n\n${b.verdict}`;
}
