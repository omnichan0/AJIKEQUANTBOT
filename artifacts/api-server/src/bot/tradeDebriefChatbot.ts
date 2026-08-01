/**
 * F104 — AI Trade Debrief Chatbot
 * After any losing trade, full diagnostic conversation.
 * "What went wrong?" → AJIKE gives root cause analysis.
 */
import { groqChat } from "./groqQueue";
export async function debriefTrade(trade: { symbol: string; side: string; entry: number; exit: number; pnl: number; duration: number; notes?: string }): Promise<string> {
  return groqChat([
    { role: "system", content: "You are AJIKE's trade debrief coach. Give a specific, honest 4-point diagnosis: (1) What went wrong technically, (2) What went wrong psychologically, (3) What the data was saying that was ignored, (4) Exactly what to do differently next time." },
    { role: "user", content: `Trade: ${trade.side} ${trade.symbol.replace("USDT","")} Entry: $${trade.entry} Exit: $${trade.exit} PnL: $${trade.pnl.toFixed(2)} Duration: ${trade.duration}min\nNotes: ${trade.notes ?? "none"}` }
  ], { maxTokens: 400, priority: 1 });
}
