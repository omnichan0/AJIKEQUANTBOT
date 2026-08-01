/**
 * F053 — AI Journal Auto-Fill
 * Watches all trades and automatically writes a journal entry for each using AI.
 */
import { groqChat } from "./groqQueue";

export async function autoFillJournal(trade: { symbol: string; side: string; entry: number; exit: number; pnl: number; duration: number }): Promise<string> {
  return groqChat([
    { role: "system", content: "Write a concise trading journal entry. Include: what happened, what worked or didn't, lesson learned. 3 sentences max." },
    { role: "user", content: `Trade: ${trade.side} ${trade.symbol.replace("USDT","")} — Entry: $${trade.entry} Exit: $${trade.exit} PnL: $${trade.pnl.toFixed(2)} Duration: ${trade.duration}min` }
  ], { maxTokens: 600, priority: 2 });
}
