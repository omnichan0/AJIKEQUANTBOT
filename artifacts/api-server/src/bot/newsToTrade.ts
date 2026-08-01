/**
 * Feature 17 — News-to-Trade Pipeline
 * Monitors major headlines, scores market impact, picks best asset to trade,
 * asks user for execution approval within 30 seconds.
 */
import { invokeWithFallback } from "./ai/persona";
import { SystemMessage, HumanMessage } from "./ai/persona";

import { logger }            from "../lib/logger";

const NEWS_SOURCES = [
  "https://feeds.feedburner.com/CoinDesk",
];

let lastHeadlineIds = new Set<string>();

async function fetchLatestHeadlines(): Promise<Array<{ id: string; title: string; currency?: string }>> {
  try {
    const r = await fetch(NEWS_SOURCES[0], { signal: AbortSignal.timeout(5_000) });
    const d = await r.json() as any;
    return (d.results ?? []).slice(0, 10).map((n: any) => ({
      id: String(n.id), title: n.title,
      currency: n.currencies?.[0]?.code,
    }));
  } catch { return []; }
}

export async function sweepNewsToTrade(
  notifyUser: (telegramId: number, msg: string) => Promise<void>,
  activeUserIds: number[],
  getUserTelegramId: (userId: number) => number,
): Promise<void> {
  const headlines = await fetchLatestHeadlines();
  const fresh     = headlines.filter(h => !lastHeadlineIds.has(h.id));
  if (!fresh.length) return;
  fresh.forEach(h => lastHeadlineIds.add(h.id));

  for (const headline of fresh.slice(0, 3)) {
    const impact = await invokeWithFallback([
      new SystemMessage("You are a crypto market impact analyst."),
      new HumanMessage(
        `Headline: "${headline.title}"\nAsset: ${headline.currency ?? "general crypto"}\n\n` +
        `Score market impact 0-100. Return ONLY JSON: { "score": 85, "direction": "bullish", "asset": "BTCUSDT", "reason": "one sentence" }`
      ),
    ], { model: "llama-3.3-70b-versatile", maxTokens: 600 }).catch(() => null);

    if (!impact) continue;
    const match = impact.match(/\{[\s\S]*?\}/);
    if (!match) continue;
    const parsed = JSON.parse(match[0]);
    if ((parsed.score ?? 0) < 70) continue; // only high-impact events

    const alert = (
      `📰 *High-Impact News*\n\n"${headline.title}"\n\n` +
      `Impact: ${parsed.score}/100 · ${parsed.direction?.toUpperCase()}\n` +
      `Asset: ${(parsed.asset ?? "BTC").replace("USDT","")}\n` +
      `Why: ${parsed.reason}\n\n` +
      `Reply /execute_news_trade ${parsed.asset} ${parsed.direction === "bullish" ? "Buy" : "Sell"} to act within 30s`
    );

    for (const uid of activeUserIds.slice(0, 50)) {
      try { await notifyUser(getUserTelegramId(uid), alert); } catch {}
    }
    logger.info({ headline: headline.title, score: parsed.score }, "[newsToTrade] Alert sent");
  }
}
