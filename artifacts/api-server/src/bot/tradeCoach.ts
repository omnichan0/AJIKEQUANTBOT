/**
 * Feature 20 — AI Trade Coach
 * After every losing trade: AJIKE analyses the loss, identifies
 * which condition failed, sends a personalised lesson to the user.
 */
import { invokeWithFallback } from "./ai/persona";
import { SystemMessage, HumanMessage } from "./ai/persona";
import { annotateJournalEntry } from "./tradeReasoning";


export async function coachOnLoss(
  userId: number,
  tradeId: number,
  trade: { symbol: string; side: string; entryPrice: number; exitPrice: number; pnl: number; reasoning: string },
  notifyUser: (msg: string) => Promise<void>
): Promise<void> {
  if (trade.pnl >= 0) return; // only coach on losses

  const lesson = await invokeWithFallback([
    new SystemMessage("You are AJIKE, an empathetic AI trading coach. After a loss, you provide a concise, specific, non-judgmental lesson."),
    new HumanMessage(
      `Trade: ${trade.side} ${trade.symbol} · Entry: $${trade.entryPrice} · Exit: $${trade.exitPrice} · P&L: ${trade.pnl.toFixed(2)}%\n` +
      `My original reasoning: "${trade.reasoning}"\n\n` +
      `In 3-4 sentences: what failed, what the correct read would have been, and one specific thing to do differently next time. ` +
      `Be honest but constructive. Start with the lesson, not sympathy.`
    ),
  ], { model: "llama-3.3-70b-versatile", maxTokens: 300 });

  await notifyUser(`📖 *Post-Trade Lesson*\n\n${lesson}`);

  // Auto-annotate journal
  await annotateJournalEntry(userId, tradeId, 3, null, lesson).catch(() => {});
}

export async function weeklyCoachSummary(
  _userId: number,
  losses: Array<{ symbol: string; pnl: number; reasoning: string }>,
  notifyUser: (msg: string) => Promise<void>
): Promise<void> {
  if (!losses.length) { await notifyUser("✅ No losses this week — solid discipline."); return; }

  const summary = await invokeWithFallback([
    new SystemMessage("You are AJIKE, a trading performance coach summarising a user's weekly losses."),
    new HumanMessage(
      `This user had ${losses.length} losing trades this week:\n` +
      losses.map(l => `${l.symbol}: ${l.pnl.toFixed(2)}% — "${l.reasoning}"`).join("\n") +
      `\n\nIdentify the top recurring mistake and write a 1-paragraph focused lesson.`
    ),
  ], { model: "llama-3.3-70b-versatile", maxTokens: 400 });

  await notifyUser(`📊 *Weekly Coaching Report*\n\n${summary}`);
}
