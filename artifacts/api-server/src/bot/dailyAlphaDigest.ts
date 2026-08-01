/** F075-DailyAlphaDigest */
import { groqChat } from "./groqQueue";

export const MODULE = "F075-DailyAlphaDigest";
export async function run(context: Record<string,any> = {}): Promise<string> {
  const raw = await groqChat([
    { role: "system", content: "You are AJIKE's F075-DailyAlphaDigest module. Produce a brief, actionable output." },
    { role: "user",   content: JSON.stringify(context) }
  ], { maxTokens: 800, priority: 2 }).catch(() => "Output unavailable.");
  return "*F075-DailyAlphaDigest*\n\n" + raw;
}
