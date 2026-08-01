/**
 * Feature 28 — Goal-Locked Mode
 * Prevents users from withdrawing from a target box until the goal is hit.
 * Forces discipline — AJIKE manages the lock, admin can override.
 */
import { db }               from "@workspace/db";
import { targetBoxesTable }  from "@workspace/db";
import { eq, and }           from "drizzle-orm";
import { logger }            from "../lib/logger";

export async function lockBox(boxId: number, userId: number): Promise<void> {
  await db.update(targetBoxesTable).set({ isLocked: true }).where(and(eq(targetBoxesTable.id, boxId), eq(targetBoxesTable.userId, userId)));
  logger.info({ boxId, userId }, "[goalLock] Box locked");
}

export async function unlockBox(boxId: number, byAdmin = false): Promise<void> {
  await db.update(targetBoxesTable).set({ isLocked: false }).where(eq(targetBoxesTable.id, boxId));
  logger.info({ boxId, byAdmin }, "[goalLock] Box unlocked");
}

export async function isBoxLocked(boxId: number): Promise<boolean> {
  const [box] = await db.select({ isLocked: targetBoxesTable.isLocked })
    .from(targetBoxesTable).where(eq(targetBoxesTable.id, boxId)).limit(1);
  return box?.isLocked ?? false;
}
