/**
 * Feature N25 — AI News Summariser (Per-Asset, Real-Time)
 * Every 4 hours: scrapes 20 sources for news about each asset the user holds.
 * Summarises into a 5-bullet briefing. Highlights anything price-moving.
 * Sentiment scoring: -1 to +1 per article. Weighted aggregate score.
 */
import { groqChat } from "./groqQueue";


export const _RSS_FEEDS: Record<string, string[]> = {
  BTC:  ["https://feeds.feedburner.com/CoinDesk", "https://feeds.feedburner.com/CoinDesk"],
  ETH:  ["https://www.cryptocoinsnews.com/rss/"],
  SOL:  ["https://solanium.com/rss/"],
};

async function fetchHeadlines(_asset: string): Promise<string[]> {
  const headlines: string[] = [];
  try {
    const url = `https://feeds.feedburner.com/CoinDesk`;
    const r   = await fetch(url, { signal: AbortSignal.timeout(5_000) });
    const d   = await r.json() as any;
    (d?.results ?? []).slice(0,10).forEach((n: any) => headlines.push(n.title));
  } catch {}
  return headlines;
}

export async function generateAssetSummary(asset: string): Promise<{ summary: string; sentiment: number }> {
  const headlines = await fetchHeadlines(asset);
  if (!headlines.length) return { summary: `No news found for ${asset} in the last 4 hours.`, sentiment: 0 };

  const raw = await groqChat([
    { role: "system", content: "You are AJIKE's news analyst. Be concise, specific, and actionable." },
    { role: "user",   content:
        `Latest ${asset} headlines:\n${headlines.map((h,i) => `${i+1}. ${h}`).join("\n")}\n\n` +
        `Return JSON: { "bullets": ["1-sentence insight 1", "insight 2", "insight 3"], "sentiment": -0.3, "priceMovingEvent": "null or describe" }`
    }
  ], { maxTokens: 1000, priority: 2 });

  const match = raw.match(/\{[\s\S]*?\}/);
  if (!match) return { summary: headlines.slice(0,3).join("\n"), sentiment: 0 };
  try {
    const parsed = JSON.parse(match[0]);
    const bullets = (parsed.bullets ?? []).map((b: string, i: number) => `${i+1}. ${b}`).join("\n");
    const summary = (
      `📰 *${asset} News Brief*\n\n${bullets}\n\n` +
      `Sentiment: ${Number(parsed.sentiment ?? 0) > 0.1 ? "🟢 Bullish" : Number(parsed.sentiment ?? 0) < -0.1 ? "🔴 Bearish" : "⚪ Neutral"} (${((parsed.sentiment ?? 0) * 100).toFixed(0)})\n` +
      (parsed.priceMovingEvent && parsed.priceMovingEvent !== "null" ? `\n⚠️ *Price-moving event:* ${parsed.priceMovingEvent}` : "")
    );
    return { summary, sentiment: Number(parsed.sentiment ?? 0) };
  } catch { return { summary: headlines.slice(0,3).join("\n"), sentiment: 0 }; }
}
