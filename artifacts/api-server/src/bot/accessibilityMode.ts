/**
 * F148 — Accessibility Mode
 * Simplified text-only mode. No emojis, no markdown, no tables.
 * Per-user toggle stored in Postgres.
 */
import { db }         from "@workspace/db";
import { usersTable } from "@workspace/db";
import { eq }         from "drizzle-orm";


const accessCache = new Map<number, boolean>(); // userId → accessible

export async function toggleAccessibilityMode(userId: number, enable: boolean): Promise<void> {
  await db.update(usersTable).set({ accessibilityMode: enable } as any).where(eq(usersTable.id, userId));
  accessCache.set(userId, enable);
}

export async function isAccessibilityMode(userId: number): Promise<boolean> {
  if (accessCache.has(userId)) return accessCache.get(userId) ?? false;
  const user = await db.select({ accessibilityMode: (usersTable as any).accessibilityMode }).from(usersTable).where(eq(usersTable.id, userId)).limit(1);
  const mode = user[0]?.accessibilityMode ?? false;
  accessCache.set(userId, mode);
  return mode;
}

export function stripFormatting(text: string): string {
  return text
    .replace(/[🟢🔴🟡⚠️✅❌🚨💎🔥⭐🏆📊📈📉💰🎯🌐🔗⚡💼🎲⚖️🏛️🔀🕵️🎰⛽🔒🏥🌍📦🔨📖📐📚🧬🎭🔓🧭🫧🏔️🎪]/gu, "")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/_([^_]+)_/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .trim();
}
