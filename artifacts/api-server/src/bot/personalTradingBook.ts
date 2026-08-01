/**
 * F107 — Personal AI Trading Book
 * AJIKE writes a personalized trading playbook for each user based on 3-month history.
 */
import { groqChat } from "./groqQueue";
import { db } from "@workspace/db";
import { tradesTable } from "@workspace/db";
import { eq } from "drizzle-orm";
export async function generatePersonalPlaybook(userId: number): Promise<string> {
  const trades = await db.select().from(tradesTable).where(eq((tradesTable as any).userId, userId)).limit(150);
  const wins = trades.filter(t => Number(t.pnl??0) > 0).length;
  const losses = trades.length - wins;
  const totalPnl = trades.reduce((s,t) => s+Number(t.pnl??0),0);
  const topAssets = [...new Set(trades.map(t=>t.symbol))].slice(0,5);
  return groqChat([
    { role: "system", content: "You are writing a personalized trading playbook. Be specific, practical, and use the trader's own data. Format as 5 rules they should follow." },
    { role: "user", content: `Trader history: ${trades.length} trades, ${wins}W/${losses}L, total PnL $${totalPnl.toFixed(0)}, top assets: ${topAssets.join(",")}` }
  ], { maxTokens: 500, priority: 1 }).then(r => `📖 *Your Personal Trading Playbook*\n\n${r}`);
}
