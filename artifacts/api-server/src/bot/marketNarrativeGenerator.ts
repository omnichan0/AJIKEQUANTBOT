/** F115-MarketNarrative */
import { groqChat } from "./groqQueue";
export const MODULE = "F115-MarketNarrative";
export async function run(input: string, context: string = ""): Promise<string> {
  return groqChat([
    { role: "system", content: "You are AJIKE's F115-MarketNarrative module. Be concise, specific, and actionable. Max 5 sentences." },
    { role: "user",   content: input + (context ? "\nContext: " + context : "") }
  ], { maxTokens: 900, priority: 2 }).then(r => "*F115-MarketNarrative*\n\n" + r).catch(() => "*F115-MarketNarrative*\n\nUnavailable — try again shortly.");
}
