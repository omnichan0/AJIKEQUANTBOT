/** F051-DrawdownDecomposer */
import { groqChat } from "./groqQueue";

export const MODULE = "F051-DrawdownDecomposer";
export async function analyze(userId: number, context: Record<string,any> = {}): Promise<string> {
  const raw = await groqChat([
    { role: "system", content: "You are AJIKE's F051-DrawdownDecomposer module. Provide a concise analysis." },
    { role: "user",   content: "User: " + userId + " Context: " + JSON.stringify(context) }
  ], { maxTokens: 800, priority: 2 }).catch(() => "Analysis unavailable.");
  return "*F051-DrawdownDecomposer*\n\n" + raw;
}
