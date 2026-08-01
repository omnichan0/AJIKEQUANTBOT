/**
 * Feature 34 — AJIKE Instinct Mode
 * "Trust your instincts" — AJIKE fully self-manages ALL trades for 7 days.
 * Autonomous from entry to exit. Daily report only. Zero user input needed.
 * Can be cancelled with /leave_instinct_mode
 */



import { logger }             from "../lib/logger";

// In-memory instinct mode registry — survives via Postgres users.isLocked field adaptation
const instinctUsers = new Map<number, { userId: number; startedAt: Date; expiresAt: Date; dailyReports: number }>();

export function activateInstinctMode(userId: number, days = 7) {
  const now       = new Date();
  const expiresAt = new Date(now.getTime() + days * 86_400_000);
  instinctUsers.set(userId, { userId, startedAt: now, expiresAt, dailyReports: 0 });
  logger.info({ userId, days }, "[instinctMode] Activated");
}

export function deactivateInstinctMode(userId: number) {
  instinctUsers.delete(userId);
  logger.info({ userId }, "[instinctMode] Deactivated");
}

export function isInInstinctMode(userId: number): boolean {
  const entry = instinctUsers.get(userId);
  if (!entry) return false;
  if (new Date() > entry.expiresAt) { instinctUsers.delete(userId); return false; }
  return true;
}

export function getInstinctUsers(): number[] {
  return [...instinctUsers.entries()]
    .filter(([, v]) => new Date() <= v.expiresAt)
    .map(([id]) => id);
}

export function formatInstinctStatus(userId: number): string {
  const entry = instinctUsers.get(userId);
  if (!entry) return "Instinct mode is not active.";
  const daysLeft = Math.ceil((entry.expiresAt.getTime() - Date.now()) / 86_400_000);
  return `🧠 *Instinct Mode ACTIVE*\nDays remaining: ${daysLeft}\nReports sent: ${entry.dailyReports}\nI am fully managing your trades. Use /leave_instinct_mode to regain control.`;
}
