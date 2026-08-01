import { buildSystemPrompt } from "./ai/persona";
import { invokeWithFallback } from "./ai/persona";
import { handleIntelEvent } from "./ai/actionHandlers";
/**
 * AJIKE Live News Broadcaster — Multi-tier Alert System
 *
 * ┌─────────────────────────────────────────────────────────────────────┐
 * │  FLASH     ─ Wars, hacks, crashes, depegs, SEC/CFTC emergency      │
 * │              → AI photo + AJIKE read → all users, no cooldown      │
 * │  PRIORITY  ─ Major earnings, whale moves, liquidations, Fed         │
 * │              → Text alert + AJIKE read → all users, 10-min global  │
 * │  ROUTINE   ─ General market chatter, analyst calls                  │
 * │              → Batched into morning brief only (no push alert)      │
 * └─────────────────────────────────────────────────────────────────────┘
 *
 * Rate-limiting:
 *   FLASH    — no global cooldown (genuine emergencies bypass it)
 *   PRIORITY — 1 per 10 min globally, 30 min per source
 *   ROUTINE  — no push; accumulated for morning brief
 */

import { InputFile } from "grammy";
import type { Bot } from "grammy";
import { intelBus, type IntelEvent } from "../ws/intelligenceStream";
import { generateAjikeImage } from "./ai/media";
import { getAllUsersWithSubscriptions } from "./repo";
import { logger } from "../lib/logger";
import { readPersonaConfig } from "./personaConfig";
import { SystemMessage, HumanMessage } from "./ai/persona";

// ── FLASH keywords — no cooldown, immediate push ──────────────────────────────

const FLASH_KEYWORDS = [
  "hack", "exploit", "bridge exploit", "rug pull", "exit scam",
  "depegged", "depeg", "stablecoin collapse",
  "crash", "flash crash", "circuit breaker", "insolvency", "bankruptcy",
  "war", "attack", "missile", "nuclear", "airstrike", "coup", "assassination",
  "emergency ban", "emergency order",
  "sec emergency", "cftc emergency", "emergency halt",
  "rate hike surprise", "rate cut surprise", "fed surprise",
  "sanctions emergency", "exchange halted", "exchange suspended",
];

// ── PRIORITY keywords — 10-min global cooldown ────────────────────────────────

const PRIORITY_KEYWORDS = [
  ...FLASH_KEYWORDS,
  "sec ", "cftc", "arrest", "indictment", "ban", "sanctions", "delisted",
  "rate hike", "rate cut", "fomc", "fed funds", "fed decision",
  "bitcoin", "ethereum", "btc", "eth", "crypto", "breaking", "urgent",
  "inflation", "recession", "stagflation", "cpi", "ppi", "nonfarm payroll",
  "treasury yield", "deficit", "debt ceiling",
  "whale", "liquidation", "short squeeze", "long squeeze", "$1b", "$500m",
  "blackrock", "microstrategy", "coinbase", "binance", "bybit", "kraken",
  "ftx", "celsius", "tether", "usdt", "usdc",
  "trump", "powell", "lagarde", "china", "russia", "ukraine", "iran", "taiwan",
  "oil", "gold", "silver", "nasdaq", "s&p 500", "vix",
  "regulation", "subpoena", "lawsuit", "settlement",
  "earnings beat", "earnings miss", "revenue beat", "revenue miss",
  "gdp", "jobs report", "unemployment",
];

type AlertTier = "FLASH" | "PRIORITY" | "ROUTINE";

const SOURCE_LABELS: Record<IntelEvent["source"], string> = {
  hn: "Hacker News",
  gdelt: "GDELT",
  twitter: "X / Twitter",
  rss: "Newswire",
  reddit: "Reddit",
  telegram: "Telegram",
  truth: "Truth Social",
  ddg: "Web",
  searx: "Web",
};

// ── Rate-limiting state ───────────────────────────────────────────────────────

const PRIORITY_GLOBAL_COOLDOWN_MS = parseInt(process.env['NEWS_PRIORITY_COOLDOWN_MS'] ?? String(2 * 60 * 1000)); // env-configurable, default 2 min
const SOURCE_COOLDOWN_MS = parseInt(process.env['NEWS_SOURCE_COOLDOWN_MS'] ?? String(5 * 60 * 1000)); // env-configurable, default 5 min

// Startup grace period — skip AI narration + image gen for the first 90 s.
// The RSS feed replays cached articles on boot; without this, every startup
// Groq-only
// before any user chat can be answered.
const STARTUP_TIME = Date.now();
const STARTUP_GRACE_MS = 90_000;

let lastPriorityAt = 0;
const perSourceLastAt = new Map<string, number>();

// ── Tier classification ───────────────────────────────────────────────────────

function classifyTier(ev: IntelEvent): AlertTier {
  const text = `${ev.title} ${ev.snippet}`.toLowerCase();
  if (FLASH_KEYWORDS.some((kw) => text.includes(kw))) return "FLASH";
  if (PRIORITY_KEYWORDS.some((kw) => text.includes(kw))) return "PRIORITY";
  return "ROUTINE";
}

// ── AJIKE reads the event ─────────────────────────────────────────────────────

async function ajikeRead(ev: IntelEvent, tier: AlertTier): Promise<string> {
  try {
    const raw = await invokeWithFallback(
      [
        new SystemMessage(buildSystemPrompt(false)),
        new HumanMessage(
          `${tier === "FLASH" ? "EMERGENCY alert" : "Breaking news"} just hit your feed:\n\nHeadline: "${ev.title}"${ev.snippet ? `\nContext: "${ev.snippet}"` : ""}\n\nWrite 1-2 sentences in your own voice — what specific asset(s) does this hit, which direction, and what's your honest take on the severity? Name specific tickers and prices if relevant. Text-DM tone, 1 emoji max. No preamble.`
        ),
      ], { maxTokens: 130 });
    if (!raw || raw.trim().length < 5 || raw.trim().startsWith("SKIP")) return "";
    return `\n\n💬 ${raw.trim()}`;
  } catch {
    return "";
  }
}

// ── Main broadcaster ──────────────────────────────────────────────────────────

export function startNewsbroadcast(bot: Bot): void {
  intelBus.on("intel", (ev: IntelEvent) => {
    void (async () => {
      try {
        const config = readPersonaConfig();
        if (!config.ALERT_ALL_USERS) return;

        const tier = classifyTier(ev);
        if (tier === "ROUTINE") return; // ROUTINE events accumulate in morning brief, no push

        const now = Date.now();

        // Rate limiting: FLASH bypasses global cooldown, PRIORITY respects it
        if (tier === "PRIORITY") {
          if (now - lastPriorityAt < PRIORITY_GLOBAL_COOLDOWN_MS) return;
          const sourceLast = perSourceLastAt.get(ev.source) ?? 0;
          if (now - sourceLast < SOURCE_COOLDOWN_MS) return;
        }

        // Mark rate-limit state immediately to prevent concurrent sends
        if (tier === "PRIORITY") {
          lastPriorityAt = now;
          perSourceLastAt.set(ev.source, now);
        }

        // Build recipient list
        const adminId = process.env["TELEGRAM_ADMIN_CHAT_ID"];
        const allUsers = await getAllUsersWithSubscriptions();
        const recipientIds = new Set<number>();

        if (adminId) recipientIds.add(Number(adminId));
        for (const u of allUsers) {
          if (u.subscription?.status === "active") recipientIds.add(u.telegramId);
        }

        if (recipientIds.size === 0) return;

        const sourceLabel = SOURCE_LABELS[ev.source] ?? ev.source;
        const tierBadge = tier === "FLASH" ? "⚡ FLASH" : "📡 PRIORITY";
        const snippetLine = ev.snippet ? `\n${ev.snippet.slice(0, 220)}` : "";
        const urlLine = ev.url ? `\n\n🔗 ${ev.url}` : "";

        const withinGrace = Date.now() - STARTUP_TIME < STARTUP_GRACE_MS;

        // AJIKE's own read — skip during startup grace to preserve AI quota
        const read = withinGrace ? "" : await ajikeRead(ev, tier);

        const caption = `${tierBadge} · ${sourceLabel}\n\n${ev.title}${snippetLine}${read}${urlLine}`;

        if (tier === "FLASH") {
          // Skip image gen during startup grace (avoids unnecessary API calls on cached articles)
          const imagePrompt = `Breaking financial news alert, cinematic dark style, dramatic lighting, no text overlay: "${ev.title.slice(0, 100)}"`;
          const imgResult = withinGrace ? { ok: false as const, imageBase64: undefined } : await generateAjikeImage(imagePrompt);

          if (imgResult.ok && imgResult.imageBase64) {
            const buf = Buffer.from(imgResult.imageBase64, "base64");
            let sent = 0;
            for (const id of recipientIds) {
              try {
                await bot.api.sendPhoto(id, new InputFile(buf, "news.png"), {
                  caption: caption.slice(0, 1024),
                });
                sent++;
              } catch { /* user blocked bot or invalid id */ }
            }
            logger.info({ count: sent, tier, title: ev.title }, "[Newsbroadcast] FLASH photo sent");
            return;
          }
          // Fall through to text if image gen failed
        }

        // Plain-text broadcast (PRIORITY or FLASH image-gen fallback)
        let sent = 0;
        for (const id of recipientIds) {
          try {
            await bot.api.sendMessage(id, caption.slice(0, 4096));
            sent++;
          } catch { /* user blocked bot */ }
        }
        logger.info({ count: sent, tier, source: ev.source, title: ev.title }, "[Newsbroadcast] Alert sent");
      } catch (err) {
        logger.warn({ err }, "[Newsbroadcast] Broadcast error — skipping this event");
      }
    })();
  });

  logger.info("[Newsbroadcast] Live broadcaster started — FLASH/PRIORITY/ROUTINE tiers active");
}


// ── Heartbeat/intelBus callable broadcast export ─────────────────────────────
export async function broadcastIntelEvent(ev: any, _bot: any): Promise<void> {
  // Delegate to the existing internal broadcast logic
  void handleIntelEvent(ev).catch(() => {});
}
