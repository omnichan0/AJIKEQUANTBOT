/**
 * Feature N07 — AI Thesis Generator
 * Every morning AJIKE writes a full investment thesis for each user's top 3 assets.
 * 5-part structure: Market Structure → Catalysts → Risk Factors → Entry Zones → Verdict.
 * Personalised to each user's holdings and risk tier.
 */
import { groqChat }  from "./groqQueue";

import { oracleWsCache } from "./platforms/oracleFeedWs";

export async function generateAssetThesis(
  symbol: string, userRisk: "conservative" | "moderate" | "aggressive" = "moderate"
): Promise<string> {
  const price  = oracleWsCache.get(symbol)?.price ?? 0;
  const thesis = await groqChat([
    { role: "system", content: "You are AJIKE, a quant analyst writing a structured investment thesis. Be specific, data-driven, and direct." },
    { role: "user",   content:
        `Write a detailed investment thesis for ${symbol.replace("USDT","")} (current price: $${price.toLocaleString()}).\n` +
        `Risk profile: ${userRisk}.\n\n` +
        `Structure your response EXACTLY as:\n` +
        `MARKET STRUCTURE: [2-3 sentences on current regime]\n` +
        `CATALYSTS: [3 specific upcoming catalysts with dates if known]\n` +
        `RISK FACTORS: [3 specific risks with probabilities]\n` +
        `ENTRY ZONES: [2 specific price levels with reasoning]\n` +
        `VERDICT: [BUY / ACCUMULATE / WAIT / AVOID with one sentence reason]`
    }
  ], { maxTokens: 700, priority: 2 });
  return `📝 *${symbol.replace("USDT","")} Investment Thesis*\n\n${thesis}`;
}
