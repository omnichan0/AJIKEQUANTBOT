import app from "./app";
import { logger } from "./lib/logger";
import { createBot } from "./bot";
import { attachWsServer } from "./ws/wsServer";
import { webhookCallback } from "grammy";
import type { Bot } from "grammy";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

const httpServer = app.listen(port, (err?: Error) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }
  logger.info({ port }, "Server listening");
});

// Attach lightweight WebSocket server for the live price + intelligence stream.
// Handles upgrades at /api/miniapp/ws on the same HTTP server — no extra port.
attachWsServer(httpServer);

if (process.env["TELEGRAM_BOT_TOKEN"]) {
  try {
    const webhookBase = (process.env["TELEGRAM_WEBHOOK_URL"] ?? "").replace(/\/$/, "");

    if (webhookBase) {
      // ── Webhook mode ──────────────────────────────────────────────────────────
      // Works on any platform (Replit, Fly, VPS, etc.)
      // Set TELEGRAM_WEBHOOK_URL to your public deployment URL.
      const bot = createBot();
      app.post("/api/telegram/webhook", webhookCallback(bot, "express"));
      bot.api
        .setWebhook(`${webhookBase}/api/telegram/webhook`, { drop_pending_updates: false })
        .then(() => logger.info({ webhookBase }, "AJIKE Telegram webhook registered"))
        .catch((err: unknown) => logger.error({ err }, "Failed to set Telegram webhook"));
    } else {
      // ── Long-poll mode with recursive self-healing ────────────────────────────
      // If the long-poll crashes (network blip, Telegram 502, etc.) it is
      // automatically restarted so AJIKE stays responsive for years without
      // manual intervention. Exponential backoff caps at 60 s to avoid
      // hammering the API during sustained outages.
      let restartCount = 0;
      const MAX_BACKOFF_MS = 60_000;

      async function launchBot(bot: Bot): Promise<void> {
        try {
          logger.info({ restartCount }, "AJIKE Telegram long-poll starting");
          await bot.start({ onStart: () => logger.info("AJIKE Telegram bot launched") });
          // bot.start() resolves when stop() is called intentionally — that is fine
        } catch (err: unknown) {
          restartCount++;
          const backoffMs = Math.min(1_000 * 2 ** Math.min(restartCount, 6), MAX_BACKOFF_MS);
          logger.error({ err, restartCount, backoffMs }, "AJIKE long-poll crashed — restarting after backoff");
          await new Promise((r) => setTimeout(r, backoffMs));

          // Create a fresh bot instance; the old one may be in a broken state
          const freshBot = createBot();
          attachGracefulShutdown(freshBot);
          void launchBot(freshBot);
        }
      }

      function attachGracefulShutdown(bot: Bot): void {
        // Remove any previous listeners to avoid stacking them across restarts
        process.removeAllListeners("SIGINT");
        process.removeAllListeners("SIGTERM");
        process.once("SIGINT",  () => { bot.stop(); });
        process.once("SIGTERM", () => { bot.stop(); });
      }

      const initialBot = createBot();
      attachGracefulShutdown(initialBot);
      void launchBot(initialBot);
    }
  } catch (err) {
    logger.error({ err }, "Failed to initialize Telegram bot — server will continue without it");
  }
} else {
  logger.warn("TELEGRAM_BOT_TOKEN not set — AJIKE Telegram bot is disabled.");
}
