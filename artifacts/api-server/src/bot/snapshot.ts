/**
 * /snapshot — one-shot portfolio summary for the user
 * Sent to Telegram + WhatsApp if linked
 *
 * Contains:
 *   - EVM USDC balance
 *   - TRON USDT balance
 *   - Open positions summary
 *   - Today's P&L
 *   - Active target boxes
 *   - Subscription status
 *   - Demo mode status
 */

import { db }                  from "@workspace/db";
import { tradesTable, targetBoxesTable, subscriptionsTable } from "@workspace/db";
import { eq, and, gte }        from "drizzle-orm";
import { deriveWallet }   from "./wallet/multichain";
import { getUsdcBalance }      from "./wallet/evm";
import { logger }              from "../lib/logger";
import type { User }           from "@workspace/db";

export async function buildSnapshot(user: User): Promise<string> {
  try {
    const wallets   = deriveWallet(user.telegramId);
    const today     = new Date(); today.setHours(0,0,0,0);

    const [usdcBal, openTrades, todayTrades, boxes, sub] = await Promise.allSettled([
      getUsdcBalance((wallets as any)?.evm?.address),
      db.select().from(tradesTable)
        .innerJoin(targetBoxesTable, eq(tradesTable.targetBoxId, targetBoxesTable.id))
        .where(and(eq(targetBoxesTable.userId, user.id), eq(tradesTable.status, "open"))),
      db.select().from(tradesTable)
        .innerJoin(targetBoxesTable, eq(tradesTable.targetBoxId, targetBoxesTable.id))
        .where(and(
          eq(targetBoxesTable.userId, user.id),
          gte(tradesTable.closedAt, today),
        )),
      db.select().from(targetBoxesTable)
        .where(and(eq(targetBoxesTable.userId, user.id), eq(targetBoxesTable.status, "active"))),
      db.select().from(subscriptionsTable)
        .where(eq(subscriptionsTable.userId, user.id))
        .orderBy(subscriptionsTable.expiresAt)
        .limit(1),
    ]);

    const usdc     = usdcBal.status === "fulfilled" ? usdcBal.value : 0;
    const opens    = openTrades.status === "fulfilled" ? openTrades.value : [];
    const today_t  = todayTrades.status === "fulfilled" ? todayTrades.value : [];
    const boxList  = boxes.status === "fulfilled" ? boxes.value : [];
    const subRow   = sub.status === "fulfilled" && sub.value.length > 0 ? sub.value[0] : null;

    const todayPnl = today_t.reduce((sum, t) => sum + Number(t.trades.pnl ?? 0), 0);
    const pnlSign  = todayPnl >= 0 ? "+" : "";

    const subLine  = subRow
      ? `✅ Active — expires ${new Date((subRow as any)?.subscriptions?.expiresAt).toLocaleDateString()}`
      : "⚠️ No active subscription";

    const boxLines = boxList.length === 0
      ? "No active boxes"
      : boxList.slice(0, 3).map((b: any) => {
          const cap    = Number(b.capital);
          const goal   = Number(b.targetGoal);
          const pnl    = Number(b.realizedPnl ?? 0);
          const pct    = goal > 0 ? Math.min(100, Math.round((pnl / (goal - cap)) * 100)) : 0;
          return `  • ${b.purpose}: ${pct}% to goal`;
        }).join("\n");

    const openLine = opens.length === 0
      ? "No open positions"
      : opens.slice(0, 3).map((t: any) =>
          `  • ${t.trades.symbol} ${t.trades.side} @ $${Number(t.trades.entryPrice).toLocaleString()}`
        ).join("\n");

    return (
      `📊 *AJIKE Daily Snapshot*\n` +
      `${new Date().toUTCString().slice(0, 16)}\n\n` +
      `💼 *Wallet*\n` +
      `  EVM USDC: $${usdc.toFixed(2)}\n\n` +
      `📈 *Today's P&L*\n` +
      `  ${pnlSign}$${Math.abs(todayPnl).toFixed(2)} USDT\n\n` +
      `🎯 *Target Boxes*\n${boxLines}\n\n` +
      `⚡ *Open Positions*\n${openLine}\n\n` +
      `🔑 *Subscription*\n  ${subLine}\n` +
      (user.demoMode ? "\n🧪 Demo Mode: ON" : "")
    );
  } catch (err) {
    logger.error({ err }, "[snapshot] Build failed");
    return "⚠️ Could not build snapshot right now — try again shortly.";
  }
}

export function buildDailyBriefing(..._args: unknown[]): unknown { return null; }
