/**
 * Referral Revenue Share (Feature 28)
 * Top referrers earn 10% of every subscription payment from their referrals
 * Auto-calculated monthly, sent to referrer's AJIKE USDT wallet
 * All tiers, all cycles
 */
import { db }          from "@workspace/db";
import { usersTable, subscriptionsTable } from "@workspace/db";
import { eq, and, gte } from "drizzle-orm";


const REFERRAL_CUT = 0.10; // 10%

export async function calculateReferralRevShare(referrerId: number): Promise<{ totalOwedUsdt: number; referrals: number }> {
  const thisMonth = new Date();
  thisMonth.setDate(1); thisMonth.setHours(0,0,0,0);

  // Get all users referred by this referrer
  const referred = await db.select({ userId: usersTable.id })
    .from(usersTable).where(eq(usersTable.referredByUserId, referrerId));

  let totalOwed = 0;
  for (const { userId } of referred) {
    const [sub] = await db.select().from(subscriptionsTable)
      .where(and(eq(subscriptionsTable.userId, userId), gte(subscriptionsTable.activatedAt, thisMonth)))
      .limit(1);
    if (sub?.amountPaidUsdt) totalOwed += Number(sub.amountPaidUsdt) * REFERRAL_CUT;
  }

  return { totalOwedUsdt: totalOwed, referrals: referred.length };
}

export async function getReferralLeaderboard(): Promise<Array<{ userId: number; count: number; earnedUsdt: number }>> {
  const all = await db.select({ referredByUserId: usersTable.referredByUserId })
    .from(usersTable).where(eq(usersTable.referralRewardGranted, true));
  const counts = new Map<number, number>();
  for (const r of all) {
    if (r.referredByUserId) counts.set(r.referredByUserId, (counts.get(r.referredByUserId) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([userId, count]) => ({ userId, count, earnedUsdt: count * 15 * REFERRAL_CUT }))
    .sort((a, b) => b.earnedUsdt - a.earnedUsdt)
    .slice(0, 20);
}
