import { eq, and, desc, isNull, isNotNull, or, sql, lte } from "drizzle-orm";
import {
  db,
  usersTable,
  targetBoxesTable,
  tradesTable,
  riskEventsTable,
  subscriptionsTable,
  botSettingsTable,
  savedNotesTable,
  toolRequestsTable,
  memoryTable,
  conversationHistoryTable,
  autonomousDecisionsTable,
  polymarketWalletsTable,
  demoPositionsTable,
  type DemoPosition,
  type User,
  type TargetBox,
  type Subscription,
  type BotSettings,
  type SavedNote,
  type ToolRequest,
  type Memory,
  type ConversationHistory,
} from "@workspace/db";

export function internalCodeFor(userId: number): string {
  return `AJK-${String(userId).padStart(6, "0")}`;
}

export async function getOrCreateUser(
  telegramId: number,
  username?: string,
  firstName?: string,
): Promise<{ user: User; isNew: boolean }> {
  const existing = await db.query.usersTable.findFirst({
    where: eq(usersTable.telegramId, telegramId),
  });
  if (existing) {
    const [updated] = await db
      .update(usersTable)
      .set({ lastSeenAt: new Date(), username: username ?? existing.username, firstName: firstName ?? existing.firstName })
      .where(eq(usersTable.id, existing.id))
      .returning();
    return { user: updated ?? existing, isNew: false };
  }

  const isAdmin = process.env["TELEGRAM_ADMIN_CHAT_ID"]
    ? Number(process.env["TELEGRAM_ADMIN_CHAT_ID"]) === telegramId
    : false;

  const [created] = await db
    .insert(usersTable)
    .values({ telegramId, username, firstName, isAdmin, lastSeenAt: new Date() })
    .returning();
  if (!created) throw new Error("Failed to create user");
  return { user: created, isNew: true };
}

export async function getUserByTelegramId(telegramId: number): Promise<User | undefined> {
  return db.query.usersTable.findFirst({ where: eq(usersTable.telegramId, telegramId) });
}

/** Lookup a user by username (without @) or internal code (AJK-XXXXXX) or numeric telegram ID as string */
export async function findUserByQuery(query: string): Promise<User | undefined> {
  const cleaned = query.replace(/^@/, "").trim();

  // Check internal code pattern AJK-XXXXXX
  const codeMatch = cleaned.match(/^AJK-(\d+)$/i);
  if (codeMatch) {
    const id = parseInt(codeMatch[1]!, 10);
    return db.query.usersTable.findFirst({ where: eq(usersTable.id, id) });
  }

  // Check numeric telegram ID
  const numId = parseInt(cleaned, 10);
  if (!isNaN(numId) && String(numId) === cleaned) {
    return db.query.usersTable.findFirst({
      where: or(eq(usersTable.telegramId, numId), eq(usersTable.id, numId)),
    });
  }

  // Username lookup (case-insensitive approximate)
  const all = await db.select().from(usersTable);
  return all.find(
    (u) =>
      u.username?.toLowerCase() === cleaned.toLowerCase() ||
      u.firstName?.toLowerCase() === cleaned.toLowerCase(),
  );
}

export async function setBybitCreds(
  userId: number,
  apiKeyEnc: string,
  apiSecretEnc: string,
  testnet: boolean,
) {
  await db
    .update(usersTable)
    .set({ exchangeName: "bybit", bybitApiKeyEnc: apiKeyEnc, bybitApiSecretEnc: apiSecretEnc, bybitTestnet: testnet })
    .where(eq(usersTable.id, userId));
}

/** Generic exchange linking — stores which exchange plus its encrypted API credentials. */
export async function setExchangeCreds(
  userId: number,
  exchangeName: string,
  apiKeyEnc: string,
  apiSecretEnc: string,
  testnet: boolean,
) {
  await db
    .update(usersTable)
    .set({ exchangeName, bybitApiKeyEnc: apiKeyEnc, bybitApiSecretEnc: apiSecretEnc, bybitTestnet: testnet })
    .where(eq(usersTable.id, userId));
}

const DEFAULT_DEMO_BALANCE = "10000";
export const DEMO_REBOUND_HOURS = 5;

/** Flip a user's trading mode between demo (virtual balance) and live (real exchange). */
export async function setDemoMode(userId: number, demoMode: boolean): Promise<void> {
  await db.update(usersTable).set({ demoMode }).where(eq(usersTable.id, userId));
}

/**
 * Apply a demo-mode P&L delta to a user's virtual balance, atomically at the DB level
 * (a single SQL UPDATE ... SET demo_balance = GREATEST(0, demo_balance + delta)) so concurrent
 * trade closes can never clobber each other. Stamps `demoExhaustedAt` the instant it hits zero.
 */
export async function applyDemoPnl(userId: number, deltaUsd: number): Promise<string> {
  const delta = deltaUsd.toFixed(2);
  const [row] = await db
    .update(usersTable)
    .set({
      demoBalance: sql`GREATEST(0, ${usersTable.demoBalance} + ${delta}::numeric)`,
      demoExhaustedAt: sql`CASE
        WHEN GREATEST(0, ${usersTable.demoBalance} + ${delta}::numeric) <= 0 AND ${usersTable.demoExhaustedAt} IS NULL
          THEN now()
        WHEN GREATEST(0, ${usersTable.demoBalance} + ${delta}::numeric) > 0
          THEN NULL
        ELSE ${usersTable.demoExhaustedAt}
      END`,
    })
    .where(eq(usersTable.id, userId))
    .returning({ demoBalance: usersTable.demoBalance });
  if (!row) throw new Error(`User ${userId} not found`);
  return row.demoBalance;
}

/** Refill any demo balance that's been sitting at zero for DEMO_REBOUND_HOURS. Returns refilled user IDs. */
export async function reboundExhaustedDemoBalances(): Promise<number[]> {
  const cutoff = new Date(Date.now() - DEMO_REBOUND_HOURS * 60 * 60 * 1000);
  const candidates = await db
    .select()
    .from(usersTable)
    .where(and(lte(usersTable.demoBalance, "0"), isNotNull(usersTable.demoExhaustedAt)));
  const refilled: number[] = [];
  for (const user of candidates) {
    if (user.demoExhaustedAt && user.demoExhaustedAt.getTime() <= cutoff.getTime()) {
      await db
        .update(usersTable)
        .set({ demoBalance: DEFAULT_DEMO_BALANCE, demoExhaustedAt: null })
        .where(eq(usersTable.id, user.id));
      refilled.push(user.id);
    }
  }
  return refilled;
}

export async function getUserById(userId: number): Promise<User | null> {
  const [user] = await db.select().from(usersTable).where(eq(usersTable.id, userId));
  return user ?? null;
}

/**
 * Returns (creating if necessary) a user's deterministic Polymarket wallet record.
 * Uses the user's own database ID as the HD derivation index — stable and collision-free
 * since it's a unique auto-increment key. Only the address is persisted, never a private key.
 */
export async function getOrCreatePolymarketWallet(
  userId: number,
  deriveAddress: (derivationIndex: number) => string,
): Promise<{ derivationIndex: number; address: string }> {
  const [existing] = await db.select().from(polymarketWalletsTable).where(eq(polymarketWalletsTable.userId, userId));
  if (existing) return { derivationIndex: existing.derivationIndex, address: existing.address };
  const address = deriveAddress(userId);
  const [row] = await db
    .insert(polymarketWalletsTable)
    .values({ userId, derivationIndex: userId, address })
    .onConflictDoNothing()
    .returning();
  if (row) return { derivationIndex: row.derivationIndex, address: row.address };
  // Lost an insert race — re-read.
  const [after] = await db.select().from(polymarketWalletsTable).where(eq(polymarketWalletsTable.userId, userId));
  if (!after) throw new Error(`Failed to create Polymarket wallet for user ${userId}`);
  return { derivationIndex: after.derivationIndex, address: after.address };
}

/** Per-user opt-in for real-money Polymarket signal trading — never flipped automatically. */
export async function setPolymarketAutoTrade(userId: number, enabled: boolean): Promise<void> {
  await db.update(usersTable).set({ polymarketAutoTrade: enabled }).where(eq(usersTable.id, userId));
}

export async function getOpenDemoPosition(targetBoxId: number): Promise<DemoPosition | null> {
  const [row] = await db.select().from(demoPositionsTable).where(eq(demoPositionsTable.targetBoxId, targetBoxId));
  return row ?? null;
}

export async function openDemoPosition(input: {
  targetBoxId: number;
  userId: number;
  symbol: string;
  side: "Buy" | "Sell";
  qty: string;
  entryPrice: string;
  leverage: number;
}): Promise<void> {
  await db.insert(demoPositionsTable).values(input).onConflictDoNothing();
}

export async function closeDemoPosition(targetBoxId: number): Promise<void> {
  await db.delete(demoPositionsTable).where(eq(demoPositionsTable.targetBoxId, targetBoxId));
}

export async function getAllUsersWithPolymarketWallets(): Promise<(User & { polymarketAddress: string | null })[]> {
  const rows = await db
    .select()
    .from(usersTable)
    .leftJoin(polymarketWalletsTable, eq(polymarketWalletsTable.userId, usersTable.id));
  return rows.map((r) => ({ ...r.users, polymarketAddress: r.polymarket_wallets?.address ?? null }));
}

export async function lockUser(userId: number, hours: number) {
  const until = new Date(Date.now() + hours * 60 * 60 * 1000);
  await db.update(usersTable).set({ isLocked: true, lockedUntil: until }).where(eq(usersTable.id, userId));
}

export async function createTargetBox(values: typeof targetBoxesTable.$inferInsert): Promise<TargetBox> {
  const [row] = await db.insert(targetBoxesTable).values(values).returning();
  if (!row) throw new Error("Failed to create target box");
  return row;
}

export async function getActiveTargetBoxesForUser(userId: number): Promise<TargetBox[]> {
  return db.query.targetBoxesTable.findMany({
    where: and(eq(targetBoxesTable.userId, userId), eq(targetBoxesTable.status, "active")),
  });
}

export async function getAllActiveTargetBoxes(): Promise<(TargetBox & { user: User })[]> {
  const rows = await db
    .select()
    .from(targetBoxesTable)
    .innerJoin(usersTable, eq(targetBoxesTable.userId, usersTable.id))
    .where(eq(targetBoxesTable.status, "active"));
  return rows.map((r) => ({ ...r.target_boxes, user: r.users }));
}

export async function getAllTargetBoxesWithUsers(): Promise<(TargetBox & { user: User })[]> {
  const rows = await db.select().from(targetBoxesTable).innerJoin(usersTable, eq(targetBoxesTable.userId, usersTable.id));
  return rows.map((r) => ({ ...r.target_boxes, user: r.users }));
}

export async function updateTargetBoxStatus(id: number, status: TargetBox["status"]) {
  await db
    .update(targetBoxesTable)
    .set({ status, completedAt: status === "active" ? null : new Date() })
    .where(eq(targetBoxesTable.id, id));
}

export async function updateTargetBoxPnl(id: number, realizedPnl: string) {
  await db.update(targetBoxesTable).set({ realizedPnl }).where(eq(targetBoxesTable.id, id));
}

export async function resetTargetBoxDay(id: number, dayStartBalance: string) {
  await db
    .update(targetBoxesTable)
    .set({ dayStartBalance, dayStartedAt: new Date() })
    .where(eq(targetBoxesTable.id, id));
}

export async function updateLeverageCap(id: number, leverageCap: number) {
  await db.update(targetBoxesTable).set({ leverageCap }).where(eq(targetBoxesTable.id, id));
}

export async function logRiskEvent(targetBoxId: number, eventType: string, details: unknown) {
  await db.insert(riskEventsTable).values({ targetBoxId, eventType, details: details as never });
}

export async function logTrade(values: typeof tradesTable.$inferInsert) {
  await db.insert(tradesTable).values(values);
}

/** Closed trades across all users since a given timestamp — used for the daily P&L digest. */
export async function getClosedTradesSince(since: Date): Promise<(typeof tradesTable.$inferSelect & { userId: number })[]> {
  const rows = await db
    .select()
    .from(tradesTable)
    .innerJoin(targetBoxesTable, eq(tradesTable.targetBoxId, targetBoxesTable.id))
    .where(and(eq(tradesTable.status, "closed")));
  return rows
    .map((r) => ({ ...r.trades, userId: r.target_boxes.userId }))
    .filter((t) => t.closedAt && t.closedAt.getTime() >= since.getTime());
}

export async function getTradesForBox(targetBoxId: number) {
  return db.query.tradesTable.findMany({
    where: eq(tradesTable.targetBoxId, targetBoxId),
    orderBy: [desc(tradesTable.createdAt)],
    limit: 20,
  });
}

export async function getSubscriptionForUser(userId: number): Promise<Subscription | undefined> {
  return db.query.subscriptionsTable.findFirst({ where: eq(subscriptionsTable.userId, userId) });
}

export async function createSubscription(values: typeof subscriptionsTable.$inferInsert): Promise<Subscription> {
  const [row] = await db.insert(subscriptionsTable).values(values).returning();
  if (!row) throw new Error("Failed to create subscription");
  return row;
}

export async function activateSubscription(
  id: number,
  txHash: string,
  amountPaid: number,
  expiresAt: Date,
): Promise<void> {
  await db
    .update(subscriptionsTable)
    .set({ status: "active", lastTxHash: txHash, amountPaidUsdt: String(amountPaid), activatedAt: new Date(), expiresAt })
    .where(eq(subscriptionsTable.id, id));
}

export async function activateSubscriptionByBtc(
  id: number,
  txHash: string,
  amountPaidUsdtEquivalent: number,
  expiresAt: Date,
): Promise<void> {
  await db
    .update(subscriptionsTable)
    .set({
      status: "active",
      lastBtcTxHash: txHash,
      amountPaidUsdt: String(amountPaidUsdtEquivalent),
      activatedAt: new Date(),
      expiresAt,
    })
    .where(eq(subscriptionsTable.id, id));
}

export async function setSubscriptionTier(
  id: number,
  tier: Subscription["tier"],
  planPriceUsdt: string,
): Promise<Subscription> {
  const [row] = await db
    .update(subscriptionsTable)
    .set({ tier, planPriceUsdt })
    .where(eq(subscriptionsTable.id, id))
    .returning();
  if (!row) throw new Error("Failed to update subscription tier");
  return row;
}

export async function setSubscriptionPreferredMethod(
  id: number,
  preferredMethod: Subscription["preferredMethod"],
): Promise<void> {
  await db.update(subscriptionsTable).set({ preferredMethod }).where(eq(subscriptionsTable.id, id));
}

export async function expireSubscription(id: number): Promise<void> {
  await db.update(subscriptionsTable).set({ status: "expired" }).where(eq(subscriptionsTable.id, id));
}

export async function grantFreeSubscription(userId: number, days: number): Promise<Subscription> {
  const existing = await db.query.subscriptionsTable.findFirst({
    where: eq(subscriptionsTable.userId, userId),
  });
  const now = new Date();
  if (existing) {
    // Stack on top of existing expiry (or from now if already expired)
    const currentExpiry = existing.expiresAt && existing.expiresAt > now ? existing.expiresAt : now;
    const newExpiry = new Date(currentExpiry.getTime() + days * 24 * 60 * 60 * 1000);
    const [row] = await db
      .update(subscriptionsTable)
      .set({ status: "active", activatedAt: now, expiresAt: newExpiry, amountPaidUsdt: "0" })
      .where(eq(subscriptionsTable.id, existing.id))
      .returning();
    if (!row) throw new Error("Failed to grant free subscription");
    return row;
  }
  // No subscription record at all — user hasn't run /start yet or sub was never created.
  // Insert a fresh one.
  const expiresAt = new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
  // We need tronAddress etc — use a placeholder; subscription.ts creates proper ones on first /subscribe
  const [row] = await db
    .insert(subscriptionsTable)
    .values({
      userId,
      status: "active",
      activatedAt: now,
      expiresAt,
      amountPaidUsdt: "0",
      tronAddress: "pending_first_subscribe",
      derivationIndex: -1, // placeholder — proper address created on first /subscribe
      planPriceUsdt: "0",
      tier: "scout",
    })
    .returning();
  if (!row) throw new Error("Failed to insert free subscription for new user");
  return row;
}

export async function getAllUsersWithSubscriptions(): Promise<(User & { subscription: Subscription | null })[]> {
  const users = await db.select().from(usersTable).orderBy(desc(usersTable.id));
  const subs = await db.select().from(subscriptionsTable);
  const subByUserId = new Map(subs.map((s) => [s.userId, s]));
  return users.map((u) => ({ ...u, subscription: subByUserId.get(u.id) ?? null }));
}

export async function getAllActiveOrPendingSubscriptions(): Promise<(Subscription & { user: User })[]> {
  const rows = await db
    .select()
    .from(subscriptionsTable)
    .innerJoin(usersTable, eq(subscriptionsTable.userId, usersTable.id));
  return rows
    .map((r) => ({ ...r.subscriptions, user: r.users }))
    .filter((s) => s.status !== "expired");
}

export async function getBotSettings(): Promise<BotSettings> {
  const existing = await db.query.botSettingsTable.findFirst();
  if (existing) return existing as any;
  const [created] = await db.insert(botSettingsTable).values({ id: 1 }).returning();
  if (!created) throw new Error("Failed to initialize bot settings");
  return created;
}

export async function updateBotSettings(patch: Partial<typeof botSettingsTable.$inferInsert>): Promise<BotSettings> {
  const current = await getBotSettings();
  const [updated] = await db
    .update(botSettingsTable)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(botSettingsTable.id, current.id))
    .returning();
  if (!updated) throw new Error("Failed to update bot settings");
  return updated;
}

export async function updateSpyAlertState(headline: string): Promise<void> {
  await updateBotSettings({ lastSpyHeadline: headline, lastSpyAlertAt: new Date() });
}

export async function saveNote(userId: number, content: string): Promise<SavedNote> {
  const [row] = await db.insert(savedNotesTable).values({ userId, content }).returning();
  if (!row) throw new Error("Failed to save note");
  return row;
}

export async function getSavedNotesForUser(userId: number, limit = 10): Promise<SavedNote[]> {
  return db.query.savedNotesTable.findMany({
    where: eq(savedNotesTable.userId, userId),
    orderBy: [desc(savedNotesTable.createdAt)],
    limit,
  });
}

export async function createToolRequest(
  summary: string,
  reason: string,
  requestedByTelegramId: number,
): Promise<ToolRequest> {
  const [row] = await db
    .insert(toolRequestsTable)
    .values({ summary, reason, requestedByTelegramId })
    .returning();
  if (!row) throw new Error("Failed to create tool request");
  return row;
}

export async function getToolRequest(id: number): Promise<ToolRequest | undefined> {
  return db.query.toolRequestsTable.findFirst({ where: eq(toolRequestsTable.id, id) });
}

export async function resolveToolRequest(id: number, status: "approved" | "denied"): Promise<ToolRequest> {
  const [row] = await db
    .update(toolRequestsTable)
    .set({ status, respondedAt: new Date() })
    .where(eq(toolRequestsTable.id, id))
    .returning();
  if (!row) throw new Error("Failed to resolve tool request");
  return row;
}

// ─────────────────────────────────────────────────────────────────────────────
// Referral / invite program
// ─────────────────────────────────────────────────────────────────────────────

/** Generates a short, human-shareable referral code and guarantees uniqueness. */
export async function ensureReferralCode(userId: number): Promise<string> {
  const existing = await db.query.usersTable.findFirst({ where: eq(usersTable.id, userId) });
  if (existing?.referralCode) return existing.referralCode;

  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no ambiguous chars
  for (let attempt = 0; attempt < 10; attempt++) {
    let code = "";
    for (let i = 0; i < 6; i++) code += alphabet[Math.floor(Math.random() * alphabet.length)];
    const clash = await db.query.usersTable.findFirst({ where: eq(usersTable.referralCode, code) });
    if (!clash) {
      await db.update(usersTable).set({ referralCode: code }).where(eq(usersTable.id, userId));
      return code;
    }
  }
  throw new Error("Failed to generate a unique referral code");
}

export async function getUserByReferralCode(code: string): Promise<User | undefined> {
  return db.query.usersTable.findFirst({ where: eq(usersTable.referralCode, code.trim().toUpperCase()) });
}

export async function setReferredBy(userId: number, referrerUserId: number): Promise<void> {
  await db.update(usersTable).set({ referredByUserId: referrerUserId }).where(eq(usersTable.id, userId));
}

/**
 * Atomically flips referralRewardGranted from false -> true. Returns true only if this call
 * was the one that flipped it (i.e. the caller "won" the race and should grant the reward).
 * Guards against double-granting when multiple activation checks run concurrently.
 */
export async function claimReferralReward(userId: number): Promise<boolean> {
  const [updated] = await db
    .update(usersTable)
    .set({ referralRewardGranted: true })
    .where(and(eq(usersTable.id, userId), eq(usersTable.referralRewardGranted, false)))
    .returning();
  return Boolean(updated);
}

/** Roll back a claim if granting the reward failed after claiming, so a later retry can succeed. */
export async function unclaimReferralReward(userId: number): Promise<void> {
  await db.update(usersTable).set({ referralRewardGranted: false }).where(eq(usersTable.id, userId));
}

export interface ReferralLeaderEntry {
  userId: number;
  internalCode: string;
  username: string | null;
  firstName: string | null;
  referralCount: number;
  referralCode: string | null;
}

/** Referral leaderboard — users sorted by how many people they've brought in. */
export async function getReferralLeaderboard(): Promise<ReferralLeaderEntry[]> {
  // Get all users who have been referred by someone
  const referred = await db.select({
    referrerId: usersTable.referredByUserId,
  }).from(usersTable).where(isNotNull(usersTable.referredByUserId));

  // Count per referrer
  const counts = new Map<number, number>();
  for (const r of referred) {
    if (r.referrerId) counts.set(r.referrerId, (counts.get(r.referrerId) ?? 0) + 1);
  }
  if (counts.size === 0) return [];

  // Fetch referrer details
  const referrerIds = [...counts.keys()];
  const users = await db.select({
    id: usersTable.id,
    username: usersTable.username,
    firstName: usersTable.firstName,
    referralCode: usersTable.referralCode,
  }).from(usersTable).where(
    sql`${usersTable.id} = ANY(ARRAY[${sql.join(referrerIds.map(id => sql`${id}`), sql`, `)}]::int[])`
  );

  return users
    .map((u) => ({
      userId: u.id,
      internalCode: internalCodeFor(u.id),
      username: u.username,
      firstName: u.firstName,
      referralCode: u.referralCode,
      referralCount: counts.get(u.id) ?? 0,
    }))
    .sort((a, b) => b.referralCount - a.referralCount);
}

export async function countReferralsForUser(userId: number): Promise<number> {
  const rows = await db.select().from(usersTable).where(eq(usersTable.referredByUserId, userId));
  return rows.length;
}

export async function getStats(): Promise<{ totalUsers: number; activeSubs: number; activeBoxes: number }> {
  const users = await db.select().from(usersTable);
  const subs = await db.select().from(subscriptionsTable);
  const boxes = await db.select().from(targetBoxesTable);
  return {
    totalUsers: users.length,
    activeSubs: subs.filter((s) => s.status === "active").length,
    activeBoxes: boxes.filter((b) => b.status === "active").length,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Memory & Conversation History
// ─────────────────────────────────────────────────────────────────────────────

export async function storeMemory(
  userId: number | null,
  content: string,
  memoryType: "fact" | "preference" | "context" = "fact",
): Promise<Memory> {
  const [row] = await db
    .insert(memoryTable)
    .values({ userId: userId ?? undefined, content, memoryType })
    .returning();
  if (!row) throw new Error("Failed to store memory");
  return row;
}

export async function getMemoriesForUser(userId: number, limit = 8): Promise<Memory[]> {
  // Fetch user-specific memories
  const userMemories = await db
    .select()
    .from(memoryTable)
    .where(eq(memoryTable.userId, userId))
    .orderBy(desc(memoryTable.updatedAt))
    .limit(limit);
  // Also fetch global memories (userId IS NULL)
  const globalMemories = await db
    .select()
    .from(memoryTable)
    .where(isNull(memoryTable.userId))
    .orderBy(desc(memoryTable.updatedAt))
    .limit(Math.max(2, Math.floor(limit / 4)));
  // Merge, deduplicate by id, sort by updatedAt, cap at limit
  const seen = new Set<number>();
  const merged: Memory[] = [];
  for (const m of [...userMemories, ...globalMemories]) {
    if (!seen.has(m.id)) { seen.add(m.id); merged.push(m); }
  }
  merged.sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
  return merged.slice(0, limit);
}

/**
 * RAG retrieval — finds memories and recent conversation turns relevant to
 * the current query using PostgreSQL full-text search (ts_vector).
 * Falls back to ILIKE if the query has no useful lexemes.
 * Inject the returned strings into the system prompt for grounded, persistent memory.
 */
export async function ragSearch(
  userId: number,
  query: string,
  limit = 6,
): Promise<string[]> {
  try {
    // Full-text search over memories
    const memRows = await db
      .select({ content: memoryTable.content })
      .from(memoryTable)
      .where(
        and(
          or(eq(memoryTable.userId, userId), isNull(memoryTable.userId)),
          sql`to_tsvector('english', ${memoryTable.content}) @@ plainto_tsquery('english', ${query})`,
        ),
      )
      .orderBy(sql`ts_rank(to_tsvector('english', ${memoryTable.content}), plainto_tsquery('english', ${query})) DESC`)
      .limit(limit);

    // Full-text search over recent conversation (last 200 turns)
    const convoRows = await db
      .select({ content: conversationHistoryTable.content })
      .from(conversationHistoryTable)
      .where(
        and(
          eq(conversationHistoryTable.userId, userId),
          sql`to_tsvector('english', ${conversationHistoryTable.content}) @@ plainto_tsquery('english', ${query})`,
        ),
      )
      .orderBy(desc(conversationHistoryTable.id))
      .limit(limit);

    const results = [
      ...memRows.map((r) => r.content),
      ...convoRows.map((r) => r.content),
    ];

    // Deduplicate and return
    return [...new Set(results)].slice(0, limit);
  } catch {
    // plainto_tsquery can fail on very short/symbol-only queries — fallback to ILIKE
    try {
      const like = `%${query.slice(0, 100)}%`;
      const rows = await db
        .select({ content: memoryTable.content })
        .from(memoryTable)
        .where(
          and(
            or(eq(memoryTable.userId, userId), isNull(memoryTable.userId)),
            sql`${memoryTable.content} ILIKE ${like}`,
          ),
        )
        .limit(limit);
      return rows.map((r) => r.content);
    } catch {
      return [];
    }
  }
}

export async function appendConversationTurn(
  userId: number,
  userMessage: string,
  assistantReply: string,
  // maxHistory is ONLY the prompt window limit — we never delete rows.
  // AJIKE remembers forever; we just inject the latest N pairs into each prompt.
  _maxHistory = 30,
): Promise<void> {
  // Insert both turns atomically — full history is kept forever in the DB.
  await db.insert(conversationHistoryTable).values([
    { userId, role: "user", content: userMessage },
    { userId, role: "assistant", content: assistantReply },
  ]);
}

export async function getConversationHistory(userId: number, limit = 12): Promise<ConversationHistory[]> {
  // Return oldest-first for prompt injection
  const rows = await db
    .select()
    .from(conversationHistoryTable)
    .where(eq(conversationHistoryTable.userId, userId))
    .orderBy(desc(conversationHistoryTable.id))
    .limit(limit * 2);
  return rows.reverse();
}

// ─────────────────────────────────────────────────────────────────────────────
// Voice settings — AJIKE native (Groq-only)
// ─────────────────────────────────────────────────────────────────────────────

export async function setAjikeVoiceId(userId: number, voiceId: string): Promise<void> {
  await db.update(usersTable).set({ elevenLabsVoiceId: voiceId }).where(eq(usersTable.id, userId)); // DB column name — kept for migration safety
}

export async function setVoiceRepliesEnabled(userId: number, enabled: boolean): Promise<void> {
  await db.update(usersTable).set({ voiceRepliesEnabled: enabled }).where(eq(usersTable.id, userId));
}

export async function setVoiceSettings(
  userId: number,
  voiceId: string,
  enabled: boolean,
): Promise<void> {
  await db
    .update(usersTable)
    .set({ elevenLabsVoiceId: voiceId, voiceRepliesEnabled: enabled }) // DB column name — kept for migration safety
    .where(eq(usersTable.id, userId));
}

// ─────────────────────────────────────────────────────────────────────────────
// Autonomous decisions log
// ─────────────────────────────────────────────────────────────────────────────

export async function storeAutonomousDecision(values: typeof autonomousDecisionsTable.$inferInsert) {
  await db.insert(autonomousDecisionsTable).values(values);
}

export async function getRecentDecisionsForUser(userId: number, limit = 10) {
  return db
    .select()
    .from(autonomousDecisionsTable)
    .where(eq(autonomousDecisionsTable.userId, userId))
    .orderBy(desc(autonomousDecisionsTable.createdAt))
    .limit(limit);
}

// ─────────────────────────────────────────────────────────────────────────────
// Multi-platform trading helpers
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Toggle per-user auto-trade opt-in for a specific execution platform.
 * Requires the corresponding admin kill switch in bot_settings to also be on
 * before any real orders are placed — both gates must be open.
 */
export async function setPlatformAutoTrade(
  userId: number,
  platform: "gmx" | "hyperliquid" | "kalshi",
  enabled: boolean,
): Promise<void> {
  const col =
    platform === "gmx"
      ? { gmxAutoTrade: enabled }
      : platform === "hyperliquid"
        ? { hyperliquidAutoTrade: enabled }
        : { kalshiAutoTrade: enabled };
  await db.update(usersTable).set(col).where(eq(usersTable.id, userId));
}

/**
 * Store encrypted Kalshi credentials for a user.
 * Use the same encryptSecret() function used for Bybit keys — the encryption
 * key is BYBIT_KEY_ENCRYPTION_SECRET (shared across all credential types).
 */
export async function setKalshiCredentials(
  userId: number,
  emailEnc: string,
  passwordEnc: string,
): Promise<void> {
  await db
    .update(usersTable)
    .set({ kalshiEmailEnc: emailEnc, kalshiPasswordEnc: passwordEnc })
    .where(eq(usersTable.id, userId));
}

/** Returns encrypted Kalshi credentials for a user, or null if not linked. */
export async function getKalshiCredentials(
  userId: number,
): Promise<{ emailEnc: string; passwordEnc: string } | null> {
  const user = await getUserById(userId);
  if (!user?.kalshiEmailEnc || !user?.kalshiPasswordEnc) return null;
  return { emailEnc: user.kalshiEmailEnc, passwordEnc: user.kalshiPasswordEnc };
}
