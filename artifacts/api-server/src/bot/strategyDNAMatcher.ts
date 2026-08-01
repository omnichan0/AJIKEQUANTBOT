/**
 * F110 — AI Strategy DNA Matcher
 * Based on P&L patterns, finds the 3 famous traders whose style you most resemble.
 */
import { groqChat } from "./groqQueue";
import { db } from "@workspace/db";
import { tradesTable } from "@workspace/db";
import { eq } from "drizzle-orm";
export async function matchStrategyDNA(userId: number): Promise<string> {
  const trades = await db.select({ pnl: tradesTable.pnl, symbol: tradesTable.symbol, side: tradesTable.side }).from(tradesTable).where(eq((tradesTable as any).userId, userId)).limit(100);
  const longBias = trades.filter(t=>t.side==="Buy").length / (trades.length||1);
  const avgHold  = 4; // hours, simplified
  const winRate  = trades.filter(t=>Number(t.pnl??0)>0).length / (trades.length||1);
  return groqChat([
    { role: "system", content: "Match this trader's style to famous traders. Choose from: Paul Tudor Jones, Jesse Livermore, George Soros, Michael Burry, Stan Druckenmiller, Ray Dalio, Larry Williams, Linda Raschke. Give top 3 matches with percentage similarity." },
    { role: "user", content: `Win rate: ${(winRate*100).toFixed(0)}%, Long bias: ${(longBias*100).toFixed(0)}%, Avg hold: ${avgHold}h, Total trades: ${trades.length}` }
  ], { maxTokens: 800, priority: 2 }).then(r => `🧬 *Your Strategy DNA Match*\n\n${r}`);
}
