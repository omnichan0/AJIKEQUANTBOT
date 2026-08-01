/** F089-GasWarsDetector */
import { groqChat }        from "./groqQueue";


export const MODULE = "F089-GasWarsDetector";
export async function run(input: Record<string,any> = {}): Promise<string> {
  const raw = await groqChat([
    { role: "system", content: "You are AJIKE's F089-GasWarsDetector module. Provide actionable DeFi intelligence. Be concise and specific." },
    { role: "user",   content: "Input: " + JSON.stringify(input) }
  ], { maxTokens: 800, priority: 2 }).catch(() => "Data unavailable.");
  return "*F089-GasWarsDetector*\n\n" + raw;
}
