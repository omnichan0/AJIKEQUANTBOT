/**
 * F020 — AI Regime Classifier (8 regimes)
 * Classifies current market into: trending/ranging/volatile/quiet × bull/bear.
 * Plus: accumulation, distribution.
 * Used by other modules to adjust strategy behavior.
 */
import { groqChat }      from "./groqQueue";
import { oracleWsCache } from "./platforms/oracleFeedWs";


export type MarketRegimeType = "bull_trending" | "bear_trending" | "bull_ranging" | "bear_ranging" | "volatile_bull" | "volatile_bear" | "quiet_accumulation" | "distribution";

interface RegimeClassification { regime: MarketRegimeType; confidence: number; characteristics: string[]; recommendedStrategy: string; lastUpdated: Date; }

let currentRegime: RegimeClassification = { regime: "bull_ranging", confidence: 60, characteristics: [], recommendedStrategy: "Wait for breakout confirmation", lastUpdated: new Date() };

export async function classifyCurrentRegime(): Promise<RegimeClassification> {
  const btc = oracleWsCache.get("BTCUSDT");
  const eth = oracleWsCache.get("ETHUSDT");

  const raw = await groqChat([
    { role: "system", content: "Classify the current crypto market regime into exactly one of 8 types. Return JSON: { regime: 'bull_trending', confidence: 75, characteristics: ['...'], recommendedStrategy: '...' }" },
    { role: "user", content: `BTC: $${btc?.price?.toLocaleString() ?? 0}\nETH: $${eth?.price?.toLocaleString() ?? 0}\nClassify the current regime.` }
  ], { maxTokens: 800, priority: 1 });

  const match = raw.match(/\{[\s\S]*?\}/);
  if (match) {
    try {
      const parsed = JSON.parse(match[0]);
      currentRegime = { ...parsed, lastUpdated: new Date() };
    } catch {}
  }
  return currentRegime;
}

export function getCurrentRegime(): RegimeClassification { return currentRegime; }

export function formatRegimeClassification(r: RegimeClassification): string {
  const icons: Record<MarketRegimeType, string> = {
    bull_trending: "🟢📈", bear_trending: "🔴📉", bull_ranging: "🟡↔️",
    bear_ranging: "🟠↔️", volatile_bull: "⚡🟢", volatile_bear: "⚡🔴",
    quiet_accumulation: "💎🤫", distribution: "🏦📤",
  };
  return `🧭 *Market Regime*\n\n${icons[r.regime] ?? "❓"} *${r.regime.replace(/_/g," ").toUpperCase()}*\nConfidence: ${r.confidence}%\n\nStrategy: ${r.recommendedStrategy}\n\n${r.characteristics.slice(0,3).join(" · ")}`;
}
