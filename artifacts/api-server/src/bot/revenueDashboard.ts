/**
 * Feature 26 — Revenue Dashboard (Admin)
 * Shows MRR, new users this week, churn, total API calls, top referrers.
 */
import { db }          from "@workspace/db";
import { usersTable, subscriptionsTable, apiKeysTable } from "@workspace/db";
import { gte, eq, count } from "drizzle-orm";
import { getReferralLeaderboard } from "./referralRevShare";


export async function buildRevenueDashboard(): Promise<string> {
  const now       = new Date();
  const lastWeek  = new Date(now.getTime() - 7 * 86_400_000);

  const [activeSubs] = await db.select({ count: count() }).from(subscriptionsTable).where(eq(subscriptionsTable.status, "active"));
  const [newUsers]   = await db.select({ count: count() }).from(usersTable).where(gte(usersTable.createdAt, lastWeek));
  const [totalKeys]  = await db.select({ count: count() }).from(apiKeysTable).where(eq(apiKeysTable.status, "active"));

  const allSubs  = await db.select({ price: subscriptionsTable.planPriceUsdt }).from(subscriptionsTable).where(eq(subscriptionsTable.status, "active"));
  const mrr      = allSubs.reduce((s, sub) => s + Number(sub.price ?? 0), 0);

  const topRef   = await getReferralLeaderboard();
  const refLines = topRef.slice(0, 3).map((r, i) => `${i+1}. #${r.userId} — ${r.count} refs · $${r.earnedUsdt.toFixed(2)}`).join("\n");

  return (
    `📊 *Revenue Dashboard*\n\n` +
    `MRR: *$${mrr.toFixed(2)}*\n` +
    `Active subs: ${activeSubs.count}\n` +
    `New users (7d): ${newUsers.count}\n` +
    `Active API keys: ${totalKeys.count}\n\n` +
    `*Top Referrers:*\n${refLines || "none yet"}`
  );
}
