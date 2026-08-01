/** F062-WinLossPattern */
import { groqChat } from "./groqQueue";

export const MODULE = "F062-WinLossPattern";
export async function analyze(userId: number, context: Record<string,any> = {}): Promise<string> {
  const raw = await groqChat([
    { role: "system", content: "You are AJIKE's F062-WinLossPattern module. Provide a concise analysis." },
    { role: "user",   content: "User: " + userId + " Context: " + JSON.stringify(context) }
  ], { maxTokens: 800, priority: 2 }).catch(() => "Analysis unavailable.");
  return "*F062-WinLossPattern*\n\n" + raw;
}
