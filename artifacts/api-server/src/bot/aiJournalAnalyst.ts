/**
 * Feature N21 — AI Journal Analyst
 * Reads the user's full trade journal and extracts psychological patterns.
 * "You consistently win on Tuesday/Wednesday. Your worst losses happen 48h
 * after a big win (overconfidence pattern). You overtrade when BTC is sideways."
 */
import { db }          from "@workspace/db";
import { tradesTable } from "@workspace/db";
import { eq }     from "drizzle-orm";
import { groqChat }    from "./groqQueue";


export async function analyseTraderPsychology(userId: number): Promise<string> {
  const trades = await db.select().from(tradesTable)
    .where(eq((tradesTable as any).userId, userId)).orderBy(tradesTable.createdAt);

  if (trades.length < 10) return "Need at least 10 trades to analyse your trading psychology.";

  // Build pattern data
  const dayWinRates: Record<number, { wins: number; total: number }> = {};
  let overconfidenceSignals = 0;

  let lastWasBigWin = false;
  for (const t of trades) {
    const day    = t.createdAt?.getDay() ?? 0;
    const pnl    = Number(t.pnl ?? 0);
    const isBigWin = pnl > 5;

    if (!dayWinRates[day]) dayWinRates[day] = { wins: 0, total: 0 };
    dayWinRates[day].total++;
    if (pnl > 0) dayWinRates[day].wins++;

    if (lastWasBigWin && pnl < -5) { overconfidenceSignals++; }
    lastWasBigWin = isBigWin;
  }

  const DAYS = ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
  const dayStats = Object.entries(dayWinRates)
    .map(([day, s]) => `${DAYS[Number(day)]}: ${((s.wins/s.total)*100).toFixed(0)}% win rate (${s.total} trades)`)
    .join("\n");

  const totalTrades = trades.length;
  const totalWins   = trades.filter(t => Number(t.pnl ?? 0) > 0).length;
  const avgWin      = trades.filter(t => Number(t.pnl ?? 0) > 0).reduce((s,t) => s + Number(t.pnl ?? 0), 0) / (totalWins || 1);
  const avgLoss     = Math.abs(trades.filter(t => Number(t.pnl ?? 0) < 0).reduce((s,t) => s + Number(t.pnl ?? 0), 0) / ((totalTrades - totalWins) || 1));

  const analysis = await groqChat([
    { role: "system", content: "You are a trading psychology coach. Be specific, direct, and brutally honest. Identify exactly 3 behavioural patterns with actionable fixes." },
    { role: "user",   content:
        `This trader's last 30 days:\n` +
        `Win rate: ${((totalWins/totalTrades)*100).toFixed(1)}% · Avg win: $${avgWin.toFixed(2)} · Avg loss: $${avgLoss.toFixed(2)}\n` +
        `Win/loss ratio: ${(avgWin/avgLoss).toFixed(2)}\n` +
        `Day of week win rates:\n${dayStats}\n` +
        `Post-big-win losses: ${overconfidenceSignals}\n` +
        `Total trades: ${totalTrades}\n\n` +
        `Identify 3 exact psychological patterns (with specific evidence from the data) and give one concrete fix for each.`
    }
  ], { maxTokens: 600, priority: 1 });

  return `🧠 *Your Trading Psychology Report*\n\n${analysis}`;
}
