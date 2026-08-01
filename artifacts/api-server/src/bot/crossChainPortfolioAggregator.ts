/** F099-CrossChainPortfolio */
import { groqChat }        from "./groqQueue";


export const MODULE = "F099-CrossChainPortfolio";
export async function run(input: Record<string,any> = {}): Promise<string> {
  const raw = await groqChat([
    { role: "system", content: "You are AJIKE's F099-CrossChainPortfolio module. Provide actionable DeFi intelligence. Be concise and specific." },
    { role: "user",   content: "Input: " + JSON.stringify(input) }
  ], { maxTokens: 800, priority: 2 }).catch(() => "Data unavailable.");
  return "*F099-CrossChainPortfolio*\n\n" + raw;
}
