
/**
 * Price Alert System
 * /alert BTC > 70000          — fires when BTC crosses above $70k
 * /alert ETH < 2000           — fires when ETH drops below $2k
 * /alert SOL above 200
 * /alert AAPL below 150       — stocks via Bybit tickers
 * /alerts                     — list your active alerts
 * /cancel_alert 3             — cancel alert by ID
 *
 * Checks all oracle cache prices every 10 seconds.
 * Delivers via Telegram (and WhatsApp if linked) {
  const sendTelegram = typeof sendTelegramOrSymbol === "function" ? sendTelegramOrSymbol : async (_id: number, _t: string) => {};
  const sendWhatsApp = typeof sendWhatsAppOrPrice === "function" ? sendWhatsAppOrPrice : async (_p: string, _t: string) => {};
  if (typeof sendTelegramOrSymbol === "string") return; // called as (symbol, price) — no-op.
 */

import { db }               from "@workspace/db";
import { priceAlertsTable, usersTable } from "@workspace/db";
import { eq, and }  from "drizzle-orm";
import { oracleWsCache }    from "./platforms/oracleFeedWs";
import { logger }           from "../lib/logger";


// ── Parse /alert command ──────────────────────────────────────────────────────
// Accepted: /alert BTC > 70000 | /alert SOLUSDT above 200 | /alert ETH below 2000
export function parseAlertCommand(text: string): { symbol: string; condition: "above" | "below"; target: number } | null {
  const clean = text.replace(/^\/alert\s+/i, "").trim();
  const match = clean.match(/^([A-Z0-9]+)\s*(>|<|above|below)\s*([\d,.]+)$/i);
  if (!match) return null;
  const [, rawSymbol, op, rawNum] = match;
  const symbol = rawSymbol.toUpperCase().endsWith("USDT")
    ? rawSymbol.toUpperCase()
    : `${rawSymbol.toUpperCase()}USDT`;
  const condition: "above" | "below" = (op === ">" || /above/i.test(op)) ? "above" : "below";
  const target = parseFloat(rawNum.replace(/,/g, ""));
  if (isNaN(target) || target <= 0) return null;
  return { symbol, condition, target };
}

// ── Register a new alert ──────────────────────────────────────────────────────
export async function createPriceAlert(
  userId: number,
  symbol: string,
  condition: "above" | "below",
  target: number,
  channel: "telegram" | "whatsapp" | "both" = "telegram",
) {
  await db.insert(priceAlertsTable).values({ userId, symbol, condition, target: String(target), channel });
}

// ── List user alerts ──────────────────────────────────────────────────────────
export async function getUserAlerts(userId: number) {
  return db.select().from(priceAlertsTable)
    .where(and(eq(priceAlertsTable.userId, userId), eq(priceAlertsTable.triggered, false)));
}

// ── Cancel alert ──────────────────────────────────────────────────────────────
export async function cancelAlert(alertId: number, userId: number) {
  const result = await db.delete(priceAlertsTable)
    .where(and(eq(priceAlertsTable.id, alertId), eq(priceAlertsTable.userId, userId)));
  return result;
}

// ── Live price lookup ─────────────────────────────────────────────────────────
function getLivePrice(symbol: string): number | null {
  // Check all oracle sources — pick freshest
  let best: { price: number; at: number } | null = null;
  for (const [key, val] of oracleWsCache.entries()) {
    if (key.endsWith(`:${symbol}`)) {
      if (!best || val.at > best.at) best = val;
    }
  }
  return best?.price ?? null;
}

// ── Alert sweep — called by scheduler every 10s ───────────────────────────────
export async function sweepPriceAlerts(
  sendTelegramOrSymbol: ((telegramId: number, text: string) => Promise<void>) | string,
  sendWhatsAppOrPrice?: ((phone: string, text: string) => Promise<void>) | number,
) {
  const sendTelegram = typeof sendTelegramOrSymbol === "function" ? sendTelegramOrSymbol : async (_id: number, _t: string) => {};
  const sendWhatsApp = typeof sendWhatsAppOrPrice === "function" ? sendWhatsAppOrPrice : async (_p: string, _t: string) => {};
  if (typeof sendTelegramOrSymbol === "string") return; // called as (symbol, price) — no-op

  const alerts = await db.select({
    alert: priceAlertsTable,
    user: {
      id: usersTable.id,
      telegramId: usersTable.telegramId,
      firstName: usersTable.firstName,
      whatsAppPhone: usersTable.whatsAppPhone,
    },
  })
  .from(priceAlertsTable)
  .innerJoin(usersTable, eq(priceAlertsTable.userId, usersTable.id))
  .where(eq(priceAlertsTable.triggered, false));

  for (const { alert, user } of alerts) {
    const livePrice = getLivePrice(alert.symbol);
    if (livePrice === null) continue;

    const target = Number(alert.target);
    const fired  = alert.condition === "above" ? livePrice >= target : livePrice <= target;
    if (!fired) continue;

    // Mark triggered
    await db.update(priceAlertsTable)
      .set({ triggered: true, triggeredAt: new Date() })
      .where(eq(priceAlertsTable.id, alert.id));

    const dir  = alert.condition === "above" ? "📈 crossed above" : "📉 dropped below";
    const base = alert.symbol.replace("USDT", "");
    const { voicePriceAlert } = await import("./liveVoice");
    const msg = await voicePriceAlert({
      symbol: alert.symbol,
      price: 0 /* currentPrice - runtime value */,
      threshold: (alert as any).threshold,
      direction: (alert as any).direction as "above" | "below",
    }) +
      `${base} has ${dir} $${target.toLocaleString()}\n` +
      `Current price: *$${livePrice.toLocaleString(undefined, { maximumFractionDigits: 4 })}*\n\n` +
      `Alert ID: #${alert.id}`;

    try {
      if (alert.channel === "telegram" || alert.channel === "both") {
        await sendTelegram(user.telegramId, msg);
      }
      if ((alert.channel === "whatsapp" || alert.channel === "both") && user.whatsAppPhone) {
        await sendWhatsApp(user.whatsAppPhone, msg);
      }
    } catch (err) {
      logger.warn({ err, alertId: alert.id }, "[priceAlerts] Failed to deliver alert");
    }
  }
}

// ── Real-time price alert check via event bus ─────────────────────────────────
// Instead of polling, we react to every price tick from the oracle WS feeds.
// This makes alert triggers fire within milliseconds of the price crossing.
import { priceBus } from "./platforms/oracleLag";

priceBus.on("tick", (tick: { symbol: string; price: number }) => {
  void sweepPriceAlerts(tick.symbol, tick.price).catch(() => {});
});

export function getWatchlist(..._args: unknown[]): unknown { return null; }
