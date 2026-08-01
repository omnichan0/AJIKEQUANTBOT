/** F065-LiveBetaDashboard */
import { groqChat } from "./groqQueue";

export const MODULE = "F065-LiveBetaDashboard";
export async function analyze(userId: number, context: Record<string,any> = {}): Promise<string> {
  const raw = await groqChat([
    { role: "system", content: "You are AJIKE's F065-LiveBetaDashboard module. Provide a concise analysis." },
    { role: "user",   content: "User: " + userId + " Context: " + JSON.stringify(context) }
  ], { maxTokens: 800, priority: 2 }).catch(() => "Analysis unavailable.");
  return "*F065-LiveBetaDashboard*\n\n" + raw;
}
