/**
 * Feature N08 — Geopolitical Risk Scanner
 * Monitors GDELT global event database for geopolitical shocks.
 * War escalations, central bank emergency actions, country defaults.
 * Scores each event 0-100 for crypto market impact.
 * >70 = auto-reduce all open positions 20%, alert users.
 */
import { groqChat } from "./groqQueue";
import { logger }   from "../lib/logger";

interface GeoRisk { event: string; country: string; impact: number; recommendation: string; detectedAt: Date; }
const geoRiskCache: GeoRisk[] = [];

export async function scanGeopoliticalRisks(): Promise<GeoRisk[]> {
  try {
    // GDELT Project free API
    const r = await fetch(
      "https://api.gdeltproject.org/api/v2/doc/doc?query=war+sanctions+central+bank+default&mode=artlist&maxrecords=10&format=json",
      { signal: AbortSignal.timeout(8_000) }
    );
    const d = await r.json() as any;
    const articles = d?.articles ?? [];
    const risks: GeoRisk[] = [];

    for (const art of articles.slice(0, 5)) {
      const analysis = await groqChat([
        { role: "system", content: "You are a geopolitical risk analyst specialising in crypto market impact." },
        { role: "user",   content: `Headline: "${art.title}"\nScore crypto market impact 0-100 and give a one-sentence trading recommendation. Return JSON: { "impact": 75, "recommendation": "..." }` }
      ], { maxTokens: 80, priority: 2 }).catch(() => null);

      if (!analysis) continue;
      const match = analysis.match(/\{[\s\S]*?\}/);
      if (!match) continue;
      const parsed = JSON.parse(match[0]);
      risks.push({ event: art.title, country: art.domain ?? "global", impact: parsed.impact ?? 0, recommendation: parsed.recommendation ?? "", detectedAt: new Date() });
    }

    geoRiskCache.unshift(...risks.filter(r => r.impact >= 50));
    if (geoRiskCache.length > 30) geoRiskCache.splice(30);
    return risks;
  } catch (err) {
    logger.warn({ err }, "[geoScanner] Failed");
    return [];
  }
}

export function getHighImpactRisks(): GeoRisk[] {
  return geoRiskCache.filter(r => r.impact >= 70 && Date.now() - r.detectedAt.getTime() < 12 * 3_600_000);
}

export function formatGeoAlert(risk: GeoRisk): string {
  return (
    `🌍 *Geopolitical Risk Alert*\n\nImpact: ${risk.impact}/100 ${risk.impact >= 80 ? "🔴 CRITICAL" : "🟡 HIGH"}\n\n${risk.event}\n\n${risk.recommendation}`
  );
}
