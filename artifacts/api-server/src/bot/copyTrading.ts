/**
 * Copy Trading Engine
 * Leaders register → followers subscribe → every leader trade auto-fans-out
 * Leader earns cutPct% of follower profit automatically
 * All assets, all exchanges, unlimited followers
 */
import { db }                    from "@workspace/db";
import { copyLeadersTable, copyFollowersTable, usersTable } from "@workspace/db";
import { eq, and }               from "drizzle-orm";
import { logger }                from "../lib/logger";
import { getExchangeClient }     from "./exchanges";
import { decryptSecret }         from "./crypto";

export async function registerLeader(userId: number, displayName: string, cutPct: number) {
  const existing = await db.select().from(copyLeadersTable).where(eq(copyLeadersTable.userId, userId)).limit(1);
  if (existing.length) return existing[0];
  const [leader] = await db.insert(copyLeadersTable)
    .values({ userId, displayName, cutPct: String(cutPct), isPublic: true })
    .returning();
  return leader;
}

export async function followLeader(followerId: number, leaderId: number, sizePct: number, maxLossUsdt?: number) {
  await db.insert(copyFollowersTable).values({
    followerId, leaderId, sizePct: String(sizePct),
    maxLossUsdt: maxLossUsdt ? String(maxLossUsdt) : null, isActive: true,
  });
}

export async function unfollowLeader(followerId: number, leaderId: number) {
  await db.update(copyFollowersTable)
    .set({ isActive: false })
    .where(and(eq(copyFollowersTable.followerId, followerId), eq(copyFollowersTable.leaderId, leaderId)));
}

export async function getPublicLeaders() {
  return db.select().from(copyLeadersTable).where(eq(copyLeadersTable.isPublic, true));
}

/** Called whenever a leader executes a trade — fans out to all active followers */
export async function fanoutCopyTrade(leaderId: number, trade: {
  symbol: string; side: "Buy" | "Sell"; qty: number; leverage: number;
  entryPrice: number; reason: string;
}) {
  const [leaderRow] = await db.select().from(copyLeadersTable)
    .where(eq(copyLeadersTable.id, leaderId)).limit(1);
  if (!leaderRow) return;

  const followers = await db.select({
    f: copyFollowersTable, u: usersTable,
  })
  .from(copyFollowersTable)
  .innerJoin(usersTable, eq(copyFollowersTable.followerId, usersTable.id))
  .where(and(eq(copyFollowersTable.leaderId, leaderId), eq(copyFollowersTable.isActive, true)));

  for (const { f, u } of followers) {
    if (!u.bybitApiKeyEnc || !u.bybitApiSecretEnc) continue;
    try {
      const sizePct     = Number(f.sizePct) / 100;
      const copyQty     = trade.qty * sizePct;
      const client      = getExchangeClient(u.exchangeName ?? "bybit");
      await client?.placeOrder?.({
        exchange: u.exchangeName ?? "bybit",
        apiKey: decryptSecret(u.bybitApiKeyEnc),
        apiSecret: decryptSecret(u.bybitApiSecretEnc),
        testnet: u.bybitTestnet,
        symbol: trade.symbol,
        side: trade.side,
        qty: copyQty,
        leverage: trade.leverage,
        orderType: "Market",
        reduceOnly: false,
      });
      logger.info({ followerId: u.id, symbol: trade.symbol }, "[copyTrade] Fan-out executed");
    } catch (err) {
      logger.warn({ err, followerId: u.id }, "[copyTrade] Fan-out failed for follower");
    }
  }
  // Update leader stats
  await db.update(copyLeadersTable)
    .set({ totalTrades: (leaderRow.totalTrades ?? 0) + 1 })
    .where(eq(copyLeadersTable.id, leaderId));
}
