/**
 * Vercel serverless entry point.
 *
 * Vercel calls this file as a function — it must export `default app`.
 * Do NOT call app.listen() here; Vercel binds the port itself.
 *
 * Telegram runs in webhook mode: set TELEGRAM_WEBHOOK_URL to your
 * deployment URL (e.g. https://your-app.vercel.app) and AJIKE will
 * register the webhook automatically on cold start.
 */
import { logger } from "../artifacts/api-server/src/lib/logger";
import app from "../artifacts/api-server/src/app";
import { createBot } from "../artifacts/api-server/src/bot";
import { webhookCallback } from "grammy";

if (process.env.TELEGRAM_BOT_TOKEN) {
  try {
    const bot = createBot();
    const base = (process.env.TELEGRAM_WEBHOOK_URL ?? "").replace(/\/$/, "");

    if (base) {
      // Register the webhook POST handler on the Express app
      app.post("/api/telegram/webhook", webhookCallback(bot, "express"));

      // Tell Telegram where to send updates (runs once per cold start)
      bot.api
        .setWebhook(`${base}/api/telegram/webhook`, { drop_pending_updates: false })
        .then(() => logger.info({ base }, "AJIKE Telegram webhook registered"))
        .catch((err: unknown) => logger.error({ err }, "Failed to set Telegram webhook"));
    } else {
      logger.warn(
        "TELEGRAM_WEBHOOK_URL not set — Telegram bot disabled on Vercel. " +
          "Set it to your deployment URL (e.g. https://your-app.vercel.app)."
      );
    }
  } catch (err) {
    logger.error({ err }, "Failed to initialize Telegram bot (Vercel)");
  }
}

// Vercel reads this default export as the HTTP handler
export default app;
