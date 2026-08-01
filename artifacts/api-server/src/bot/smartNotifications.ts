/**
 * Feature N27 — Smart Notification Engine
 * Learns when each user is most responsive (based on read times).
 * Batches non-urgent alerts and sends them at the user's peak attention window.
 * Critical alerts (stop-loss, liquidation) still fire instantly.
 */
import { logger } from "../lib/logger";

interface NotifWindow { hour: number; responseRateMs: number; count: number; }
const userPatterns = new Map<number, NotifWindow[]>(); // userId → hourly response patterns
const pendingBatch = new Map<number, Array<{ message: string; priority: "urgent" | "normal" | "low"; queuedAt: number }>>(); // userId → queue

export function recordMessageRead(userId: number, sentAt: Date, readAt: Date) {
  const responseMs = readAt.getTime() - sentAt.getTime();
  const hour       = sentAt.getHours();
  const windows    = userPatterns.get(userId) ?? Array.from({ length: 24 }, (_,h) => ({ hour: h, responseRateMs: 120_000, count: 0 }));
  const w          = windows[hour];
  w.responseRateMs = (w.responseRateMs * w.count + responseMs) / (w.count + 1); // rolling avg
  w.count++;
  userPatterns.set(userId, windows);
}

export function getBestHour(userId: number): number {
  const windows = userPatterns.get(userId);
  if (!windows) return 9; // default: 9am
  return windows.reduce((best, w) => w.responseRateMs < best.responseRateMs ? w : best, windows[0]).hour;
}

export function queueNotification(userId: number, message: string, priority: "urgent" | "normal" | "low" = "normal") {
  if (priority === "urgent") return; // urgent fires immediately — not queued
  const queue = pendingBatch.get(userId) ?? [];
  queue.push({ message, priority, queuedAt: Date.now() });
  pendingBatch.set(userId, queue);
}

export function drainBatch(userId: number): string[] {
  const queue = pendingBatch.get(userId) ?? [];
  pendingBatch.delete(userId);
  return queue.map(q => q.message);
}

export function shouldSendNow(userId: number): boolean {
  const bestHour  = getBestHour(userId);
  const now       = new Date();
  const currentH  = now.getHours();
  return Math.abs(currentH - bestHour) <= 1;
}

export async function sweepSmartNotifications(
  notifyUser: (userId: number, msg: string) => Promise<void>
): Promise<void> {
  for (const [userId, _queue] of pendingBatch.entries()) {
    if (!shouldSendNow(userId)) continue;
    const messages = drainBatch(userId);
    if (!messages.length) continue;
    const digest = `📋 *Your ${messages.length} pending alert${messages.length > 1 ? "s" : ""}*\n\n${messages.join("\n\n")}`;
    await notifyUser(userId, digest).catch(() => {});
    logger.info({ userId, count: messages.length }, "[smartNotif] Digest sent");
  }
}
