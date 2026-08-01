/**
 * Feature 45 — AI Whale Intent Classifier
 * Takes whale wallet movements across ALL assets/chains.
 * AI determines: accumulation / distribution / wash-trading / rotation / unknown.
 * Confidence score + reasoning. Fires alert only when confidence >= 75%.
 */
import { groqChat } from "./groqQueue";


export type WhaleIntent = "accumulation" | "distribution" | "wash_trading" | "rotation" | "unknown";

export interface IntentResult {
  walletAddress: string; asset: string; chain: string;
  amount: number; amountUsd: number;
  intent: WhaleIntent; confidence: number;
  reasoning: string; actionable: boolean;
}

export async function classifyWhaleIntent(
  walletAddress: string, asset: string, chain: string,
  recentMoves: Array<{ direction: "in" | "out"; amount: number; counterparty: string; ts: Date }>,
  amountUsd: number
): Promise<IntentResult> {
  const moveSummary = recentMoves.map(m =>
    `${m.direction === "in" ? "Received" : "Sent"} ${m.amount.toFixed(2)} ${asset} from/to ${m.counterparty} (${m.ts.toLocaleDateString()})`
  ).join("\n");

  const raw = await groqChat([
    { role: "system", content: "You are an on-chain intelligence analyst. Classify whale wallet intent with precision." },
    { role: "user",   content:
        `Wallet: ${walletAddress} (${chain})\nAsset: ${asset} — Amount: $${amountUsd.toLocaleString()}\n\n` +
        `Recent activity:\n${moveSummary}\n\n` +
        `Classify intent. Return JSON: { "intent": "accumulation|distribution|wash_trading|rotation|unknown", "confidence": 82, "reasoning": "2 sentences explaining the pattern" }`
    }
  ], { maxTokens: 800, priority: 2 });

  const match = raw.match(/\{[\s\S]*?\}/);
  let parsed = { intent: "unknown" as WhaleIntent, confidence: 50, reasoning: "Insufficient data." };
  if (match) { try { parsed = { ...parsed, ...JSON.parse(match[0]) }; } catch {} }

  return {
    walletAddress, asset, chain, amount: amountUsd / 50000, amountUsd,
    intent: parsed.intent, confidence: parsed.confidence,
    reasoning: parsed.reasoning, actionable: parsed.confidence >= 75,
  };
}

export function formatWhaleIntent(r: IntentResult): string {
  const icons: Record<WhaleIntent, string> = {
    accumulation: "🟢 ACCUMULATION", distribution: "🔴 DISTRIBUTION",
    wash_trading: "🔄 WASH TRADING", rotation: "🔀 ROTATION", unknown: "❓ UNKNOWN"
  };
  return (
    `🐋 *Whale Intent Classifier*\n\n` +
    `Asset: ${r.asset} on ${r.chain}\n` +
    `Amount: $${r.amountUsd.toLocaleString()}\n\n` +
    `${icons[r.intent]}\n` +
    `Confidence: ${r.confidence}%\n\n` +
    `${r.reasoning}\n\n` +
    `${r.actionable ? "_High confidence — actionable signal_" : "_Low confidence — observe only_"}`
  );
}
