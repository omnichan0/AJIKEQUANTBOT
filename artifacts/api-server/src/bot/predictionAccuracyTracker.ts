/** F060-PredAccuracy */
import { groqChat } from "./groqQueue";

export const MODULE = "F060-PredAccuracy";
export async function analyze(userId: number, context: Record<string,any> = {}): Promise<string> {
  const raw = await groqChat([
    { role: "system", content: "You are AJIKE's F060-PredAccuracy module. Provide a concise analysis." },
    { role: "user",   content: "User: " + userId + " Context: " + JSON.stringify(context) }
  ], { maxTokens: 800, priority: 2 }).catch(() => "Analysis unavailable.");
  return "*F060-PredAccuracy*\n\n" + raw;
}
