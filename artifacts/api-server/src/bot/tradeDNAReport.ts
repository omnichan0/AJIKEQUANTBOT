/**
 * F047 — Trade DNA Report
 * Deep analysis of each user's trading DNA. Updated weekly.
 * Reveals: best hours, best assets, worst mistakes, psychological biases.
 */
import { db }          from "@workspace/db";
import { tradesTable } from "@workspace/db";
import { eq }          from "drizzle-orm";
import { groqChat }    from "./groqQueue";


export async function generateTradeDNA(userId: number): Promise<string> {
  const trades = await db.select().from(tradesTable).where(eq((tradesTable as any).userId, userId)).orderBy(tradesTable.createdAt).limit(100);
  if (trades.length < 10) return "Need at least 10 trades to generate your Trade DNA report.";

  const byHour: Record<number, { wins: number; total: number }> = {};
  const byAsset: Record<string, { pnl: number; count: number }> = {};
  for (const t of trades) {
    const h = t.createdAt?.getHours() ?? 12;
    const pnl = Number(t.pnl ?? 0);
    const sym = t.symbol ?? "UNKNOWN";
    if (!byHour[h]) byHour[h] = { wins: 0, total: 0 };
    byHour[h].total++;
    if (pnl > 0) byHour[h].wins++;
    if (!byAsset[sym]) byAsset[sym] = { pnl: 0, count: 0 };
    byAsset[sym].pnl += pnl;
    byAsset[sym].count++;
  }

  const bestHour = Object.entries(byHour).sort((a, b) => (b[1].wins / b[1].total) - (a[1].wins / a[1].total))[0];
  const bestAsset = Object.entries(byAsset).sort((a, b) => b[1].pnl - a[1].pnl)[0];

  return groqChat([
    { role: "system", content: "You are a trading psychologist writing a personalized Trade DNA report. Be specific, insightful, and actionable. 4 bullet points max." },
    { role: "user", content: `Trader data: ${trades.length} trades\nBest hour: ${bestHour?.[0] ?? "unknown"}:00 (${((bestHour?.[1]?.wins ?? 0) / (bestHour?.[1]?.total ?? 1) * 100).toFixed(0)}% win rate)\nBest asset: ${bestAsset?.[0] ?? "none"} ($${bestAsset?.[1]?.pnl.toFixed(0) ?? 0} profit)\nTotal trades: ${trades.length}\n\nWrite their Trade DNA report.` }
  ], { maxTokens: 400, priority: 1 });
}
