/**
 * F038-CrossPlatformRouter — Auto-generated module
 */
import { oracleWsCache } from "./platforms/oracleFeedWs";
import { groqChat }      from "./groqQueue";


export const MODULE_NAME = "F038-CrossPlatformRouter";

export async function analyze(symbol: string, params: Record<string,any> = {}): Promise<string> {
  const oracle = oracleWsCache.get(symbol);
  const price  = oracle?.price ?? 0;
  const raw = await groqChat([
    { role: "system", content: "You are AJIKE's F038-CrossPlatformRouter module. Give a brief signal or recommendation." },
    { role: "user",   content: "Asset: " + symbol + " @ $" + price + ". Params: " + JSON.stringify(params) }
  ], { maxTokens: 600, priority: 2 }).catch(() => "Analysis unavailable.");
  return "*F038-CrossPlatformRouter*\n" + symbol.replace("USDT","") + " @ $" + price.toLocaleString() + "\n\n" + raw;
}
