/** F077-StrategyWarRoom */
import { groqChat } from "./groqQueue";

export const MODULE = "F077-StrategyWarRoom";
export async function run(context: Record<string,any> = {}): Promise<string> {
  const raw = await groqChat([
    { role: "system", content: "You are AJIKE's F077-StrategyWarRoom module. Produce a brief, actionable output." },
    { role: "user",   content: JSON.stringify(context) }
  ], { maxTokens: 800, priority: 2 }).catch(() => "Output unavailable.");
  return "*F077-StrategyWarRoom*\n\n" + raw;
}
