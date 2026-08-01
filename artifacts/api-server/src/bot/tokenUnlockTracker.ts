/**
 * Feature N15 — Token Unlock Tracker
 * Monitors upcoming token unlock schedules (VC/team/investor unlocks).
 * >$50M unlock in next 7 days = bearish signal for that asset.
 * Data: Tokenomist API (free tier) + manual schedule cache.
 */

import { logger }   from "../lib/logger";

interface UnlockEvent {
  symbol: string; name: string; unlockDate: Date;
  amountUsd: number; category: "team" | "investor" | "foundation" | "ecosystem";
  supplyPct: number;
}

const unlockSchedule: UnlockEvent[] = [];

export async function fetchUnlockSchedule(): Promise<void> {
  try {
    const r = await fetch("https://token.unlocks.app/api/unlocks?days=30&limit=50", {
      signal: AbortSignal.timeout(5_000)
    });
    if (!r.ok) return;
    const d = await r.json() as any;
    const events = d?.data ?? d?.unlocks ?? [];
    unlockSchedule.length = 0;
    for (const e of events) {
      unlockSchedule.push({
        symbol: e.symbol ?? e.ticker ?? "???",
        name: e.project ?? e.name ?? "Unknown",
        unlockDate: new Date(e.date ?? e.unlockDate),
        amountUsd: Number(e.valueUsd ?? e.amount_usd ?? 0),
        category: e.category ?? "investor",
        supplyPct: Number(e.supplyPercentage ?? e.supply_pct ?? 0),
      });
    }
    logger.info({ count: unlockSchedule.length }, "[tokenUnlock] Schedule loaded");
  } catch (err) {
    logger.warn({ err }, "[tokenUnlock] Fetch failed");
  }
}

export function getUpcomingUnlocks(days = 7): UnlockEvent[] {
  const cutoff = new Date(Date.now() + days * 86_400_000);
  return unlockSchedule
    .filter(e => e.unlockDate <= cutoff && e.unlockDate > new Date())
    .sort((a, b) => b.amountUsd - a.amountUsd);
}

export function formatUnlockAlert(e: UnlockEvent): string {
  const daysUntil = Math.ceil((e.unlockDate.getTime() - Date.now()) / 86_400_000);
  return (
    `🔓 *Token Unlock Alert*\n\n` +
    `${e.name} (${e.symbol})\n` +
    `Amount: $${(e.amountUsd / 1_000_000).toFixed(0)}M USD (${e.supplyPct.toFixed(1)}% supply)\n` +
    `Category: ${e.category}\n` +
    `Unlocks in: ${daysUntil} day${daysUntil !== 1 ? "s" : ""}\n\n` +
    `_Large ${e.category} unlock = potential sell pressure._`
  );
}
