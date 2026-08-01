/**
 * Feature 11 — Multi-Model Debate Engine
 * For high-stakes trade decisions, runs the thesis through
 * Llama 3.3 + Llama 4 Scout in parallel.
 * Only executes if BOTH models agree on direction.
 */
import { invokeWithFallback } from "./ai/persona";
import { SystemMessage, HumanMessage } from "./ai/persona";


export async function debateTrade(signal: {
  symbol: string; side: "Buy" | "Sell"; entryPrice: number;
  reasoning: string; rsi?: number; trend?: string;
}): Promise<{ agreed: boolean; finalVerdict: string; model1: string; model2: string }> {
  const prompt = (model: string) => (
    `You are ${model}, evaluating a trade for AJIKE.\n\n` +
    `Proposed: ${signal.side} ${signal.symbol} at $${signal.entryPrice}\n` +
    `RSI: ${signal.rsi ?? "N/A"}, Trend: ${signal.trend ?? "N/A"}\n` +
    `Reasoning: ${signal.reasoning}\n\n` +
    `Return ONLY JSON: { "verdict": "approve" | "reject", "reason": "one sentence" }`
  );

  const [v1, v2] = await Promise.allSettled([
    invokeWithFallback([new SystemMessage("Expert quant #1"), new HumanMessage(prompt("Llama-3.3"))], { model: "llama-3.3-70b-versatile", maxTokens: 120 }),
    invokeWithFallback([new SystemMessage("Expert quant #2"), new HumanMessage(prompt("Llama-4-Scout"))], { model: "meta-llama/llama-4-scout-17b-16e-instruct", maxTokens: 120 }),
  ]);

  const parse = (r: PromiseSettledResult<string>): { verdict: string; reason: string } => {
    if (r.status === "rejected") return { verdict: "reject", reason: "Model unavailable" };
    const m = r.value.match(/\{[\s\S]*?\}/);
    return m ? JSON.parse(m[0]) : { verdict: "reject", reason: "Parse failed" };
  };

  const r1 = parse(v1), r2 = parse(v2);
  const agreed = r1.verdict === r2.verdict && r1.verdict === "approve";

  return {
    agreed,
    finalVerdict: agreed ? "APPROVED — Both models agree" : `REJECTED — ${r1.verdict !== r2.verdict ? "Models disagree" : "Both reject"}`,
    model1: `${r1.verdict.toUpperCase()}: ${r1.reason}`,
    model2: `${r2.verdict.toUpperCase()}: ${r2.reason}`,
  };
}
