/** F069-AccountabilityPartner */
import { groqChat } from "./groqQueue";

export const MODULE = "F069-AccountabilityPartner";
export async function run(context: Record<string,any> = {}): Promise<string> {
  const raw = await groqChat([
    { role: "system", content: "You are AJIKE's F069-AccountabilityPartner module. Produce a brief, actionable output." },
    { role: "user",   content: JSON.stringify(context) }
  ], { maxTokens: 800, priority: 2 }).catch(() => "Output unavailable.");
  return "*F069-AccountabilityPartner*\n\n" + raw;
}
