/** F061-CohortBenchmark */
import { groqChat } from "./groqQueue";

export const MODULE = "F061-CohortBenchmark";
export async function analyze(userId: number, context: Record<string,any> = {}): Promise<string> {
  const raw = await groqChat([
    { role: "system", content: "You are AJIKE's F061-CohortBenchmark module. Provide a concise analysis." },
    { role: "user",   content: "User: " + userId + " Context: " + JSON.stringify(context) }
  ], { maxTokens: 800, priority: 2 }).catch(() => "Analysis unavailable.");
  return "*F061-CohortBenchmark*\n\n" + raw;
}
