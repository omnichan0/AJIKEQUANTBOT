/** F117-EarningsCallAnalyser */
import { groqChat } from "./groqQueue";
export const MODULE = "F117-EarningsCallAnalyser";
export async function run(input: string, context: string = ""): Promise<string> {
  return groqChat([
    { role: "system", content: "You are AJIKE's F117-EarningsCallAnalyser module. Be concise, specific, and actionable. Max 5 sentences." },
    { role: "user",   content: input + (context ? "\nContext: " + context : "") }
  ], { maxTokens: 900, priority: 2 }).then(r => "*F117-EarningsCallAnalyser*\n\n" + r).catch(() => "*F117-EarningsCallAnalyser*\n\nUnavailable — try again shortly.");
}
