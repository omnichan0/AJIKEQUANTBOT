/**
 * F109 — AI Jargon Explainer
 * Any market term mentioned in news/alerts, AJIKE explains at user's level.
 */
import { groqChat } from "./groqQueue";
export async function explainJargon(term: string, userLevel: "beginner"|"intermediate"|"advanced" = "intermediate"): Promise<string> {
  return groqChat([
    { role: "system", content: `Explain the term in one short paragraph appropriate for a ${userLevel} trader. Use a concrete crypto example.` },
    { role: "user", content: `Explain: "${term}"` }
  ], { maxTokens: 600, priority: 2 }).then(r => `📚 *${term}*\n\n${r}`);
}
