/** F113-FamousTraderSimulator */
import { groqChat } from "./groqQueue";
export const MODULE = "F113-FamousTraderSimulator";
export async function run(input: string, context: string = ""): Promise<string> {
  return groqChat([
    { role: "system", content: "You are AJIKE's F113-FamousTraderSimulator module. Be concise, specific, and actionable. Max 5 sentences." },
    { role: "user",   content: input + (context ? "\nContext: " + context : "") }
  ], { maxTokens: 900, priority: 2 }).then(r => "*F113-FamousTraderSimulator*\n\n" + r).catch(() => "*F113-FamousTraderSimulator*\n\nUnavailable — try again shortly.");
}
