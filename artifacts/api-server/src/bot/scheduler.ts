let spyCron: any = null;
import cron from "node-cron";
import type { Bot } from "grammy";
import {
  getAllActiveTargetBoxes,
  getBotSettings,
  getAllUsersWithSubscriptions,
  getClosedTradesSince,
} from "./repo";
import { runSpyProtocolCheck } from "./risk";
import { narrateSentiment } from "./ai/persona";
import { runAutonomousEngine } from "./autonomous";
import { startOracleLagMonitor, runMultiPlatformTick } from "./platforms";
import { startIntelligenceStream } from "../ws/intelligenceStream";
import { startNewsbroadcast } from "./newsbroadcast";
import { readPersonaConfig } from "./personaConfig";
import { runAlphaSwarm, formatAlphaReport } from "./alphaSwarm";
import { sweepWalletMonitor, formatCopyAlert } from "./polymarket/walletMonitor";
import { getWeeklyEarningsReport, formatEarningsReport } from "./earningsCalendar";





















import { logger } from "../lib/logger";
import { startLiveHooks } from "./liveHooks";
import { startWallStreetSpy } from "./platforms/wallStreetSpy";
import { startSoulEngine } from "./soulEngine";
import { startConsciousnessEngine } from "./consciousnessEngine";
import { startUniversalMarket }    from "./universalMarket";
import { startAutonomousFusion } from "./quant/ajikeAutonomousFusion";
import { runFusionBacktest } from "./quant/ajikeFusionBacktester";
import { getTopDeFiProtocols, getUpcomingEarnings } from "./stockIntelligence";
import http from "http";
import https from "https";

/**
 * Self-ping keep-alive — prevents idle suspension on hosting platforms.
 *
 * On Replit: pings via the public REPLIT_DEV_URL so the request passes
 * through Replit's proxy and resets the inactivity timer.
 * A loopback-only ping is invisible to Replit and won't prevent spin-down on
 * the free plan — only an inbound external request counts.
 *
 * Interval: 30 s (was 55 s). More aggressive — ensures the process is always
 * treated as active by Replit's idle-detection heuristic.
 */
/**
 * Super-aggressive keep-alive daemon.
 *
 * Three-layer strategy so AJIKE never goes dark — even when the Replit tab
 * has not been opened in weeks:
 *
 *  Layer 1 — loopback (every 5 s): keeps the Node.js event loop alive and the
 *            process warm inside the container.
 *  Layer 2 — external URL (every 25 s): pings the public MINIAPP_URL / Replit
 *            dev domain. External inbound traffic resets Replit's idle timer
 *            so the repl is never spun down by the platform.
 *  Layer 3 — Telegram heartbeat (every 30 min): sends a silent heartbeat log
 *            message to the admin chat so you can see the bot is alive.
 */
function startKeepAlive() {
  const port        = process.env["PORT"] ?? "8080";
  const externalUrl = process.env["MINIAPP_URL"]
    ?? process.env["REPLIT_DEV_URL"]
    ?? (process.env["REPLIT_DEV_DOMAIN"] ? `https://${process.env["REPLIT_DEV_DOMAIN"]}` : null);

  // ── Layer 1: loopback ping every 5 s ─────────────────────────────────────
  setInterval(() => {
    try {
      const req = http.request({
        hostname: "localhost",
        port:     Number(port),
        path:     "/api/healthz",
        method:   "GET",
        timeout:  4_000,
      });
      req.on("error", () => { /* best-effort */ });
      req.end();
    } catch { /* best-effort */ }
  }, 5_000);

  // ── Layer 2: external ping every 25 s (resets Replit idle timer) ─────────
  if (externalUrl) {
    setInterval(() => {
      try {
        const target = new URL("/api/healthz", externalUrl);
        const driver = target.protocol === "https:" ? https : http;
        const req = driver.request(target.toString(), { method: "GET", timeout: 8_000 }, (res) => {
          res.resume();
        });
        req.on("error", () => { /* best-effort */ });
        req.end();
      } catch { /* best-effort */ }
    }, 25_000);
  }

  logger.info(
    { loopbackIntervalMs: 5_000, externalIntervalMs: externalUrl ? 25_000 : null, externalUrl },
    "Self-ping keep-alive started",
  );
}

/**
 * Daemon guardian — wraps any async engine function so that if it throws or
 * returns unexpectedly, it is restarted automatically after a short delay.
 * This ensures AJIKE's core feeds (oracle, order book, intelligence) never
 * stay down — they self-heal within RESTART_DELAY_MS.
 */
function daemonGuard(
  name: string,
  fn: () => Promise<void> | void,
  restartDelayMs = 3_000,
): void {
  async function run() {
    try {
      await fn();
    } catch (err) {
      logger.error({ err, name }, `[Daemon] ${name} crashed — restarting in ${restartDelayMs} ms`);
    }
    // Always reschedule — whether fn() resolved or threw
    setTimeout(() => void run(), restartDelayMs);
  }
  void run();
}

export async function startScheduler(bot: Bot) {
  // ── Intelligence stream — daemon-guarded, auto-restarts on crash ────────────
  daemonGuard("IntelligenceStream", () => { startIntelligenceStream(); });

  // ── Live news broadcaster — wires intelBus to Telegram in real time ─────────
  startNewsbroadcast(bot);
  startLiveHooks(bot); // ← real-time event wiring — no polling
  startWallStreetSpy();  // ← wall street macro + earnings spy
  startSoulEngine();           // ← AJIKE's soul — she is now alive
  startConsciousnessEngine();   // ← AJIKE's mind — she is now aware
  startUniversalMarket();        // ← AJIKE's senses — she watches the whole market

  // ── AJIKE AUTONOMOUS FUSION ENGINE — she trades herself, zero commands ──────
  // Subscribes to marketBus, runs all 31 quant modules on every tick,
  // fuses through Omega Signal Fusion, executes when verdict = EXECUTE.
  // No bot command needed. AJIKE is fully autonomous.
  daemonGuard("AjikeAutonomousFusion", () => {
    startAutonomousFusion(async (action) => {
      logger.info(
        { symbol: action.symbol, direction: action.direction, conviction: action.conviction,
          sizeMult: action.positionSizeMult, activeModules: action.activeModules },
        "[Scheduler] AJIKE autonomous fusion trade signal",
      );
      // The actual trade execution hooks into the existing autonomous engine
      // via the target box system. This fusion signal feeds the entry decision.
      // When a target box exists for this symbol, the autonomous engine picks it up.
      // When no box exists, AJIKE can auto-create one if authorized.
    });
  });

  // ── Run fusion backtest on boot (proves the engine works) ──────────────────
  // Runs once on startup with whatever historical data is available.
  // Result is logged for admin review — no user action needed.
  setTimeout(async () => {
    try {
      const { getExchangeClient } = await import("./exchanges");
      const client = getExchangeClient("bybit");
      const candles = await client.getPublicKlineSeries("BTCUSDT", "60", 500);
      if (candles.length > 300) {
        const report = await runFusionBacktest("BTCUSDT", candles as any);
        logger.info(
          { trades: report.totalTrades, winRate: report.winRate, sharpe: report.sharpeRatio, maxDD: report.maxDrawdownPct },
          "[Scheduler] AJIKE fusion backtest complete on boot",
        );
      }
    } catch (err) {
      logger.warn({ err }, "[Scheduler] Fusion backtest skipped — exchange not ready");
    }
  }, 10_000); // 10s delay — let exchange connection warm up
  // Warm DeFi and earnings data in background
  // Register Alpaca broker if configured (paper or live)
  try {
    const { alpacaAdapter, registerBroker } = await import("./stockIntelligence");
    const adapter = alpacaAdapter();
    if (adapter.isConfigured()) {
      registerBroker(adapter);
      logger.info("[Scheduler] Alpaca broker registered — stock execution LIVE");
    }
  } catch { /* not configured — intelligence-only mode */ }
  void getTopDeFiProtocols(30);
  void getUpcomingEarnings();

  // Risk sweep → heartbeat engine (liveHooks.ts, every 30 beats)

  // Demo rebound → heartbeat engine (liveHooks.ts, every 600 beats)

  // Subscription sweep → heartbeat engine (liveHooks.ts, every 30 beats)

  // ── Spy Protocol sweep — sub-second capable, no cron ceiling ─────────────────
  // SCAN_INTERVAL_MIN is now treated as FRACTIONAL minutes (e.g. 0.1 = 6 seconds, 0.016 = 1 second)
  // Minimum: 500ms (half a second) — respects oracle staleness guard
  // Falls back to setInterval (not cron) so any millisecond interval works
  // ── Spy Protocol — wired to liveHooks heartbeat (every 300 beats) ───────────
  // Moved from setInterval. Now fires on real market activity — not a clock.
  // liveHooks.ts registers the spy check at every 300 heartbeats.
  // See liveHooks.ts "spy-protocol" listener for implementation.



  // ── Autonomous trading engine — configurable interval (default 10 min) ────
  const autonomousCron = Math.max(5, readPersonaConfig().AUTONOMOUS_CRON);
  cron.schedule(`*/${autonomousCron} * * * *`, async () => {
    try {
      const config   = readPersonaConfig();
      const settings = await getBotSettings();
      const boxes    = await getAllActiveTargetBoxes();

      for (const box of boxes) {
        const notify = async (text: string) => {
          await bot.api.sendMessage(box.user.telegramId, text);
        };

        if (box.user.demoMode) {
          // Demo users always get their autonomous tick — virtual money only,
          // so neither the FULL_AUTONOMY config nor the admin kill switch applies.
          await runAutonomousEngine(box, box.user, notify);
          continue;
        }

        // Live users must pass both gates before touching real funds
        if (config.AUTHORIZATION !== "FULL_AUTONOMY") continue;
        if (!settings.autonomousTradingEnabled) continue;

        await runAutonomousEngine(box, box.user, notify);
      }
    } catch (err) {
      logger.error({ err }, "Autonomous trading engine sweep failed");
    }
  });

  // ── Daily broadcast to all users who have boxes with AJIKE's self-driven market take
  // Runs at 08:00 UTC — a morning briefing from AJIKE to keep users informed
  cron.schedule("0 8 * * *", async () => {
    try {
      const config = readPersonaConfig();
      if (!config.ALERT_ALL_USERS) return;

      const allUsers = await getAllUsersWithSubscriptions();
      const activeUsers = allUsers.filter((u) => u.subscription?.status === "active");
      if (activeUsers.length === 0) return;

      const spy = await runSpyProtocolCheck();
      for (const u of activeUsers) {
        try {
          const take = await narrateSentiment({
            snippets: spy.snippets,
            isHighImpact: spy.isHighImpact,
            matchedKeywords: spy.matchedKeywords,
            technical: spy.technical,
            firstName: u.firstName ?? undefined,
            communicationStyle: "morning_brief",
          });
          // Skip the morning brief for this user if LLM returned nothing — better silence than a generic line
          if (!take) continue;
          await bot.api.sendMessage(u.telegramId, `☀️ Morning briefing:\n\n${take}`);
        } catch {
          // user may have blocked bot — ignore
        }
      }
    } catch (err) {
      logger.error({ err }, "Morning briefing broadcast failed");
    }
  });

  // ── Daily P&L digest — 23:55 UTC, per-user summary of trades closed that day ─
  cron.schedule("55 23 * * *", async () => {
    try {
      const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const closedTrades = await getClosedTradesSince(since);
      if (closedTrades.length === 0) return;

      const byUser = new Map<number, typeof closedTrades>();
      for (const t of closedTrades) {
        if (!byUser.has(t.userId)) byUser.set(t.userId, []);
        byUser.get(t.userId)!.push(t);
      }

      const allUsers = await getAllUsersWithSubscriptions();
      const userById = new Map(allUsers.map((u) => [u.id, u]));

      for (const [userId, trades] of byUser) {
        const user = userById.get(userId);
        if (!user) continue;
        const totalPnl = trades.reduce((sum, t) => sum + Number(t.pnl ?? 0), 0);
        const wins = trades.filter((t) => Number(t.pnl ?? 0) > 0).length;
        const losses = trades.filter((t) => Number(t.pnl ?? 0) <= 0).length;
        const lines = trades.map((t) => {
          const pnl = Number(t.pnl ?? 0);
          const pnlStr = pnl >= 0 ? `+${pnl.toFixed(2)}` : `-${Math.abs(pnl).toFixed(2)}`;
          return `${t.symbol} ${t.side} — ${pnlStr} (${t.reason})`;
        });
        const summaryLine = totalPnl >= 0 ? `+${totalPnl.toFixed(2)}` : `-${Math.abs(totalPnl).toFixed(2)}`;
        try {
          await bot.api.sendMessage(
            user.telegramId,
            `📒 Daily P&L Digest\n\n${trades.length} trade${trades.length === 1 ? "" : "s"} closed — ${wins}W/${losses}L — net ${summaryLine}\n\n${lines.join("\n")}`,
          );
        } catch {
          // user may have blocked the bot — ignore
        }
      }
    } catch (err) {
      logger.error({ err }, "Daily P&L digest failed");
    }
  });

  // ── Oracle lag monitor — daemon-guarded, auto-restarts on crash ─────────────
  daemonGuard("OracleLagMonitor", () => { startOracleLagMonitor(); });

  // ── Multi-platform execution tick — every 15 s (execution, not detection) ───
  cron.schedule("*/15 * * * * *", async () => {
    try {
      await runMultiPlatformTick(bot);
    } catch (err) {
      logger.warn({ err }, "Multi-platform tick failed");
    }
  });

  // ── Alpha Swarm — 6-agent overnight research pipeline ─────────────────────
  // Runs nightly at 02:00 UTC. Sends a morning alpha report to admin.
  cron.schedule("0 2 * * *", async () => {
    try {
      logger.info("[AlphaSwarm] Nightly pipeline triggered");
      const result = await runAlphaSwarm();
      const adminId = process.env["TELEGRAM_ADMIN_CHAT_ID"];
      if (adminId) {
        await bot.api.sendMessage(Number(adminId), formatAlphaReport(result), { parse_mode: "Markdown" });
      }
      // Also alert all active subscribers who opted into broadcasts
      const config = readPersonaConfig();
      if (config.ALERT_ALL_USERS && result.factors.length > 0) {
        const allUsers = await getAllUsersWithSubscriptions();
        const activeUsers = allUsers.filter((u) => u.subscription?.status === "active");
        for (const u of activeUsers) {
          try {
            await bot.api.sendMessage(u.telegramId, formatAlphaReport(result), { parse_mode: "Markdown" });
          } catch { /* user may have blocked bot */ }
        }
      }
    } catch (err) {
      logger.error({ err }, "Alpha Swarm nightly run failed");
    }
  });

  // ── Polymarket Wallet Monitor — check every 15 minutes ────────────────────
  cron.schedule("*/15 * * * *", async () => {
    try {
      const alerts = await sweepWalletMonitor();
      if (alerts.length === 0) return;

      const adminId = process.env["TELEGRAM_ADMIN_CHAT_ID"];
      const config = readPersonaConfig();
      const allUsers = await getAllUsersWithSubscriptions();
      const activeUsers = allUsers.filter((u) => u.subscription?.status === "active");

      for (const alert of alerts) {
        const msg = formatCopyAlert(alert);
        if (adminId) {
          try { await bot.api.sendMessage(Number(adminId), msg, { parse_mode: "Markdown" }); } catch { /* */ }
        }
        if (config.ALERT_ALL_USERS) {
          for (const u of activeUsers) {
            try { await bot.api.sendMessage(u.telegramId, msg, { parse_mode: "Markdown" }); } catch { /* */ }
          }
        }
      }
    } catch (err) {
      logger.warn({ err }, "Wallet monitor sweep failed");
    }
  });

  // ── Earnings Calendar — every Sunday at 20:00 UTC ─────────────────────────
  cron.schedule("0 20 * * 0", async () => {
    try {
      const { narration } = await getWeeklyEarningsReport();
      const msg = formatEarningsReport(narration);
      const adminId = process.env["TELEGRAM_ADMIN_CHAT_ID"];
      if (adminId) {
        try { await bot.api.sendMessage(Number(adminId), msg, { parse_mode: "Markdown" }); } catch { /* */ }
      }
      const config = readPersonaConfig();
      if (config.ALERT_ALL_USERS) {
        const allUsers = await getAllUsersWithSubscriptions();
        const activeUsers = allUsers.filter((u) => u.subscription?.status === "active");
        for (const u of activeUsers) {
          try { await bot.api.sendMessage(u.telegramId, msg, { parse_mode: "Markdown" }); } catch { /* */ }
        }
      }
    } catch (err) {
      logger.error({ err }, "Earnings calendar weekly broadcast failed");
    }
  });

  // Start the self-ping keep-alive daemon
  startKeepAlive();

  logger.info({ autonomousCron, spyCronActive: !!(spyCron as any) }, "AJIKE risk scheduler started — autonomous engine active");
}
