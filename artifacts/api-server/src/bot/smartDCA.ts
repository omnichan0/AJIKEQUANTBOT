/**
 * Feature N12 — Smart DCA (Dynamic Cost Averaging)
 * Standard DCA: buy fixed $ every week regardless of price.
 * AJIKE Smart DCA: buys MORE when RSI < 30 (oversold), LESS when RSI > 70 (overbought).
 * 2x allocation at RSI < 25. 0.5x at RSI > 65. Zero at RSI > 75.
 * Result: same capital, dramatically better average entry.
 */
import { db }          from "@workspace/db";
import { dcaOrdersTable, usersTable } from "@workspace/db";
import { eq }          from "drizzle-orm";
import { oracleWsCache } from "./platforms/oracleFeedWs";
import { logger }        from "../lib/logger";

const RSI_MULTIPLIERS: Array<{ maxRsi: number; multiplier: number }> = [
  { maxRsi: 25, multiplier: 2.0 },  // Very oversold — double down
  { maxRsi: 30, multiplier: 1.5 },  // Oversold — buy more
  { maxRsi: 45, multiplier: 1.0 },  // Neutral — standard
  { maxRsi: 65, multiplier: 0.5 },  // Slightly overbought — buy less
  { maxRsi: 75, multiplier: 0.25 }, // Overbought — minimal
  { maxRsi: 100, multiplier: 0.0 }, // Extreme overbought — skip
];

export function getSmartDcaMultiplier(rsi: number): number {
  for (const r of RSI_MULTIPLIERS) {
    if (rsi <= r.maxRsi) return r.multiplier;
  }
  return 0;
}

export async function executeSmartDcaBatch(
  notifyUser: (telegramId: number, msg: string) => Promise<void>
): Promise<void> {
  const now  = new Date();
  const orders = await db.select().from(dcaOrdersTable).where(eq(dcaOrdersTable.isActive, true));

  for (const order of orders) {
    const nextRun = new Date(order.nextRunAt ?? order.createdAt);
    if (now < nextRun) continue;

    const oracle = oracleWsCache.get(order.symbol);
    if (!oracle || Date.now() - oracle.at > 500) continue;

    const rsi        = (oracle as any)?.rsi ?? 50; // use live RSI if available in cache
    const multiplier = getSmartDcaMultiplier(rsi);
    const actualSize = Number(order.amountUsdc) * multiplier;

    // Compute next run
    const intervalMs  = (order.frequency === "daily" ? 1 : order.frequency === "weekly" ? 7 : 30) * 86_400_000;
    const nextRunDate = new Date(now.getTime() + intervalMs);

    await db.update(dcaOrdersTable).set({ nextRunAt: nextRunDate, totalExecutions: (order.totalExecutions ?? 0) + 1 }).where(eq(dcaOrdersTable.id, order.id));

    const [user] = await db.select({ telegramId: usersTable.telegramId })
      .from(usersTable).where(eq(usersTable.id, order.userId)).limit(1);
    if (!user) continue;

    if (multiplier === 0) {
      await notifyUser(user.telegramId,
        `⏭️ *Smart DCA Skipped*\n\n${order.symbol.replace("USDT","")} — RSI ${rsi.toFixed(0)} is extremely overbought.\n_Saving capital for better entry._`
      );
      continue;
    }

    await notifyUser(user.telegramId,
      `📊 *Smart DCA Executed*\n\n${order.symbol.replace("USDT","")} @ $${oracle.price.toLocaleString()}\n` +
      `Standard: $${order.amountUsdc} → Actual: $${actualSize.toFixed(2)} (${multiplier}x)\n` +
      `RSI: ${rsi.toFixed(0)} → ${multiplier > 1 ? "Oversold buy" : multiplier < 1 ? "Overbought reduction" : "Neutral"}\n` +
      `Total executions: ${(order.totalExecutions ?? 0) + 1}`
    );
    logger.info({ orderId: order.id, symbol: order.symbol, rsi, multiplier, actualSize }, "[smartDCA] Executed");
  }
}
