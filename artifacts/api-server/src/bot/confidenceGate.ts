/**
 * Feature 12 — Confidence-Gated Execution
 * Every autonomous trade requires ≥72% AI confidence score.
 * Below threshold → parked in watchlist, re-evaluated next window.
 * Confidence scored via Groq multi-factor assessment.
 */
import { invokeWithFallback } from "./ai/persona";
import { SystemMessage, HumanMessage } from "./ai/persona";
import { logger }             from "../lib/logger";

const CONFIDENCE_THRESHOLD = 72; // percent
const watchlist: Array<{ symbol: string; signal: any; score: number; addedAt: number }> = [];

export async function scoreTradeConfidence(signal: {
  symbol: string; side: string; entryPrice: number; reasoning: string;
  rsi?: number; trend?: string; sentimentScore?: number;
}): Promise<{ score: number; reasons: string[]; approved: boolean }> {
  const prompt = `You are a quant risk manager scoring a trade proposal for execution approval.

Trade: ${signal.side} ${signal.symbol} at $${signal.entryPrice}
RSI: ${signal.rsi ?? "unknown"}
Trend: ${signal.trend ?? "unknown"}
Sentiment: ${signal.sentimentScore ?? 50}/100
Reasoning: ${signal.reasoning}

Score the trade 0-100 based on:
- Signal quality (0-25)
- Market conditions (0-25)  
- Risk/reward ratio (0-25)
- Timing quality (0-25)

Return ONLY JSON: { "score": 78, "reasons": ["reason1", "reason2"] }`;

  try {
    const raw = await invokeWithFallback([
      new SystemMessage("You are a strict quant risk assessor."),
      new HumanMessage(prompt),
    ], { model: "llama-3.3-70b-versatile", maxTokens: 300 });

    const match = raw.match(/\{[\s\S]*?\}/);
    if (!match) return { score: 50, reasons: ["Parse error"], approved: false };
    const parsed = JSON.parse(match[0]);
    const score  = Number(parsed.score ?? 50);
    const approved = score >= CONFIDENCE_THRESHOLD;

    if (!approved) {
      watchlist.push({ symbol: signal.symbol, signal, score, addedAt: Date.now() });
      logger.info({ symbol: signal.symbol, score }, "[confidenceGate] Trade parked in watchlist");
    }

    return { score, reasons: parsed.reasons ?? [], approved };
  } catch {
    return { score: 50, reasons: ["Assessment failed"], approved: false };
  }
}

export function getWatchlist() { return watchlist.filter(w => Date.now() - w.addedAt < 3_600_000); }
export function clearWatchlist() { watchlist.length = 0; }
