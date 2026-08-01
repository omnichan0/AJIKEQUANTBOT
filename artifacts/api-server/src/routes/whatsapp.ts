/**
 * ── AJIKE WhatsApp Bridge (Zero-Twilio, Multi-User) ───────────────────────────
 *
 * How it works — exactly like Base44's iMessage/WhatsApp activation:
 *
 *  1. User opens Mini App → Identity → WhatsApp tab
 *  2. Mini App calls GET /api/whatsapp/link-info → returns their unique code
 *     e.g.  AJK-000042
 *  3. Mini App renders:
 *       • "Tap to open WhatsApp" deep link:
 *         https://wa.me/<AJIKE_WA_NUMBER>?text=AJK-000042
 *       • QR code (encoded to that same URL)
 *  4. User taps → WhatsApp opens with "AJK-000042" pre-typed → they hit Send
 *  5. This webhook receives the message:
 *       - Detects "AJK-XXXXXX" pattern
 *       - Looks up user by that code in DB
 *       - Stores their WhatsApp number against their account
 *       - Sends back "✅ Linked! You can now chat with AJIKE here."
 *  6. All future messages from that number → full AJIKE chat pipeline
 *     Same brain, same memory, same commands as Telegram. All users. One number.
 *
 * Webhook provider: WhatsApp Business Platform (Meta)
 *   OR: Telegram → via bot's own polling (if using Telegram WA bridge approach)
 *
 * Required env vars:
 *   AJIKE_WA_NUMBER       — your WhatsApp Business number e.g. +2348012345678
 *   WA_WEBHOOK_TOKEN      — any secret string you set in Meta dashboard for verification
 *   WA_PHONE_NUMBER_ID    — from Meta Business > WhatsApp > Phone Numbers
 *   WA_ACCESS_TOKEN       — permanent system user token from Meta Business
 *
 * Meta WhatsApp Cloud API is FREE for the first 1,000 conversations/month.
 * One number → unlimited users. No Twilio. No per-message cost at small scale.
 */

import { Router, type Request, type Response } from "express";
import { db } from "@workspace/db";
import { usersTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { logger } from "../lib/logger";
import { askAjike }            from "../bot/ai/persona";
import { generateAjikeImage }  from "../bot/ai/media";
import {
  internalCodeFor,
  getMemoriesForUser,
  getConversationHistory,
  appendConversationTurn,
  storeMemory,
  getBotSettings,
  getActiveTargetBoxesForUser,
  ragSearch,
} from "../bot/repo";
import { buildSnapshot }        from "../bot/snapshot";
import { parseAlertCommand, createPriceAlert, getUserAlerts, cancelAlert } from "../bot/priceAlerts";
import { readPersonaConfig }   from "../bot/personaConfig";
import { deriveWallet }   from "../bot/wallet/multichain";
import { getUsdcBalance }      from "../bot/wallet/evm";
import { getExchangeClient }   from "../bot/exchanges";

const router = Router();

// ── Meta WhatsApp Cloud API sender ───────────────────────────────────────────
async function sendWA(toPhone: string, text: string, imageUrl?: string): Promise<void> {
  const phoneNumberId = process.env["WA_PHONE_NUMBER_ID"];
  const token         = process.env["WA_ACCESS_TOKEN"];
  if (!phoneNumberId || !token) {
    logger.warn("[WA] Meta WhatsApp not configured — WA_PHONE_NUMBER_ID / WA_ACCESS_TOKEN missing");
    return;
  }

  const url = `https://graph.facebook.com/v21.0/${phoneNumberId}/messages`;
  const headers = { "Content-Type": "application/json", Authorization: `Bearer ${token}` };

  if (imageUrl) {
    await fetch(url, {
      method: "POST", headers,
      body: JSON.stringify({ messaging_product: "whatsapp", to: toPhone, type: "image",
        image: { link: imageUrl, caption: text } }),
    });
    return;
  }

  // Split long messages — WhatsApp Cloud API limit is 4096 chars
  const chunks = splitMsg(text, 4000);
  for (const chunk of chunks) {
    await fetch(url, {
      method: "POST", headers,
      body: JSON.stringify({ messaging_product: "whatsapp", to: toPhone, type: "text",
        text: { body: chunk, preview_url: false } }),
    });
  }
}

function splitMsg(text: string, max: number): string[] {
  if (text.length <= max) return [text];
  const parts: string[] = [];
  while (text.length > 0) {
    if (text.length <= max) { parts.push(text); break; }
    let cut = text.lastIndexOf("\n", max);
    if (cut < max * 0.5) cut = text.lastIndexOf(". ", max);
    if (cut < max * 0.5) cut = max;
    parts.push(text.slice(0, cut + 1).trim());
    text = text.slice(cut + 1).trim();
  }
  return parts;
}

// ── Resolve user by linked WhatsApp phone ─────────────────────────────────────
async function resolveByPhone(phone: string) {
  const [row] = await db.select().from(usersTable)
    .where(eq(usersTable.whatsAppPhone, phone)).limit(1);
  return row ?? null;
}

// ── Resolve user by activation code (AJK-XXXXXX) ─────────────────────────────
async function resolveByCode(code: string) {
  const [row] = await db.select().from(usersTable)
    .where(eq(usersTable.waLinkCode, code.trim().toUpperCase())).limit(1);
  return row ?? null;
}

// ── Full AJIKE chat pipeline (mirrors Telegram exactly) ──────────────────────
async function runWaPipeline(
  user: typeof usersTable.$inferSelect,
  userText: string,
  fromPhone: string,
  mediaUrl?: string,
): Promise<void> {
  const boxes = await getActiveTargetBoxesForUser(user.id);
  let liveBalance: number | undefined;
  if (user.bybitApiKeyEnc && user.bybitApiSecretEnc) {
    try {
      liveBalance = await getExchangeClient(user.exchangeName).getUsdtBalance({
        exchange: user.exchangeName ?? "bybit",
        apiKey: ((s:string)=>s)(user.bybitApiKeyEnc),
        apiSecret: ((s:string)=>s)(user.bybitApiSecretEnc),
        testnet: user.bybitTestnet,
      });
    } catch {}
  }

  const config   = readPersonaConfig();
  const settings = await getBotSettings();
  const [memories, conversationHistory, ragHits] = await Promise.all([
    getMemoriesForUser(user.id, config.MAX_MEMORY_CONTEXT),
    getConversationHistory(user.id, config.MAX_CONVO_HISTORY),
    ragSearch(user.id, userText, 5),
  ]);

  const allMem = memories.map(m => m.content);
  const merged = [...ragHits.filter(h => !allMem.includes(h)), ...allMem]
    .slice(0, config.MAX_MEMORY_CONTEXT + 5);

  const fullText = mediaUrl ? `[User sent media: ${mediaUrl}]\n${userText}` : userText;

  const outcome = await askAjike(fullText, {
    firstName: user.firstName ?? undefined,
    hasLinkedAccount: !!user.bybitApiKeyEnc,
    liveBalance,
    isCreator: user.isAdmin,
    demoMode: user.demoMode,
    demoBalance: user.demoMode ? Number(user.demoBalance) : undefined,
    activeBoxes: boxes.map(b => ({
      id: b.id, purpose: b.purpose, capital: Number(b.capital),
      targetGoal: Number(b.targetGoal), leverageCap: b.leverageCap,
      deadline: new Date(b.deadline).toDateString(), isDemo: user.demoMode,
    })),
    customDirectives: settings.customDirectives,
    memories: merged,
    conversationHistory: conversationHistory.map(h => ({ role: h.role, content: h.content })),
  });

  await sendWA(fromPhone, outcome.reply);

  void (async () => {
    try {
      await appendConversationTurn(user.id, userText, outcome.reply, config.MAX_CONVO_HISTORY);
      if (outcome.memoryExtracts?.length)
        for (const mem of outcome.memoryExtracts) await storeMemory(user.id, mem, "fact");
    } catch (err) { logger.warn({ err }, "[WA] Memory persistence failed"); }
  })();
}

// ── Command handler ───────────────────────────────────────────────────────────
async function handleWaCommand(
  user: typeof usersTable.$inferSelect,
  cmd: string, args: string, phone: string,
): Promise<boolean> {
  switch (cmd) {
    case "/start":
    case "/menu": {
      const wallets = deriveWallet(user.telegramId);
      await sendWA(phone,
        `👾 *AJIKE* — Sovereign Trading Intelligence\n\n` +
        `EVM wallet: ${(wallets as any)?.evm}\n\n` +
        `Commands:\n` +
        `/wallet — balances\n/deposit — deposit address\n/export_key — Trust Wallet phrase\n` +
        `/status — trade boxes\n/new_target — start campaign\n` +
        `/forex <pair> — live rate\n/sentiment <topic>\n/alpha — signals\n` +
        `/image <prompt> — generate image\n/save <note>\n/recall <topic>\n` +
        `/trades — recent trades\n/invite — referral link\n\nOr just chat — I'm here 24/7.`
      );
      return true;
    }
    case "/wallet": {
      try {
        const wallets  = deriveWallet(user.telegramId);
        const usdcBal  = await getUsdcBalance((wallets as any)?.evm);
        await sendWA(phone,
          `💼 Wallet\n\nEVM: ${(wallets as any)?.evm}\nUSDC: ${usdcBal.toFixed(4)}\n` +
          `TRON: ${(wallets as any)?.tron?.address ?? (wallets as any)?.tron}\n` +
          (user.bybitApiKeyEnc ? `Bybit: linked ✅` : `Bybit: not linked`)
        );
      } catch { await sendWA(phone, "Couldn't fetch balance — try again shortly."); }
      return true;
    }
    case "/deposit": {
      const wallets = deriveWallet(user.telegramId);
      await sendWA(phone,
        `📥 Deposit\n\nEVM (Polygon/USDC): ${(wallets as any)?.evm}\nTRON (USDT): ${(wallets as any)?.tron?.address ?? (wallets as any)?.tron}\n\nSend only compatible tokens.`
      );
      return true;
    }
    case "/export_key": {
      const wallets = deriveWallet(user.telegramId);
      await sendWA(phone,
        `🔑 Wallet phrase:\n\n${wallets?.mnemonic}\n\nImport into Trust Wallet. ⚠️ Delete this message after saving. Never share.`
      );
      return true;
    }
    case "/status": {
      const boxes = await getActiveTargetBoxesForUser(user.id);
      if (!boxes.length) { await sendWA(phone, "No active target boxes. Send /new_target to start."); }
      else {
        const lines = boxes.map((b,i) =>
          `${i+1}. ${b.purpose} — $${Number(b.capital).toFixed(0)} capital, goal $${Number(b.targetGoal).toFixed(0)}, due ${new Date(b.deadline).toDateString()}`
        );
        await sendWA(phone, `📊 Active Boxes:\n\n${lines.join("\n")}`);
      }
      return true;
    }
    case "/image": {
      if (!args) { await sendWA(phone, "Usage: /image <prompt>"); return true; }
      await sendWA(phone, "🎨 Generating...");
      try {
        const r = await generateAjikeImage(args);
      const rAny = r as any;
        if (rAny?.url || rAny?.imageUrl) await sendWA(phone, "Here's your image: " + (rAny?.url ?? rAny?.imageUrl ?? ""));
        else await sendWA(phone, rAny?.fallbackText ?? "Failed — try again.");
      } catch { await sendWA(phone, "Image generation failed."); }
      return true;
    }
    case "/invite": {
      const code        = user.referralCode ?? "N/A";
      const botUsername = process.env["TELEGRAM_BOT_USERNAME"] ?? "AJIKEbot";
      await sendWA(phone, `🔗 Referral:\nhttps://t.me/${botUsername}?start=${code}\n\nShare this link.`);
      return true;
    }
    case "/snapshot": {
      const snap = await buildSnapshot(user);
      await sendWA(phone, snap);
      return true;
    }
    case "/alert": {
      if (!args) {
        await sendWA(phone, "Usage: /alert BTC > 70000\n/alert ETH below 2000\nWorks for all assets.");
        return true;
      }
      const parsed = parseAlertCommand(`/alert ${args}`);
      if (!parsed) { await sendWA(phone, "❌ Couldn't parse. Try: /alert BTC > 70000"); return true; }
      await createPriceAlert(user.id, parsed.symbol, parsed.condition, parsed.target,
        user.whatsAppPhone ? "both" : "telegram");
      const dir = parsed.condition === "above" ? "crosses above" : "drops below";
      await sendWA(phone, `✅ Alert set: ${parsed.symbol.replace("USDT","")} ${dir} $${parsed.target.toLocaleString()}\nI'll notify you here.`);
      return true;
    }
    case "/alerts": {
      const list = await getUserAlerts(user.id);
      if (!list.length) { await sendWA(phone, "No active alerts. Set one with /alert BTC > 70000"); return true; }
      const lines = list.map(a => `#${a.id} ${a.symbol.replace("USDT","")} ${a.condition === "above" ? ">" : "<"} $${Number(a.target).toLocaleString()}`);
      await sendWA(phone, `🔔 Active Alerts (${list.length}):\n\n${lines.join("\n")}\n\nCancel: /cancel_alert <id>`);
      return true;
    }
    case "/cancel_alert": {
      const id = parseInt(args);
      if (!id) { await sendWA(phone, "Usage: /cancel_alert <id>"); return true; }
      await cancelAlert(id, user.id);
      await sendWA(phone, `✅ Alert #${id} cancelled.`);
      return true;
    }
    case "/gist": case "/gossip": case "/vibe_check": case "/intel": {
      if (!user.isAdmin) { await sendWA(phone, "⛔ Admin only."); return true; }
      await runWaPipeline(user, `${cmd} ${args}`.trim(), phone);
      return true;
    }
    default: return false;
  }
}

// ── GET /api/whatsapp/link-info — returns code + deep link for mini app UI ───
router.get("/whatsapp/link-info", async (req: Request, res: Response) => {
  try {
    // Caller must pass ?telegramId=XXXX (the mini app knows this from initData)
    const telegramId = Number(req.query["telegramId"]);
    if (!telegramId) return res.status(400).json({ error: "telegramId required" });

    const [user] = await db.select().from(usersTable)
      .where(eq(usersTable.telegramId, telegramId)).limit(1);
    if (!user) return res.status(404).json({ error: "User not found" });

    // Generate a stable activation code based on internal ID
    const code = internalCodeFor(user.id);  // e.g. "AJK-000042"

    // Store it so webhook can look it up
    await db.update(usersTable).set({ waLinkCode: code })
      .where(eq(usersTable.id, user.id));

    const waNumber   = (process.env["AJIKE_WA_NUMBER"] ?? "").replace(/\D/g, "");
    const deepLink   = `https://wa.me/${waNumber}?text=${encodeURIComponent(code)}`;
    const qrLink     = `https://api.qrserver.com/v1/create-qr-code/?size=256x256&data=${encodeURIComponent(deepLink)}`;
    const alreadyLinked = !!user.whatsAppPhone;

    return res.json({
      code,
      deepLink,
      qrLink,
      alreadyLinked,
      linkedPhone: user.whatsAppPhone ?? null,
    });
  } catch (err) { res.status(500).json({ error: "Server error" }); }
});

// ── GET /api/whatsapp/webhook — Meta verification handshake ──────────────────
router.get("/whatsapp/webhook", (req: Request, res: Response) => {
  const mode      = req.query["hub.mode"];
  const token     = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];
  if (mode === "subscribe" && token === process.env["WA_WEBHOOK_TOKEN"]) {
    logger.info("[WA] Webhook verified by Meta");
    return res.status(200).send(challenge);
  }
  return res.sendStatus(403);
});

// ── POST /api/whatsapp/webhook — incoming messages from Meta ─────────────────
router.post("/whatsapp/webhook", async (req: Request, res: Response) => {
  res.sendStatus(200);  // ACK immediately — Meta requires <5s response

  try {
    const body: any = req.body;
    if (body?.object !== "whatsapp_business_account") return;

    for (const entry of body.entry ?? []) {
      for (const change of entry.changes ?? []) {
        if (change.field !== "messages") continue;
        const value = change.value;

        for (const msg of value?.messages ?? []) {
          const fromPhone  = msg.from as string;          // e.g. "2348012345678"
          const msgType    = msg.type as string;
          const textBody   = msg.text?.body?.trim() ?? "";
          const mediaUrl   = msg.image?.id ? `https://graph.facebook.com/v21.0/${msg.image.id}` : undefined;

          logger.info({ fromPhone, msgType, textBody: textBody.slice(0, 60) }, "[WA] Incoming message");

          // ── Activation code flow ───────────────────────────────────────────
          if (/^AJK-\d{6}$/i.test(textBody)) {
            const user = await resolveByCode(textBody);
            if (!user) {
              await sendWA(fromPhone, "❌ Code not found. Open the AJIKE Mini App → Identity → WhatsApp to get your code.");
              continue;
            }
            // Link this phone to the user
            await db.update(usersTable)
              .set({ whatsAppPhone: fromPhone, whatsAppLinkedAt: new Date(), waLinkCode: null })
              .where(eq(usersTable.id, user.id));

            const wallets = deriveWallet(user.telegramId);
            await sendWA(fromPhone,
              `✅ *WhatsApp linked!* Welcome, ${user.firstName ?? "Operator"}.\n\n` +
              `Your AJIKE is ready. Same brain, same memory as your Telegram session.\n\n` +
              `EVM Wallet: ${(wallets as any)?.evm}\n\n` +
              `Send /menu to see all commands, or just chat.`
            );
            continue;
          }

          // ── Existing linked user ───────────────────────────────────────────
          const user = await resolveByPhone(fromPhone);
          if (!user) {
            await sendWA(fromPhone,
              `👋 Hi! To use AJIKE here, link your number first:\n\n` +
              `1. Open AJIKE on Telegram\n` +
              `2. Tap the Mini App button\n` +
              `3. Go to Identity → WhatsApp\n` +
              `4. Tap the link button — WhatsApp will open with your code pre-typed\n` +
              `5. Send the code\n\n` +
              `That's it.`
            );
            continue;
          }

          const text = textBody || (mediaUrl ? "[sent media]" : "");
          if (!text && !msgType) continue;

          // Command check
          if (text.startsWith("/")) {
            const [cmd, ...argParts] = text.split(" ");
            const handled = await handleWaCommand(user, cmd.toLowerCase(), argParts.join(" "), fromPhone);
            if (handled) continue;
          }

          // Full AJIKE pipeline
          await runWaPipeline(user, text, fromPhone, mediaUrl);
        }
      }
    }
  } catch (err) {
    logger.error({ err }, "[WA] Webhook processing error");
  }
});

export default router;
