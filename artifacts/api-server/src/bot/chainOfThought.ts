/**
 * Feature 19 — Chain-of-Thought Trade Diary
 * Before every autonomous trade: AJIKE writes a 5-step internal reasoning chain.
 * Stored permanently — visible via /recall_trade.
 * Steps: Goal → Signal → Risk → Size → Exit
 */
import { invokeWithFallback } from "./ai/persona";
import { SystemMessage, HumanMessage } from "./ai/persona";
import { logTradeReason }     from "./tradeReasoning";


export async function writeChainOfThought(
  userId: number, tradeId: number,
  trade: { symbol: string; side: string; entryPrice: number; stopPrice: number; targetPrice: number; qty: number; reasoning: string }
): Promise<string> {
  const prompt =
    `You are AJIKE documenting your internal reasoning for a trade. Format EXACTLY as:\n\n` +
    `GOAL: [what goal/box this trade serves]\n` +
    `SIGNAL: [what technical/fundamental signal triggered this]\n` +
    `RISK: [what the stop-loss protects against and why at that level]\n` +
    `SIZE: [why this specific position size was chosen]\n` +
    `EXIT: [the take-profit plan and what would invalidate the trade]\n\n` +
    `Trade details:\n${trade.side} ${trade.symbol} at $${trade.entryPrice}\n` +
    `Stop: $${trade.stopPrice} · Target: $${trade.targetPrice} · Qty: ${trade.qty}\n` +
    `Signal note: ${trade.reasoning}`;

  const cot = await invokeWithFallback([
    new SystemMessage("You are a disciplined quantitative trader documenting your exact reasoning."),
    new HumanMessage(prompt),
  ], { model: "llama-3.3-70b-versatile", maxTokens: 400 });

  await logTradeReason(userId, tradeId, cot, trade.symbol);
  return cot;
}
