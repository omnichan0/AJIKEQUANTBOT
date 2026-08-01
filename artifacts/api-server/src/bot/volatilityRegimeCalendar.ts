/** F063-VolRegimeCalendar */
import { groqChat } from "./groqQueue";

export const MODULE = "F063-VolRegimeCalendar";
export async function analyze(userId: number, context: Record<string,any> = {}): Promise<string> {
  const raw = await groqChat([
    { role: "system", content: "You are AJIKE's F063-VolRegimeCalendar module. Provide a concise analysis." },
    { role: "user",   content: "User: " + userId + " Context: " + JSON.stringify(context) }
  ], { maxTokens: 800, priority: 2 }).catch(() => "Analysis unavailable.");
  return "*F063-VolRegimeCalendar*\n\n" + raw;
}
