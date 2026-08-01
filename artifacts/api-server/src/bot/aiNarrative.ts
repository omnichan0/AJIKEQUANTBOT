/**
 * Feature N09 — AI Narrative Engine
 * Detects dominant market narrative shifts in real time.
 * "Last week: BTC ETF inflows. This week: Rate cut fears dominating."
 * Narrative = what the market is actually trading on right now.
 * Changes narrative signal = position strategy must shift.
 */
import { groqChat } from "./groqQueue";
import { logger }   from "../lib/logger";

interface Narrative { title: string; description: string; assets: string[]; bias: "bullish" | "bearish" | "neutral"; detectedAt: Date; }
let currentNarrative: Narrative | null = null;
const narrativeHistory: Narrative[] = [];

export async function detectCurrentNarrative(recentHeadlines: string[]): Promise<Narrative | null> {
  if (!recentHeadlines.length) return null;
  try {
    const raw = await groqChat([
      { role: "system", content: "You are a market narrative analyst. Identify the single most dominant macro theme driving crypto markets right now." },
      { role: "user",   content:
          `Recent headlines:\n${recentHeadlines.slice(0, 10).map((h,i) => `${i+1}. ${h}`).join("\n")}\n\n` +
          `Identify the dominant narrative. Return JSON: { "title": "ETF Flow Dominance", "description": "2-3 sentence explanation", "assets": ["BTC","ETH"], "bias": "bullish"|"bearish"|"neutral" }`
      }
    ], { maxTokens: 1000, priority: 2 });

    const match = raw.match(/\{[\s\S]*?\}/);
    if (!match) return null;
    const parsed = JSON.parse(match[0]);
    const narrative: Narrative = { ...parsed, detectedAt: new Date() };

    // Detect narrative shift
    if (currentNarrative && currentNarrative.title !== narrative.title) {
      logger.info({ old: currentNarrative.title, new: narrative.title }, "[aiNarrative] Narrative shift detected");
      narrativeHistory.unshift(currentNarrative);
    }
    currentNarrative = narrative;
    return narrative;
  } catch { return null; }
}

export function getCurrentNarrative(): Narrative | null { return currentNarrative; }

export function formatNarrative(n: Narrative): string {
  return (
    `📰 *Market Narrative: ${n.title}*\n\n${n.description}\n\n` +
    `Bias: ${n.bias.toUpperCase()} · Assets in focus: ${n.assets.join(", ")}\n` +
    `${narrativeHistory.length > 0 ? `\nPrev narrative: ${narrativeHistory[0]?.title}` : ""}`
  );
}
