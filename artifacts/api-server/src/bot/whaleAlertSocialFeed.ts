/** F071-WhaleAlertFeed */
import { groqChat } from "./groqQueue";

export const MODULE = "F071-WhaleAlertFeed";
export async function run(context: Record<string,any> = {}): Promise<string> {
  const raw = await groqChat([
    { role: "system", content: "You are AJIKE's F071-WhaleAlertFeed module. Produce a brief, actionable output." },
    { role: "user",   content: JSON.stringify(context) }
  ], { maxTokens: 800, priority: 2 }).catch(() => "Output unavailable.");
  return "*F071-WhaleAlertFeed*\n\n" + raw;
}
