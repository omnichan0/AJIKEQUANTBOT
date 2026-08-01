/** F100-TokenVestingTracker */
import { groqChat }        from "./groqQueue";


export const MODULE = "F100-TokenVestingTracker";
export async function run(input: Record<string,any> = {}): Promise<string> {
  const raw = await groqChat([
    { role: "system", content: "You are AJIKE's F100-TokenVestingTracker module. Provide actionable DeFi intelligence. Be concise and specific." },
    { role: "user",   content: "Input: " + JSON.stringify(input) }
  ], { maxTokens: 800, priority: 2 }).catch(() => "Data unavailable.");
  return "*F100-TokenVestingTracker*\n\n" + raw;
}
