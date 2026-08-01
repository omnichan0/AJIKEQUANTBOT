/** F076-SignalVoting */
import { groqChat } from "./groqQueue";

export const MODULE = "F076-SignalVoting";
export async function run(context: Record<string,any> = {}): Promise<string> {
  const raw = await groqChat([
    { role: "system", content: "You are AJIKE's F076-SignalVoting module. Produce a brief, actionable output." },
    { role: "user",   content: JSON.stringify(context) }
  ], { maxTokens: 800, priority: 2 }).catch(() => "Output unavailable.");
  return "*F076-SignalVoting*\n\n" + raw;
}
