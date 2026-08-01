/**
 * F102 — Adversarial Market Simulator
 * AI plays devil's advocate, tries to find every way the current thesis is wrong.
 * Forces traders to stress-test their conviction before sizing up.
 */
import { groqChat } from "./groqQueue";
export async function challengeThesis(thesis: string, asset: string): Promise<string> {
  const raw = await groqChat([
    { role: "system", content: "You are an adversarial analyst. Find 5 specific ways this trade thesis could be catastrophically wrong. Be brutal, specific, and data-driven." },
    { role: "user", content: `Asset: ${asset}\nThesis: "${thesis}"\n\nFind 5 ways this is wrong.` }
  ], { maxTokens: 400, priority: 1 });
  return `😈 *Adversarial Challenge: ${asset}*\n\n${raw}`;
}
