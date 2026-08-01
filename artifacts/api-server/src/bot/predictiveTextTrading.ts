/** F120-PredictiveText */
import { groqChat } from "./groqQueue";
export const MODULE = "F120-PredictiveText";
export async function run(input: string, context: string = ""): Promise<string> {
  return groqChat([
    { role: "system", content: "You are AJIKE's F120-PredictiveText module. Be concise, specific, and actionable. Max 5 sentences." },
    { role: "user",   content: input + (context ? "\nContext: " + context : "") }
  ], { maxTokens: 900, priority: 2 }).then(r => "*F120-PredictiveText*\n\n" + r).catch(() => "*F120-PredictiveText*\n\nUnavailable — try again shortly.");
}
