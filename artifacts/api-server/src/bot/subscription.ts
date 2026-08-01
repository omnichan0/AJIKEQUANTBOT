import type { User, Subscription } from "@workspace/db";
import { deriveTronAddress, getIncomingUsdtTransfers } from "./wallet/tron";
import { deriveBitcoinAddress, getIncomingBtcTransfers, getBtcUsdPrice } from "./wallet/bitcoin";
import {
  getSubscriptionForUser,
  createSubscription,
  activateSubscription,
  activateSubscriptionByBtc,
  expireSubscription,
  getBotSettings,
  grantFreeSubscription,
  claimReferralReward,
  unclaimReferralReward,
} from "./repo";
import { tierConfigFor, type TierId } from "./tiers";
import { logger } from "../lib/logger";

export async function getOrCreateSubscription(user: User): Promise<Subscription> {
  const existing = await getSubscriptionForUser(user.id);
  if (existing) return existing;

  const settings = await getBotSettings();
  const { address } = deriveTronAddress(user.id);
  let btcAddress: string | undefined;
  try {
    btcAddress = deriveBitcoinAddress(user.id).address;
  } catch (err) {
    logger.warn({ err }, "Could not derive Bitcoin address, continuing with TRON only");
  }
  return createSubscription({
    userId: user.id,
    tronAddress: address,
    bitcoinAddress: btcAddress,
    derivationIndex: user.id,
    status: "pending",
    tier: "operator",
    planPriceUsdt: settings.planPriceUsdt,
  });
}

export function isSubscriptionUsable(sub: Subscription): boolean {
  if (sub.status !== "active") return false;
  if (sub.expiresAt && sub.expiresAt.getTime() < Date.now()) return false;
  return true;
}

/**
 * Rewards the referrer with free days on the referred user's first-ever successful
 * subscription activation. Idempotent via `referralRewardGranted` on the referred user.
 */
async function maybeRewardReferrer(user: User): Promise<void> {
  if (!user.referredByUserId || user.referralRewardGranted) return;
  try {
    // Atomic claim first — only the caller that flips referralRewardGranted false->true proceeds,
    // so concurrent activation checks (e.g. bot poller + mini-app) can't double-grant the reward.
    const claimed = await claimReferralReward(user.id);
    if (!claimed) return;
    try {
      const settings = await getBotSettings();
      await grantFreeSubscription(user.referredByUserId, settings.referralRewardDays);
    } catch (grantErr) {
      // Granting failed after the claim succeeded — roll back so a later retry isn't permanently blocked.
      await unclaimReferralReward(user.id).catch(() => { /* best-effort rollback */ });
      throw grantErr;
    }
  } catch (err) {
    logger.error({ err, userId: user.id, referrerId: user.referredByUserId }, "Referral reward grant failed");
  }
}

export async function checkAndActivateSubscription(sub: Subscription, user?: User): Promise<Subscription> {
  if (sub.status === "active" && sub.expiresAt && sub.expiresAt.getTime() >= Date.now()) return sub;

  const settings = await getBotSettings();
  const tierConfig = tierConfigFor(settings, sub.tier as TierId);
  const planPrice = Number(sub.planPriceUsdt) || tierConfig.priceUsdt;

  try {
    const transfers = await getIncomingUsdtTransfers(sub.tronAddress);
    const qualifying = transfers.find((t) => t.amount >= planPrice && t.txHash !== sub.lastTxHash);
    if (qualifying) {
      const expiresAt = new Date(Date.now() + tierConfig.days * 24 * 60 * 60 * 1000);
      await activateSubscription(sub.id, qualifying.txHash, qualifying.amount, expiresAt);
      if (user) await maybeRewardReferrer(user);
      return { ...sub, status: "active", lastTxHash: qualifying.txHash, expiresAt, amountPaidUsdt: String(qualifying.amount) };
    }
  } catch (err) {
    logger.error({ err, subId: sub.id }, "TRON subscription payment check failed");
  }

  if (sub.bitcoinAddress) {
    try {
      const btcPrice = await getBtcUsdPrice();
      if (btcPrice) {
        const requiredBtc = planPrice / btcPrice;
        const btcTransfers = await getIncomingBtcTransfers(sub.bitcoinAddress);
        const qualifyingBtc = btcTransfers.find(
          (t) => t.confirmed && t.amountBtc >= requiredBtc * 0.97 && t.txHash !== sub.lastBtcTxHash,
        );
        if (qualifyingBtc) {
          const expiresAt = new Date(Date.now() + tierConfig.days * 24 * 60 * 60 * 1000);
          await activateSubscriptionByBtc(sub.id, qualifyingBtc.txHash, planPrice, expiresAt);
          if (user) await maybeRewardReferrer(user);
          return {
            ...sub,
            status: "active",
            lastBtcTxHash: qualifyingBtc.txHash,
            expiresAt,
            amountPaidUsdt: String(planPrice),
          };
        }
      }
    } catch (err) {
      logger.error({ err, subId: sub.id }, "BTC subscription payment check failed");
    }
  }

  return sub;
}

export async function sweepExpiredSubscriptions(subs: Subscription[]): Promise<void> {
  const now = Date.now();
  for (const sub of subs) {
    if (sub.status === "active" && sub.expiresAt && sub.expiresAt.getTime() < now) {
      await expireSubscription(sub.id);
    }
  }
}
