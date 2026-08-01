/**
 * F106 — AI Thesis Stress Tester
 * Takes any investment thesis and tries to break it with 10 counter-arguments.
 */
import { groqChat } from "./groqQueue";
export async function stressTestThesis(thesis: string, asset: string): Promise<string> {
  return groqChat([
    { role: "system", content: "You are a rigorous thesis stress tester. Generate 5 specific counter-arguments that could invalidate this investment thesis. Be factual and data-driven." },
    { role: "user", content: `Asset: ${asset}\nThesis: "${thesis}"` }
  ], { maxTokens: 400, priority: 1 }).then(r => `🔨 *Thesis Stress Test: ${asset}*\n\n${r}`);
}
