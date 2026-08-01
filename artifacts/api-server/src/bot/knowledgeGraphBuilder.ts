/** F118-KnowledgeGraph */
import { groqChat } from "./groqQueue";
export const MODULE = "F118-KnowledgeGraph";
export async function run(input: string, context: string = ""): Promise<string> {
  return groqChat([
    { role: "system", content: "You are AJIKE's F118-KnowledgeGraph module. Be concise, specific, and actionable. Max 5 sentences." },
    { role: "user",   content: input + (context ? "\nContext: " + context : "") }
  ], { maxTokens: 900, priority: 2 }).then(r => "*F118-KnowledgeGraph*\n\n" + r).catch(() => "*F118-KnowledgeGraph*\n\nUnavailable — try again shortly.");
}
