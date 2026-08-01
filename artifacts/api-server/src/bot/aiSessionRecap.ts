/** F058-AISessionRecap */
import { groqChat } from "./groqQueue";

export const MODULE = "F058-AISessionRecap";
export async function analyze(userId: number, context: Record<string,any> = {}): Promise<string> {
  const raw = await groqChat([
    { role: "system", content: "You are AJIKE's F058-AISessionRecap module. Provide a concise analysis." },
    { role: "user",   content: "User: " + userId + " Context: " + JSON.stringify(context) }
  ], { maxTokens: 800, priority: 2 }).catch(() => "Analysis unavailable.");
  return "*F058-AISessionRecap*\n\n" + raw;
}
