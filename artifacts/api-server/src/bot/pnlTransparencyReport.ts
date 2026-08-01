/** F079-PnLTransparency */
import { groqChat } from "./groqQueue";

export const MODULE = "F079-PnLTransparency";
export async function run(context: Record<string,any> = {}): Promise<string> {
  const raw = await groqChat([
    { role: "system", content: "You are AJIKE's F079-PnLTransparency module. Produce a brief, actionable output." },
    { role: "user",   content: JSON.stringify(context) }
  ], { maxTokens: 800, priority: 2 }).catch(() => "Output unavailable.");
  return "*F079-PnLTransparency*\n\n" + raw;
}
