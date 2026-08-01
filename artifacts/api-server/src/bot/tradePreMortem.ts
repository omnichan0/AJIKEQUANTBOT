/**
 * F101 — AI Trade Pre-Mortem
 * Before any large trade, simulates what happens if it goes wrong.
 * Identifies top 3 failure modes with probability estimates.
 */
import { groqChat }      from "./groqQueue";
import { oracleWsCache } from "./platforms/oracleFeedWs";
export async function runPreMortem(symbol: string, side: string, sizeUsdt: number, entry: number, stop: number): Promise<string> {
  const oracle = oracleWsCache.get(symbol);
  const raw = await groqChat([
    { role: "system", content: "You are a risk manager running a pre-mortem analysis. Identify the 3 most likely ways this trade fails. Be specific and honest." },
    { role: "user", content: `Trade: ${side} ${symbol.replace("USDT","")} @ $${entry}\nSize: $${sizeUsdt}\nStop: $${stop}\nCurrent: $${oracle?.price ?? entry}\n\nWhat are the 3 most likely failure modes, each with probability estimate?` }
  ], { maxTokens: 1000, priority: 1 });
  return `🔍 *Pre-Mortem: ${symbol.replace("USDT","")} ${side}*\n\n${raw}`;
}
