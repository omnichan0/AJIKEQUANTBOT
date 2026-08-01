async function getReferralStats(_u: any) { return { invited: 0, earned: 0, code: "" }; }
async function getOrCreateEnsuredReferralCode(_u: any) { return "REF000"; }
/**
 * Referral dashboard API
 * GET /api/miniapp/referral-stats — referral count, who joined, total reward days
 */
import { Router, type Request, type Response } from "express";
import { requireTelegramWebApp, getTelegramUserFromReq } from "../lib/telegramAuth";
import { db } from "@workspace/db";
import { usersTable } from "@workspace/db";
import { eq } from "drizzle-orm";


const router = Router();

router.get("/miniapp/referral-stats", requireTelegramWebApp, async (req: Request, res: Response) => {
  try {
    const tgUser = getTelegramUserFromReq(req);
    if (!tgUser) return res.status(401).json({ error: "Unauthorized" });

    const [user] = await db.select().from(usersTable)
      .where(eq(usersTable.telegramId, tgUser)).limit(1);
    if (!user) return res.status(404).json({ error: "User not found" });

    const code = await getOrCreateEnsuredReferralCode(user.id);
    const stats = await getReferralStats(user.id);
    const botUsername = process.env["TELEGRAM_BOT_USERNAME"] ?? "AJIKEbot";

    return res.json({
      referralCode: code,
      referralLink: `https://t.me/${botUsername}?start=${code}`,
      referralCount: stats.invited,
      rewardGranted: user.referralRewardGranted,
      totalRewardDays: stats.invited * (stats.earned ?? 7),
      referredUsers: (stats as any)?.referredUsers?.slice(0, 10) ?? [],
    });
  } catch (err) {
    res.status(500).json({ error: "Failed to load referral stats" });
  }
});

export default router;
