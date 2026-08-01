/** F056-SharpeRtDashboard */
import { groqChat } from "./groqQueue";

export const MODULE = "F056-SharpeRtDashboard";
export async function analyze(userId: number, context: Record<string,any> = {}): Promise<string> {
  const raw = await groqChat([
    { role: "system", content: "You are AJIKE's F056-SharpeRtDashboard module. Provide a concise analysis." },
    { role: "user",   content: "User: " + userId + " Context: " + JSON.stringify(context) }
  ], { maxTokens: 800, priority: 2 }).catch(() => "Analysis unavailable.");
  return "*F056-SharpeRtDashboard*\n\n" + raw;
}
