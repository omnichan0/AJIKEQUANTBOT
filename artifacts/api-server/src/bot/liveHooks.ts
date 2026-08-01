/**
 * liveHooks.ts — AJIKE Heartbeat Subscriber Registry (v29)
 *
 * ALL subsystems register here on startup.
 * NOTHING has its own timer. NOTHING polls independently.
 * The heartbeat calls everything. One clock, one truth.
 *
 * Beat cadence (default 50ms fallback, tick-triggered otherwise):
 *
 *  Every beat (tick-speed):
 *    - priceAlerts          (check every price tick — critical)
 *    - velocityAlerts       (detect rapid moves per symbol)
 *    - stablecoin depeg     (catch depegs instantly)
 *    - black swan           (10%+ flash move detection)
 *    - WS client push       (MiniApp + SSE broadcast)
 *    - orderFlowImbalance   (record every trade fill)
 *
 *  Every 30 beats (~1.5s):
 *    - risk engine          (stop-loss + TP evaluation)
 *    - subscription sweep   (payment confirmation)
 *    - demo position eval   (virtual trade evaluation)
 *
 *  Every 600 beats (~30s):
 *    - demo balance rebound
 *    - funding regime
 *    - sector rotation
 *    - social momentum
 */

import { heartbeat, type HeartbeatFrame } from "./platforms/heartbeat";

import { tradeBus }                        from "./platforms/bybitTradeFeed";
import { intelBus }                        from "../ws/intelligenceStream";
import { logger }                          from "../lib/logger";
import type { Bot }                        from "grammy";

// ── Module loaders (lazy to break circular deps) ──────────────────────────────
const repo          = () => import("./repo");
const risk          = () => import("./risk");
const priceAlerts   = () => import("./priceAlerts");
const stablecoin    = () => import("./stablecoinDepegMonitor");
const blackSwan     = () => import("./blackSwanDetector");
const velocityAlerts= () => import("./velocityAlerts");
const orderFlow     = () => import("./orderFlowImbalance");
const newsbroadcast = () => import("./newsbroadcast");
const demoMode      = () => import("./demoMode");
const fundingDet    = () => import("./fundingRegimeDetector");
const socialMom     = () => import("./socialMomentumScore");
const wsServer      = () => import("../ws/wsServer");
const liveStream    = () => import("../ws/liveStream");

// ── Per-symbol throttle (prevents CPU saturation on hot symbols) ──────────────
const lastProcessed: Record<string, number> = {};
const SYMBOL_THROTTLE_MS = 50; // max once per 50ms per symbol for heavy ops

function throttled(key: string): boolean {
  const now = Date.now();
  if (now - (lastProcessed[key] ?? 0) < SYMBOL_THROTTLE_MS) return true;
  lastProcessed[key] = now;
  return false;
}

export let liveBot: Bot | null = null;
let _started = false;

export function startLiveHooks(bot: Bot): void {
  if (_started) return;
  _started = true;
  liveBot = bot;

  // ── Start the heartbeat engine ─────────────────────────────────────────────
  heartbeat.start();

  // ══════════════════════════════════════════════════════════════════
  //  TICK-SPEED LISTENERS (every beat — fires on every price tick)
  // ══════════════════════════════════════════════════════════════════

  // 1. Price alerts — most critical, fires on every tick
  heartbeat.register("price-alerts", async (frame: HeartbeatFrame) => {
    if (!frame.tickSymbol || !frame.tickPrice) return;
    try {
      const { sweepPriceAlerts } = await priceAlerts();
      await sweepPriceAlerts(frame.tickSymbol, frame.tickPrice);
    } catch { /* best-effort */ }
  }, 1);

  // 2. Velocity alerts — detect rapid moves per symbol
  heartbeat.register("velocity-alerts", async (frame: HeartbeatFrame) => {
    if (!frame.tickSymbol || !frame.tickPrice) return;
    if (throttled(`vel:${frame.tickSymbol}`)) return;
    try {
      const { checkVelocity } = await velocityAlerts();
      if (checkVelocity) await (checkVelocity as any)(frame.tickSymbol, frame.tickPrice);
    } catch { /* best-effort */ }
  }, 1);

  // 3. Stablecoin depeg — check any stablecoin tick
  heartbeat.register("depeg-monitor", async (frame: HeartbeatFrame) => {
    if (!frame.tickSymbol || !frame.tickPrice) return;
    const sym = frame.tickSymbol;
    if (!sym.includes("USDC") && !sym.includes("DAI") && !sym.includes("FRAX")
        && !sym.includes("BUSD") && !sym.includes("TUSD") && !sym.includes("LUSD")) return;
    if (throttled(`depeg:${sym}`)) return;
    try {
      const { checkForDepeg } = await stablecoin();
      if (checkForDepeg) await checkForDepeg(sym, frame.tickPrice, bot);
    } catch { /* best-effort */ }
  }, 1);

  // 4. Black swan — extreme move detection
  heartbeat.register("black-swan", async (frame: HeartbeatFrame) => {
    if (!frame.tickSymbol || !frame.tickPrice) return;
    if (throttled(`swan:${frame.tickSymbol}`)) return;
    try {
      const { checkForBlackSwan } = await blackSwan();
      if (checkForBlackSwan) await checkForBlackSwan(frame.tickSymbol, frame.tickPrice, bot);
    } catch { /* best-effort */ }
  }, 1);

  // 5. WS client broadcast — push to MiniApp clients on every tick
  heartbeat.register("ws-broadcast", async (_frame: HeartbeatFrame) => {
    try {
      const ws = await wsServer();
      if (ws.broadcastToAll) ws.broadcastToAll();
    } catch { /* best-effort */ }
  }, 1);

  // 6. SSE broadcast — push to SSE clients
  heartbeat.register("sse-broadcast", async (_frame: HeartbeatFrame) => {
    try {
      const ls = await liveStream();
      if (ls.broadcastNow) ls.broadcastNow();
    } catch { /* best-effort */ }
  }, 1);

  // ══════════════════════════════════════════════════════════════════
  //  TRADE FEED — wired directly (not via heartbeat, trade bus fires on fill)
  // ══════════════════════════════════════════════════════════════════

  tradeBus.on("trade", async (trade: { symbol: string; price: number; size: number; side: string }) => {
    try {
      const { ingestL2Tick: recordTrade } = await orderFlow();
      if (recordTrade) recordTrade(trade.symbol, { bids: [[trade.price, trade.size]], asks: [] } as any);
    } catch { /* best-effort */ }
  });

  // ══════════════════════════════════════════════════════════════════
  //  EVERY 30 BEATS (~1.5s at 50ms fallback)
  // ══════════════════════════════════════════════════════════════════

  // 7. Risk engine — stop-loss + TP evaluation
  heartbeat.register("risk-engine", async (_frame: HeartbeatFrame) => {
    try {
      const { getAllActiveTargetBoxes } = await repo();
      const { evaluateTargetBox }       = await risk();
      const boxes = await getAllActiveTargetBoxes();
      for (const box of boxes) {
        await evaluateTargetBox(box, box.user, async (text: string) => {
          await bot.api.sendMessage(box.user.telegramId, text).catch(() => {});
        });
      }
    } catch { /* best-effort */ }
  }, 30);

  // 8. Subscription payment sweep
  heartbeat.register("subscription-sweep", async (_frame: HeartbeatFrame) => {
    try {
      const { getAllActiveOrPendingSubscriptions, internalCodeFor } = await repo();
      const { sweepExpiredSubscriptions, checkAndActivateSubscription }         = await import("./subscription");
      const subs = await getAllActiveOrPendingSubscriptions();
      await sweepExpiredSubscriptions(subs);
      for (const sub of subs) {
        if (sub.status !== "pending") continue;
        const before = sub.status;
        const updated = await checkAndActivateSubscription(sub, sub.user);
        if ((updated as any).status === "active" && (before as any) !== "active") {
          await bot.api.sendMessage(
            sub.user.telegramId,
            `✅ Payment received. Subscription ${internalCodeFor(sub.userId)} is active until ${updated.expiresAt?.toDateString()}.`
          ).catch(() => {});
        }
      }
    } catch { /* best-effort */ }
  }, 30);

  // 9. Demo position evaluation
  heartbeat.register("demo-positions", async (_frame: HeartbeatFrame) => {
    try {
      const dm = await demoMode();
      if (dm.sweepDemoPositions) await dm.sweepDemoPositions(bot);
    } catch { /* best-effort */ }
  }, 30);

  // ══════════════════════════════════════════════════════════════════
  //  EVERY 600 BEATS (~30s at 50ms fallback)
  // ══════════════════════════════════════════════════════════════════

  // 10. Demo balance rebound
  heartbeat.register("demo-rebound", async (_frame: HeartbeatFrame) => {
    try {
      const { reboundExhaustedDemoBalances, getUserById } = await repo();
      const refilledIds = await reboundExhaustedDemoBalances();
      for (const uid of refilledIds) {
        const user = await getUserById(uid);
        if (user) {
          await bot.api.sendMessage(
            user.telegramId,
            `🔋 Demo balance refilled to $10,000. Fresh start — go again.`
          ).catch(() => {});
        }
      }
    } catch { /* best-effort */ }
  }, 600);

  // 11. Funding regime refresh
  heartbeat.register("funding-regime", async (_frame: HeartbeatFrame) => {
    try {
      const { isFundingCacheDirty, markFundingCacheClean, fetchAllFundingRates } = await fundingDet();
      if (isFundingCacheDirty && isFundingCacheDirty()) {
        if (fetchAllFundingRates) await fetchAllFundingRates();
        if (markFundingCacheClean) markFundingCacheClean();
      }
    } catch { /* best-effort */ }
  }, 600);

  // 12. Social momentum score refresh
  heartbeat.register("social-momentum", async (_frame: HeartbeatFrame) => {
    try {
      const { updateSocialMomentumScores } = await socialMom();
      if (updateSocialMomentumScores) await updateSocialMomentumScores();
    } catch { /* best-effort */ }
  }, 600);

  // ══════════════════════════════════════════════════════════════════
  //  INTEL BUS — still event-driven (news fires when it arrives)
  // ══════════════════════════════════════════════════════════════════
  intelBus.on("intel", async (ev: any) => {
    try {
      const { broadcastIntelEvent } = await newsbroadcast();
      if (broadcastIntelEvent) await broadcastIntelEvent(ev, bot);
    } catch { /* best-effort */ }
  });

  logger.info(
    `[LiveHooks] ${heartbeat.listeners?.length ?? 12} subsystems registered to heartbeat ❤️ — zero independent timers`
  );
}
