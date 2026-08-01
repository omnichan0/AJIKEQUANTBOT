#!/usr/bin/env node
/**
 * Register Telegram webhook with the CF Worker URL.
 * Run after deploying the worker:
 *   node scripts/setup-webhook.mjs
 */

const workerUrl = process.argv[2] ?? process.env.CF_WORKER_URL;
const token = process.env.TELEGRAM_BOT_TOKEN;

if (!workerUrl || !token) {
  console.error("Usage: CF_WORKER_URL=https://ajike-bot.YOUR_SUBDOMAIN.workers.dev TELEGRAM_BOT_TOKEN=... node scripts/setup-webhook.mjs");
  process.exit(1);
}

const webhookUrl = `${workerUrl.replace(/\/$/, "")}/api/telegram/webhook`;

console.log(`Registering webhook → ${webhookUrl}`);

const res = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    url: webhookUrl,
    drop_pending_updates: false,
    max_connections: 100,
    allowed_updates: ["message", "edited_message", "callback_query", "channel_post"],
  }),
});

const data = await res.json();
if (data.ok) {
  console.log("✅ Webhook registered successfully");
  console.log("   Telegram will send all updates to:", webhookUrl);
} else {
  console.error("❌ Webhook registration failed:", data);
  process.exit(1);
}
