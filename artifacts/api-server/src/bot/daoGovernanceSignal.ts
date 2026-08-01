/** F086-DAOGovernanceSignal */
import { groqChat }        from "./groqQueue";


export const MODULE = "F086-DAOGovernanceSignal";
export async function run(input: Record<string,any> = {}): Promise<string> {
  const raw = await groqChat([
    { role: "system", content: "You are AJIKE's F086-DAOGovernanceSignal module. Provide actionable DeFi intelligence. Be concise and specific." },
    { role: "user",   content: "Input: " + JSON.stringify(input) }
  ], { maxTokens: 800, priority: 2 }).catch(() => "Data unavailable.");
  return "*F086-DAOGovernanceSignal*\n\n" + raw;
}
