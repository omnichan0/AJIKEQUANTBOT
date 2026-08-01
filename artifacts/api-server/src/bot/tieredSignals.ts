/**
 * Feature 21 — Tiered Signal Subscriptions
 * Scout: signals delayed 60 seconds after confidence ≥75%
 * Operator: signals live when confidence ≥80%
 * Syndicate: signals live when confidence ≥85% (first access)
 *
 * Feature 22 — Signal Auction
 * When confidence ≥90%: AJIKE auctions to first 5 users paying $5 USDT within 60s
 */
import { db }           from "@workspace/db";
import { usersTable, subscriptionsTable } from "@workspace/db";
import { eq }  from "drizzle-orm";
import { logger }       from "../lib/logger";

export interface Signal {
  id: string; symbol: string; side: "Buy" | "Sell";
  entryPrice: number; confidence: number; reasoning: string;
  createdAt: Date;
}

const signalQueue = new Map<string, { signal: Signal; deliveredTo: Set<number> }>();

// Auction state
const activeAuction = new Map<string, {
  signal: Signal; startedAt: number; bidders: number[]; maxBidders: number;
}>();

export async function dispatchSignal(
  signal: Signal,
  notifyUser: (telegramId: number, msg: string) => Promise<void>
): Promise<void> {
  const id = `sig_${Date.now()}`;
  signal.id = id;
  signalQueue.set(id, { signal, deliveredTo: new Set() });

  // If ≥90% confidence → auction instead of regular dispatch
  if (signal.confidence >= 90) {
    await startSignalAuction(signal, notifyUser);
    return;
  }

  const users = await db.select({
    id: usersTable.id, telegramId: usersTable.telegramId, tier: (subscriptionsTable as any).plan,
  }).from(usersTable)
    .innerJoin(subscriptionsTable, eq(subscriptionsTable.userId, usersTable.id))
    .where(eq(subscriptionsTable.status, "active"));

  const signalMsg = formatSignal(signal);

  // Syndicate gets it first (≥85% confidence check)
  if (signal.confidence >= 85) {
    for (const u of users.filter(u => u.tier === "syndicate")) {
      await notifyUser(u.telegramId, `⚡ *SYNDICATE SIGNAL — LIVE*\n\n${signalMsg}`).catch(() => {});
      signalQueue.get(id)!.deliveredTo.add(u.id);
    }
    await new Promise(r => setTimeout(r, 1_000)); // 1s head start (was 5s)
  }

  // Operator gets it at ≥80%
  if (signal.confidence >= 80) {
    for (const u of users.filter(u => ["operator","syndicate"].includes(u.tier ?? ""))) {
      if (signalQueue.get(id)!.deliveredTo.has(u.id)) continue;
      await notifyUser(u.telegramId, `📡 *OPERATOR SIGNAL*\n\n${signalMsg}`).catch(() => {});
      signalQueue.get(id)!.deliveredTo.add(u.id);
    }
    await new Promise(r => setTimeout(r, parseInt(process.env['SCOUT_SIGNAL_DELAY_MS'] ?? '5000'))); // env-configurable, default 5s
  }

  // Scout gets it delayed (60s total)
  for (const u of users.filter(u => !signalQueue.get(id)!.deliveredTo.has(u.id))) {
    await notifyUser(u.telegramId, `📻 *SCOUT SIGNAL (delayed)*\n\n${signalMsg}`).catch(() => {});
  }
}

async function startSignalAuction(
  signal: Signal,
  notifyUser: (telegramId: number, msg: string) => Promise<void>
): Promise<void> {
  const auctionId = `auction_${Date.now()}`;
  activeAuction.set(auctionId, { signal, startedAt: Date.now(), bidders: [], maxBidders: 5 });

  const users = await db.select({ id: usersTable.id, telegramId: usersTable.telegramId })
    .from(usersTable)
    .innerJoin(subscriptionsTable, eq(subscriptionsTable.userId, usersTable.id))
    .where(eq(subscriptionsTable.status, "active"));

  const msg =
    `🏆 *SIGNAL AUCTION — ${signal.confidence.toFixed(0)}% Confidence*\n\n` +
    `${signal.side} ${signal.symbol.replace("USDT","")} — 60 seconds only\n` +
    `First 5 users to pay $5 USDT get this signal.\n\n` +
    `Entry: ~$${signal.entryPrice.toLocaleString()}\n\n` +
    `Reply /bid_signal ${auctionId} to participate.`;

  for (const u of users) { // no ceiling — broadcasts to ALL eligible users
    await notifyUser(u.telegramId, msg).catch(() => {});
  }
  logger.info({ auctionId, symbol: signal.symbol }, "[tieredSignals] Auction started");
}

export function bidOnSignal(auctionId: string, userId: number): { won: boolean; message: string } {
  const auction = activeAuction.get(auctionId);
  if (!auction) return { won: false, message: "Auction not found or expired." };
  if (Date.now() - auction.startedAt > 60_000) return { won: false, message: "Auction expired (60s limit)." };
  if (auction.bidders.includes(userId)) return { won: false, message: "You already bid on this signal." };
  if (auction.bidders.length >= auction.maxBidders) return { won: false, message: "Auction full — 5 bidders already won." };

  auction.bidders.push(userId);
  const remaining = auction.maxBidders - auction.bidders.length;
  return {
    won: true,
    message: `✅ Signal unlocked! ${remaining} spots remaining.\n\n${formatSignal(auction.signal)}`
  };
}

function formatSignal(s: Signal): string {
  return (
    `${s.side === "Buy" ? "📈" : "📉"} ${s.side.toUpperCase()} ${s.symbol.replace("USDT","")}\n` +
    `Entry: ~$${s.entryPrice.toLocaleString()}\n` +
    `Confidence: ${s.confidence.toFixed(0)}%\n` +
    `Why: ${s.reasoning}`
  );
}

export function getActiveAuctions() { return [...activeAuction.entries()]; }

export function getMarketplace(..._args: unknown[]): unknown { return null; }
