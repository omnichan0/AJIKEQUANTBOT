/** F090-YieldTaxOptimizer */
import { groqChat }        from "./groqQueue";


export const MODULE = "F090-YieldTaxOptimizer";
export async function run(input: Record<string,any> = {}): Promise<string> {
  const raw = await groqChat([
    { role: "system", content: "You are AJIKE's F090-YieldTaxOptimizer module. Provide actionable DeFi intelligence. Be concise and specific." },
    { role: "user",   content: "Input: " + JSON.stringify(input) }
  ], { maxTokens: 800, priority: 2 }).catch(() => "Data unavailable.");
  return "*F090-YieldTaxOptimizer*\n\n" + raw;
}
