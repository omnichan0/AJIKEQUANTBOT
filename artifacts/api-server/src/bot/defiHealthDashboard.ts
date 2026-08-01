/** F096-DeFiHealthDashboard */
import { groqChat }        from "./groqQueue";


export const MODULE = "F096-DeFiHealthDashboard";
export async function run(input: Record<string,any> = {}): Promise<string> {
  const raw = await groqChat([
    { role: "system", content: "You are AJIKE's F096-DeFiHealthDashboard module. Provide actionable DeFi intelligence. Be concise and specific." },
    { role: "user",   content: "Input: " + JSON.stringify(input) }
  ], { maxTokens: 800, priority: 2 }).catch(() => "Data unavailable.");
  return "*F096-DeFiHealthDashboard*\n\n" + raw;
}
