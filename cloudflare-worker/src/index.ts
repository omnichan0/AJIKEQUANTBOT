/**
 * AJIKE Cloudflare Worker — Permanent Telegram Webhook Endpoint
 *
 * This is the outermost layer of AJIKE — always up, always listening.
 * Cloudflare's global network means this worker is live in 300+ cities 24/7.
 *
 * Flow:
 *  1. Telegram sends a webhook update here (POST /)
 *  2. Worker forwards to the Docker bot backend with a timeout
 *  3. If backend responds in time → done
 *  4. If backend is unreachable or slow → CF Workers AI emergency fallback
 *     so Ajike NEVER goes fully silent, even during backend maintenance
 *
 * The worker also handles webhook registration (GET /setup) and health (GET /health).
 */

import type { Env, TelegramUpdate, TelegramMessage, AiMessage } from "./types";
import { sendMessage, sendChatAction } from "./telegram";
import { buildEmergencySystemPrompt, getDomainContext } from "./persona";

export default {
  async fetch(request: Request, env: Env, _ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    // ── Health check ──────────────────────────────────────────────────────────
    if (url.pathname === "/health" || url.pathname === "/") {
      return new Response(JSON.stringify({ ok: true, service: "ajike-cf-worker", ts: Date.now() }), {
        headers: { "Content-Type": "application/json" },
      });
    }

    // ── Webhook registration helper ───────────────────────────────────────────
    if (url.pathname === "/setup" && request.method === "GET") {
      return await handleSetup(request, env);
    }

    // ── Telegram webhook ──────────────────────────────────────────────────────
    if (url.pathname === "/api/telegram/webhook" && request.method === "POST") {
      const body = await request.text();
      _ctx.waitUntil(handleUpdate(body, env));
      return new Response("ok"); // Telegram needs a fast 200 OK
    }

    return new Response("not found", { status: 404 });
  },
};

// ── Core update handler ────────────────────────────────────────────────────────

async function handleUpdate(rawBody: string, env: Env): Promise<void> {
  let update: TelegramUpdate;
  try {
    update = JSON.parse(rawBody) as TelegramUpdate;
  } catch {
    return; // malformed JSON — ignore
  }

  const msg = update.message ?? update.edited_message ?? update.channel_post;
  if (!msg) {
    // Callback query or other non-message update — just forward
    await forwardToBackend(rawBody, env);
    return;
  }

  const chatId = msg.chat.id;
  const text = msg.text ?? msg.caption ?? "";
  const firstName = msg.from?.first_name;

  // ── Try forwarding to Docker backend first ────────────────────────────────
  const backendOk = await forwardToBackend(rawBody, env);
  if (backendOk) return; // backend handled it — done

  // ── Backend unreachable — CF Workers AI emergency fallback ─────────────────
  // Show typing indicator immediately
  await sendChatAction(env.TELEGRAM_BOT_TOKEN, chatId);

  if (!text || text.trim() === "") return; // no text to respond to

  // Check if this is a command that needs the backend
  const isSystemCommand = /^\/(new_target|stop_target|link_bybit|link_exchange|positions|trades|grow|users|wallets|earnings|spy|admin)/.test(text);
  if (isSystemCommand) {
    await sendMessage(
      env.TELEGRAM_BOT_TOKEN,
      chatId,
      `⚡ My trading engine is restarting — should be back in under a minute.\n\nI can still chat, research, and strategize while you wait. What's on your mind?`,
    );
    return;
  }

  // Generate response via CF Workers AI (Llama 3.3 70B FP8)
  const reply = await generateEmergencyResponse(text, firstName, env, chatId);
  if (reply) {
    await sendMessage(env.TELEGRAM_BOT_TOKEN, chatId, reply);
  }
}

// ── Forward to Docker backend ─────────────────────────────────────────────────

async function forwardToBackend(body: string, env: Env): Promise<boolean> {
  const backendUrl = env.BOT_BACKEND_URL?.replace(/\/$/, "");
  if (!backendUrl) return false;

  const timeoutMs = parseInt(env.BACKEND_TIMEOUT_MS ?? "8000", 10);

  try {
    const res = await fetch(`${backendUrl}/api/telegram/webhook`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-AJIKE-Key": env.AJIKE_EMERGENCY_KEY ?? "",
      },
      body,
      signal: AbortSignal.timeout(timeoutMs),
    });
    return res.ok;
  } catch {
    return false; // timeout or network error
  }
}

// ── Emergency AI response ─────────────────────────────────────────────────────

async function generateEmergencyResponse(
  userText: string,
  firstName: string | undefined,
  env: Env,
  chatId: number,
): Promise<string | null> {
  // Retrieve recent conversation history from KV for continuity
  const historyKey = `history:${chatId}`;
  let history: AiMessage[] = [];
  try {
    const stored = await env.KV.get(historyKey, "json") as AiMessage[] | null;
    if (stored) history = stored.slice(-8); // last 8 messages = 4 exchanges
  } catch { /* history is nice-to-have, not critical */ }

  const domainCtx = getDomainContext(userText);
  const systemPrompt = buildEmergencySystemPrompt(firstName) + domainCtx;

  const messages: AiMessage[] = [
    { role: "system", content: systemPrompt },
    ...history,
    { role: "user", content: userText },
  ];

  try {
    const response = await env.AI.run(
      env.EMERGENCY_MODEL ?? "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
      {
        messages,
        max_tokens: 1024,
        temperature: 0.85,  // slightly higher — Ajike should feel alive, not robotic
      },
    ) as { response?: string; choices?: { message?: { content?: string } }[] };

    const text = (
      response.choices?.[0]?.message?.content ||
      response.response ||
      ""
    ).trim();

    if (!text) return null;

    // Persist updated history to KV (TTL: 24h)
    const updatedHistory: AiMessage[] = [
      ...history,
      { role: "user", content: userText },
      { role: "assistant", content: text },
    ].slice(-16); // keep last 16 messages
    await env.KV.put(historyKey, JSON.stringify(updatedHistory), { expirationTtl: 86400 });

    return text;
  } catch (err) {
    console.error("[Emergency AI] CF Workers AI failed:", err);
    return "I'm experiencing a brief blip — try again in a moment. 🔄";
  }
}

// ── Setup helper ──────────────────────────────────────────────────────────────

async function handleSetup(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const workerUrl = `${url.protocol}//${url.host}`;
  const webhookUrl = `${workerUrl}/api/telegram/webhook`;

  try {
    const res = await fetch(
      `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/setWebhook`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: webhookUrl,
          drop_pending_updates: false,
          max_connections: 100,
          allowed_updates: ["message", "edited_message", "callback_query", "channel_post"],
        }),
      },
    );
    const data = await res.json();
    return new Response(JSON.stringify({
      webhookRegistered: webhookUrl,
      telegramResponse: data,
    }), { headers: { "Content-Type": "application/json" } });
  } catch (err) {
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
}
