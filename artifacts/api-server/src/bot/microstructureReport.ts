/** F055-MicrostructureReport */
import { groqChat } from "./groqQueue";

export const MODULE = "F055-MicrostructureReport";
export async function analyze(userId: number, context: Record<string,any> = {}): Promise<string> {
  const raw = await groqChat([
    { role: "system", content: "You are AJIKE's F055-MicrostructureReport module. Provide a concise analysis." },
    { role: "user",   content: "User: " + userId + " Context: " + JSON.stringify(context) }
  ], { maxTokens: 800, priority: 2 }).catch(() => "Analysis unavailable.");
  return "*F055-MicrostructureReport*\n\n" + raw;
}
