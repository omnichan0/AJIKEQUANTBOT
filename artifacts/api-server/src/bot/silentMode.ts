/**
 * Feature 30 — Silent Mode
 * /silent — stops ALL proactive messages for 24h.
 * Trades still execute. Only critical stop-loss alerts break through.
 */
import { logger } from "../lib/logger";

const silentUsers = new Map<number, number>(); // userId → expiry timestamp

export function enableSilentMode(userId: number, hours = 24) {
  silentUsers.set(userId, Date.now() + hours * 3_600_000);
  logger.info({ userId, hours }, "[silentMode] Enabled");
}

export function disableSilentMode(userId: number) {
  silentUsers.delete(userId);
}

export function isSilent(userId: number): boolean {
  const expiry = silentUsers.get(userId);
  if (!expiry) return false;
  if (Date.now() > expiry) { silentUsers.delete(userId); return false; }
  return true;
}

export function canNotify(userId: number, isCritical = false): boolean {
  if (isCritical) return true; // stop-loss alerts always bypass
  return !isSilent(userId);
}
