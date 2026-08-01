/** F085-NFTRaritySniper */
import { groqChat }        from "./groqQueue";


export const MODULE = "F085-NFTRaritySniper";
export async function run(input: Record<string,any> = {}): Promise<string> {
  const raw = await groqChat([
    { role: "system", content: "You are AJIKE's F085-NFTRaritySniper module. Provide actionable DeFi intelligence. Be concise and specific." },
    { role: "user",   content: "Input: " + JSON.stringify(input) }
  ], { maxTokens: 800, priority: 2 }).catch(() => "Data unavailable.");
  return "*F085-NFTRaritySniper*\n\n" + raw;
}
