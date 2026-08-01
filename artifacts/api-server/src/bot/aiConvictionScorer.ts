/**
 * F042-ConvictionScorer — Auto-generated module
 */
import { oracleWsCache } from "./platforms/oracleFeedWs";
import { groqChat }      from "./groqQueue";


export const MODULE_NAME = "F042-ConvictionScorer";

export async function analyze(symbol: string, params: Record<string,any> = {}): Promise<string> {
  const oracle = oracleWsCache.get(symbol);
  const price  = oracle?.price ?? 0;
  const raw = await groqChat([
    { role: "system", content: "You are AJIKE's F042-ConvictionScorer module. Give a brief signal or recommendation." },
    { role: "user",   content: "Asset: " + symbol + " @ $" + price + ". Params: " + JSON.stringify(params) }
  ], { maxTokens: 600, priority: 2 }).catch(() => "Analysis unavailable.");
  return "*F042-ConvictionScorer*\n" + symbol.replace("USDT","") + " @ $" + price.toLocaleString() + "\n\n" + raw;
}
