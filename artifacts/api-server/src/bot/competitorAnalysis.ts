/**
 * F046 — AI Competitor Analysis
 * Tracks 3Commas, Pionex, Gunbot feature sets vs AJIKE.
 * Shows users where AJIKE outperforms and where it can improve.
 */
import { groqChat } from "./groqQueue";
export async function runCompetitorAnalysis(): Promise<string> {
  return groqChat([
    { role: "system", content: "You are AJIKE's product strategist. Compare AJIKE to 3Commas, Pionex, and Gunbot across: signals quality, multi-chain support, social sentiment, self-custody, AI capabilities, pricing." },
    { role: "user", content: "Generate a competitive analysis showing AJIKE's advantages. Be specific and honest about gaps." }
  ], { maxTokens: 400, priority: 2 });
}
export const COMPETITOR_SUMMARY = { "3Commas": "Grid/DCA bots, $24+/mo, no AI signals, no self-custody", "Pionex": "Free but limited, 16 basic bots, no on-chain", "Gunbot": "Complex setup, lifetime license, limited AI", "AJIKE": "AI-native, self-custody wallets, oracle-lag arb, 128+ features, sovereign" };
