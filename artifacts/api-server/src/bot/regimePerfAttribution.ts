/** F049-RegimePerfAttribution */
import { groqChat } from "./groqQueue";

export const MODULE = "F049-RegimePerfAttribution";
export async function analyze(userId: number, context: Record<string,any> = {}): Promise<string> {
  const raw = await groqChat([
    { role: "system", content: "You are AJIKE's F049-RegimePerfAttribution module. Provide a concise analysis." },
    { role: "user",   content: "User: " + userId + " Context: " + JSON.stringify(context) }
  ], { maxTokens: 800, priority: 2 }).catch(() => "Analysis unavailable.");
  return "*F049-RegimePerfAttribution*\n\n" + raw;
}
