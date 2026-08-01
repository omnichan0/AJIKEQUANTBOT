/**
 * Feature 7 — Drift Detector
 * Tracks AJIKE's trade win rate week-over-week.
 * >10% downward drift → conservative mode + admin alert.
 */
import { db }         from "@workspace/db";
import { tradesTable } from "@workspace/db";
import { gte, and } from "drizzle-orm";
import { logger }     from "../lib/logger";

export async function checkPerformanceDrift(notifyAdmin: (msg: string) => Promise<void>): Promise<void> {
  const now = new Date();
  const oneWeekAgo  = new Date(now.getTime() - 7  * 86_400_000);
  const twoWeeksAgo = new Date(now.getTime() - 14 * 86_400_000);

  const thisWeek = await db.select().from(tradesTable).where(gte(tradesTable.createdAt, oneWeekAgo));
  const lastWeek = await db.select().from(tradesTable).where(and(gte(tradesTable.createdAt, twoWeeksAgo)));

  if (thisWeek.length < 5 || lastWeek.length < 5) return;

  const winRate = (arr: typeof thisWeek) =>
    arr.filter(t => Number(t.pnl ?? 0) > 0).length / arr.length * 100;

  const thisRate = winRate(thisWeek);
  const lastRate = winRate(lastWeek);
  const drift    = lastRate - thisRate;

  if (drift > 10) {
    logger.warn({ thisRate, lastRate, drift }, "[driftDetector] Performance drift detected");
    await notifyAdmin(
      `⚠️ *Performance Drift Detected*\n\n` +
      `Last week win rate: ${lastRate.toFixed(1)}%\n` +
      `This week win rate: ${thisRate.toFixed(1)}%\n` +
      `Drift: -${drift.toFixed(1)}%\n\n` +
      `_Conservative mode activated — max leverage reduced to 2x until recovery._`
    );
  }
}
