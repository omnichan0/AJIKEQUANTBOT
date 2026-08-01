/** F059-TradeAttribution */
import { groqChat } from "./groqQueue";

export const MODULE = "F059-TradeAttribution";
export async function analyze(userId: number, context: Record<string,any> = {}): Promise<string> {
  const raw = await groqChat([
    { role: "system", content: "You are AJIKE's F059-TradeAttribution module. Provide a concise analysis." },
    { role: "user",   content: "User: " + userId + " Context: " + JSON.stringify(context) }
  ], { maxTokens: 800, priority: 2 }).catch(() => "Analysis unavailable.");
  return "*F059-TradeAttribution*\n\n" + raw;
}
