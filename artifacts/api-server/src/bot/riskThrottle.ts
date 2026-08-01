/**
 * Feature 29 — Risk Throttle
 * If user loses >15% in a week → leverage cap drops 1x automatically.
 * Resets every Monday. AJIKE sends explanation message.
 */
import { db }         from "@workspace/db";
import { tradesTable, usersTable } from "@workspace/db";
import { gte }    from "drizzle-orm";
import { groqChat } from "./ai/groqQueue";
import { logger }     from "../lib/logger";

const leverageCaps = new Map<number, number>(); // userId → current cap

export function getLeverageCap(userId: number): number {
  return leverageCaps.get(userId) ?? 10; // default 10x
}

export async function sweepRiskThrottle(
  notifyUser: (telegramId: number, msg: string) => Promise<void>
): Promise<void> {
  const oneWeekAgo = new Date(Date.now() - 7 * 86_400_000);
  const users = await db.select({ id: usersTable.id, telegramId: usersTable.telegramId })
    .from(usersTable);

  for (const user of users) {
    const trades = await db.select({ pnl: tradesTable.pnl })
      .from(tradesTable).where(gte(tradesTable.createdAt, oneWeekAgo));

    const totalPnl = trades.reduce((s, t) => s + Number(t.pnl ?? 0), 0);
    if (totalPnl >= -15) continue;

    const currentCap = getLeverageCap(user.id);
    const newCap     = Math.max(1, currentCap - 1);
    leverageCaps.set(user.id, newCap);

    await notifyUser(user.telegramId,
      `⚠️ *Risk Throttle Applied*\n\n` +
      (await groqChat([
        { role: "system", content: "You are AJIKE, a sovereign trading AI. Generate a single, direct, warm risk alert message. No templates. No filler. Be honest about the loss and encouraging about the reduced leverage. Max 2 sentences." },
        { role: "user",   content: `User P&L this week: ${totalPnl.toFixed(2)}%. Leverage cap automatically reduced to ${newCap}x to protect capital.` },
      ], { maxTokens: 150, priority: 9 }).catch(() => `⚠️ Risk guard active: ${totalPnl.toFixed(2)}% week — cap now ${newCap}x`)) +
      
      `That exceeds the -15% weekly limit.\n\n` +
      `Max leverage reduced: ${currentCap}x → *${newCap}x*\n` +
      `Resets Monday. This is protection, not punishment — stay disciplined.`
    );
    logger.info({ userId: user.id, newCap, totalPnl }, "[riskThrottle] Leverage reduced");
  }
}

export function resetWeeklyThrottles() {
  leverageCaps.clear();
  logger.info("[riskThrottle] Weekly reset complete");
}
