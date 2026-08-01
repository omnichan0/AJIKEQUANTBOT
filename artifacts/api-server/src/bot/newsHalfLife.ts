/**
 * F019 — News Half-Life Detector
 * Measures how long market impact of a news event typically lasts.
 * "This catalyst has 4 more hours of price impact."
 */
import { groqChat } from "./groqQueue";


interface NewsEvent { headline: string; asset: string; publishedAt: Date; initialImpactPct: number; halfLifeHours: number; remainingImpactPct: number; expiresAt: Date; }

const activeEvents: NewsEvent[] = [];

export async function estimateNewsHalfLife(headline: string, asset: string): Promise<NewsEvent> {
  const raw = await groqChat([
    { role: "system", content: "You are a market microstructure expert. Estimate how long a news event's market impact lasts. Return JSON: { halfLifeHours: 4, initialImpactPct: 2.5, category: 'fundamental|technical|sentiment' }" },
    { role: "user", content: `News: "${headline}"\nAsset: ${asset}\nWhat is the typical half-life (in hours) of this type of news on price?` }
  ], { maxTokens: 100, priority: 2 });

  const match = raw.match(/\{[\s\S]*?\}/);
  let parsed = { halfLifeHours: 4, initialImpactPct: 1.5 };
  if (match) { try { parsed = { ...parsed, ...JSON.parse(match[0]) }; } catch {} }

  const now = new Date();
  const event: NewsEvent = {
    headline: headline.slice(0, 100), asset, publishedAt: now,
    initialImpactPct: parsed.initialImpactPct, halfLifeHours: parsed.halfLifeHours,
    remainingImpactPct: parsed.initialImpactPct,
    expiresAt: new Date(now.getTime() + parsed.halfLifeHours * 2 * 3600000),
  };
  activeEvents.unshift(event);
  if (activeEvents.length > 20) activeEvents.splice(20);
  return event;
}

export function updateNewsDecay(): void {
  const now = Date.now();
  for (const e of activeEvents) {
    const ageHours = (now - e.publishedAt.getTime()) / 3600000;
    e.remainingImpactPct = e.initialImpactPct * Math.pow(0.5, ageHours / e.halfLifeHours);
  }
}

export function getActiveNews(): NewsEvent[] { return activeEvents.filter(e => e.remainingImpactPct > 0.1); }

export function formatNewsHalfLife(e: NewsEvent): string {
  const hoursLeft = Math.max(0, (e.expiresAt.getTime() - Date.now()) / 3600000);
  return `⏰ *News Half-Life: ${e.asset.replace("USDT","")}*\n\n"${e.headline}"\n\nInitial impact: ${e.initialImpactPct.toFixed(1)}%\nRemaining: ${e.remainingImpactPct.toFixed(2)}%\nHalf-life: ${e.halfLifeHours}h\nExpires in: ~${hoursLeft.toFixed(1)}h`;
}
