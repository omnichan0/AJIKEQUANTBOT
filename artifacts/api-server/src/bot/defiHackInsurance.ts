/** F087-DeFiHackInsurance */
import { groqChat }        from "./groqQueue";


export const MODULE = "F087-DeFiHackInsurance";
export async function run(input: Record<string,any> = {}): Promise<string> {
  const raw = await groqChat([
    { role: "system", content: "You are AJIKE's F087-DeFiHackInsurance module. Provide actionable DeFi intelligence. Be concise and specific." },
    { role: "user",   content: "Input: " + JSON.stringify(input) }
  ], { maxTokens: 800, priority: 2 }).catch(() => "Data unavailable.");
  return "*F087-DeFiHackInsurance*\n\n" + raw;
}
