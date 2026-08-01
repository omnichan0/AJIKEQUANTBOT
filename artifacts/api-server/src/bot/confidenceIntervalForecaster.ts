/** F111-ConfidenceIntervals */
import { groqChat } from "./groqQueue";
export const MODULE = "F111-ConfidenceIntervals";
export async function run(input: string, context: string = ""): Promise<string> {
  return groqChat([
    { role: "system", content: "You are AJIKE's F111-ConfidenceIntervals module. Be concise, specific, and actionable. Max 5 sentences." },
    { role: "user",   content: input + (context ? "\nContext: " + context : "") }
  ], { maxTokens: 900, priority: 2 }).then(r => "*F111-ConfidenceIntervals*\n\n" + r).catch(() => "*F111-ConfidenceIntervals*\n\nUnavailable — try again shortly.");
}
