/** F098-ChainActivityIndex */
import { groqChat }        from "./groqQueue";


export const MODULE = "F098-ChainActivityIndex";
export async function run(input: Record<string,any> = {}): Promise<string> {
  const raw = await groqChat([
    { role: "system", content: "You are AJIKE's F098-ChainActivityIndex module. Provide actionable DeFi intelligence. Be concise and specific." },
    { role: "user",   content: "Input: " + JSON.stringify(input) }
  ], { maxTokens: 800, priority: 2 }).catch(() => "Data unavailable.");
  return "*F098-ChainActivityIndex*\n\n" + raw;
}
