/** F080-AIMentorMatch */
import { groqChat } from "./groqQueue";

export const MODULE = "F080-AIMentorMatch";
export async function run(context: Record<string,any> = {}): Promise<string> {
  const raw = await groqChat([
    { role: "system", content: "You are AJIKE's F080-AIMentorMatch module. Produce a brief, actionable output." },
    { role: "user",   content: JSON.stringify(context) }
  ], { maxTokens: 800, priority: 2 }).catch(() => "Output unavailable.");
  return "*F080-AIMentorMatch*\n\n" + raw;
}
