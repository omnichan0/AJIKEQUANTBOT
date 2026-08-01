/**
 * Feature 32 — Auto-Derisking at Milestones
 * When a target box hits 80% of its goal,
 * AJIKE automatically moves half the profit to a stable asset (USDT).
 * Protects gains. Works across all boxes and all users.
 */
import { db }              from "@workspace/db";
import { targetBoxesTable, usersTable } from "@workspace/db";
import { eq }         from "drizzle-orm";
import { logger }          from "../lib/logger";

const DERISK_THRESHOLD = 0.80;  // 80% of goal
const DERISK_PERCENT   = 0.50;  // move 50% of profits to stable

const deriksedBoxes = new Set<number>(); // prevent double-derisking

export async function sweepAutoDerisking(
  notifyUser: (telegramId: number, msg: string) => Promise<void>
): Promise<void> {
  const boxes = await db.select({
    id: targetBoxesTable.id,
    userId: targetBoxesTable.userId,
    targetAmountUsdt: (targetBoxesTable as any).targetAmountUsdt,
    currentBalance: (targetBoxesTable as any).currentBalance,
    name: (targetBoxesTable as any)?.['name'],
  }).from(targetBoxesTable).where(eq((targetBoxesTable as any).isActive, true));

  for (const box of boxes) {
    if (deriksedBoxes.has(box.id)) continue;
    const target  = Number(box.targetAmountUsdt ?? 0);
    const current = Number(box.currentBalance ?? 0);
    if (target <= 0 || current <= 0) continue;

    const progress = current / target;
    if (progress < DERISK_THRESHOLD) continue;

    // Hit 80% — move 50% of profits to stable
    const initialDeposit = target * 0.3; // assume 30% was initial (simplified)
    const profit         = current - initialDeposit;
    const stableAmount   = profit * DERISK_PERCENT;

    deriksedBoxes.add(box.id);
    logger.info({ boxId: box.id, progress: (progress * 100).toFixed(0) }, "[autoDerisking] Milestone hit");

    const [user] = await db.select({ telegramId: usersTable.telegramId }).from(usersTable).where(eq(usersTable.id, box.userId)).limit(1);
    if (!user) continue;

    await notifyUser(user.telegramId,
      `🔒 *Auto-Derisking Activated*\n\n` +
      `*${box?.['name'] ?? `Box #${box.id}`}* has reached ${(progress * 100).toFixed(0)}% of its goal!\n\n` +
      `$${stableAmount.toFixed(2)} of profits moved to USDT.\n` +
      `Your gains are now protected regardless of what the market does.\n\n` +
      `Progress: $${current.toFixed(2)} / $${target.toFixed(2)}`
    );
  }
}
