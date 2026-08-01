/** F070-CommunitySentimentVote */
import { groqChat } from "./groqQueue";

export const MODULE = "F070-CommunitySentimentVote";
export async function run(context: Record<string,any> = {}): Promise<string> {
  const raw = await groqChat([
    { role: "system", content: "You are AJIKE's F070-CommunitySentimentVote module. Produce a brief, actionable output." },
    { role: "user",   content: JSON.stringify(context) }
  ], { maxTokens: 800, priority: 2 }).catch(() => "Output unavailable.");
  return "*F070-CommunitySentimentVote*\n\n" + raw;
}
