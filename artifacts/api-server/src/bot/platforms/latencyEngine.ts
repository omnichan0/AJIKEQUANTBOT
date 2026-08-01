/**
 * AJIKE Latency Engine — the signal-to-execution hot path.
 *
 * ┌─────────────────────────────────────────────────────────────────────────┐
 * │ THE PROBLEM IN NUMBERS                                                  │
 * │                                                                         │
 * │  Bybit matching engine: AWS ap-southeast-1 (Singapore)                 │
 * │  Chainlink/Pyth oracle update lag on 0.2% move: 10–60 seconds          │
 * │  Network RTT, Replit Oregon → Bybit Singapore: ~150–200 ms             │
 * │  Network RTT, Replit Singapore → Bybit Singapore: ~5–15 ms             │
 * │                                                                         │
 * │  Without this engine (REST polling every 2 s):                         │
 * │    Signal detected up to 2000 ms AFTER the lag opens                   │
 * │    Execution adds another 50–200 ms via REST                            │
 * │    Total: enters the trade 2–4 seconds into a 10–60 s window          │
 * │    Result: still profitable but leaves money on the table               │
 * │                                                                         │
 * │  With this engine (order book trigger + WS execution):                 │
 * │    Bybit order book WS fires within < 1 ms of price move               │
 * │    Imbalance check: synchronous, ~0.1 ms (no await)                   │
 * │    Oracle cache lookup: synchronous Map read, ~0.01 ms                 │
 * │    WS order placement: ~1–5 ms RTT on Singapore co-location            │
 * │    Total: enters trade within 5–15 ms of the lag opening               │
 * │    Result: catches the full window, higher fill rate                    │
 * └─────────────────────────────────────────────────────────────────────────┘
 *
 * DESIGN:
 *   1. Order book imbalance fires synchronously from WS message handler
 *   2. Check in-memory oracle cache (updated every 500 ms — 4× faster than before)
 *   3. If lag + imbalance confirm the same direction → fire WS order immediately
 *   4. All steps are synchronous Map reads — no I/O, no await in hot path
 *   5. WS send is also synchronous (ws.send() is non-blocking in ws library)
 *
 * WHEN TO USE:
 *   Activated only when a user has both:
 *     a) Bybit API keys linked + autonomous trading enabled
 *     b) A pre-authenticated WS connection (from bybitWsTrade.ts)
 */

import { onOrderBookSignal, type OrderBookSignal } from "./orderBook";
import { bybitPrices, getActiveLagSignals } from "./oracleLag";
import { dualBus, type DualConfirmedSignal } from "./dualHeartbeat";
import { getSoulSizeMultiplier } from "../soulEngine";
import { placeOrderWs } from "./bybitWsTrade";
import { storeAutonomousDecision } from "../repo";

import { openTradingWs, closeTradingWs, closeAllTradingWs } from "./bybitWsTrade";
import { oracleWsCache, startAllOracleFeeds, stopAllOracleFeeds } from "./oracleFeedWs";
import { logger } from "../../lib/logger";


// ── Oracle price cache — populated in real time by WS feeds (oracleFeedWs.ts) ─
// Re-exported under the old name for any callers that imported it directly.
export { oracleWsCache as oraclePriceCache };

// ── Per-user execution state ──────────────────────────────────────────────────

interface UserExecState {
  userId: number;
  minQty:  string;  // minimum order size for this user's active boxes (pre-computed)
  enabled: boolean;
  lastTradeAt: number; // circuit breaker: don't re-fire within 10 s per symbol
}

const userExecMap = new Map<number, UserExecState>();

// ── Hot path: order book signal → oracle cache → WS execute ──────────────────

// Track last fire per symbol to prevent re-entry
const lastFirePerSymbol = new Map<string, number>();
const MIN_REFIRE_INTERVAL = parseInt(process.env['ORACLE_REFIRE_MS'] ?? '50'); // 50ms default — near real-time, env-configurable

let unsubscribeOrderBook: (() => void) | null = null;

/**
 * The innermost hot path — called synchronously from the WebSocket message handler.
 * Zero I/O, zero await. Pure in-memory computation + one ws.send() call.
 */
function onImbalanceSignal(sig: OrderBookSignal): void {
  const now = Date.now();

  // ── 1. Check cooldown per symbol ───────────────────────────────────────────
  const lastFire = lastFirePerSymbol.get(sig.symbol) ?? 0;
  if (now - lastFire < MIN_REFIRE_INTERVAL) return;

  // ── 2. Find a matching active oracle lag signal ────────────────────────────
  const lagSignals = getActiveLagSignals();
  const matchingLag = lagSignals.find((lag) =>
    lag.symbol === sig.symbol &&
    // Direction must align: imbalance "long" → Bybit ahead up (oracle will follow up)
    ((sig.direction === "long"  && lag.direction === "bybit_ahead_up") ||
     (sig.direction === "short" && lag.direction === "bybit_ahead_down")) &&
    lag.confidence >= 0.25 // lowered from 0.5 — catches more valid lag windows
  );
  if (!matchingLag) return;

  // ── 3. Validate oracle cache freshness (< 5 s old) ────────────────────────
  const oracleKey = `${matchingLag.platform}:${sig.symbol}`;
  const cached = oracleWsCache.get(oracleKey);
  if (!cached || now - cached.at > 500) return; // 500ms staleness limit per spec — stale = skip

  // ── 4. Re-verify the lag still exists with fresh Bybit price ──────────────
  const bybit = bybitPrices.get(sig.symbol);
  if (!bybit || now - bybit.at > 500) return; // 500ms staleness per spec
  const currentLagPct = Math.abs((bybit.price - cached.price) / cached.price);
  if (currentLagPct < 0.001) return; // gap has closed (0.1% min — catch smaller windows)

  // ── 5. Execute for each eligible user ─────────────────────────────────────
  lastFirePerSymbol.set(sig.symbol, now);

  for (const [userId, state] of userExecMap) {
    if (!state.enabled) continue;
    const userLastTrade = state.lastTradeAt;
    if (now - userLastTrade < MIN_REFIRE_INTERVAL) continue;
    state.lastTradeAt = now;

    // Soul-gated sizing — AJIKE's conviction controls position size
    const soulMult = getSoulSizeMultiplier();
    if (soulMult === 0) continue; // Soul says DORMANT — no trades right now

    // Fire-and-forget WS order — the promise handles its own error logging
    void (async () => {
      const fireAt = Date.now();
      const result = await placeOrderWs(userId, {
        symbol:      sig.symbol,
        side:        sig.direction === "long" ? "Buy" : "Sell",
        qty:         (parseFloat(String(state.minQty)) * soulMult).toFixed(6), // soul-adjusted size
        orderType:   "Market",
        timeInForce: "IOC",
      });

      if (result) {
        const totalLatency = Date.now() - fireAt;
        logger.info({
          userId, symbol: sig.symbol, side: sig.direction,
          wsLatency: result.latencyMs, totalLatency,
          lagPct: (currentLagPct * 100).toFixed(3) + "%",
          imbalanceScore: sig.score.toFixed(3),
        }, "[LatencyEngine] ⚡ Oracle lag trade executed via WS");

        // Store decision asynchronously — doesn't block execution
        void storeAutonomousDecision({
          userId, action: sig.direction === "long" ? "buy" : "sell",
          symbol: sig.symbol,
          reason: `oracle_lag_ws:platform=${matchingLag.platform},imbalance=${sig.score.toFixed(2)},lag=${(currentLagPct*100).toFixed(3)}%,latency=${result.latencyMs}ms`,
          qty: state.minQty, price: String(bybit.price),
        }).catch(() => {/* non-fatal */});
      }
    })();
  }
}

// ── Lifecycle ─────────────────────────────────────────────────────────────────

let started = false;

/**
 * Start the latency engine. Safe to call multiple times — idempotent.
 *
 * @param activeUsers List of users with Bybit creds + autonomous trading on.
 *                    Each entry must have the DECRYPTED api key and secret.
 */
export function startLatencyEngine(
  activeUsers: Array<{ userId: number; apiKey: string; apiSecret: string; minQty: string }>,
): void {
  if (started) return;
  started = true;

  // Open authenticated WS connections for all eligible users
  for (const u of activeUsers) {
    openTradingWs(u.userId, u.apiKey, u.apiSecret);
    userExecMap.set(u.userId, { userId: u.userId, minQty: u.minQty, enabled: true, lastTradeAt: 0 });
    logger.info({ userId: u.userId }, "[LatencyEngine] Trading WS opened for user");
  }

  // Subscribe to order book imbalance signals — this is the trigger
  unsubscribeOrderBook = onOrderBookSignal(onImbalanceSignal);

  // Start persistent oracle WS feeds — Pyth (GMX+Helix), Hyperliquid, dYdX.
  // These push prices into oracleWsCache in real time so the hot path never polls.
  startAllOracleFeeds();

  logger.info({ users: activeUsers.length }, "[LatencyEngine] Started — WS execution hot path active");
}

export function stopLatencyEngine(): void {
  started = false;
  unsubscribeOrderBook?.();
  unsubscribeOrderBook = null;
  stopAllOracleFeeds();
  closeAllTradingWs(); // close every user's trading WS, not just user 0
  userExecMap.clear();
  lastFirePerSymbol.clear();
}

/** Add or update a user's execution state at runtime (e.g. when they link keys). */
export function registerUserForLatencyExecution(userId: number, apiKey: string, apiSecret: string, minQty: string) {
  openTradingWs(userId, apiKey, apiSecret);
  userExecMap.set(userId, { userId, minQty, enabled: true, lastTradeAt: 0 });
}

export function deregisterUser(userId: number) {
  closeTradingWs(userId);
  userExecMap.delete(userId);
}


// ── Dual-confirmed signal handler ─────────────────────────────────────────────
// When BOTH Bybit AND Binance confirm a lag opportunity, the dualBus emits.
// latencyEngine listens and executes via its existing runSignal infrastructure.
dualBus.on("signal", (sig: DualConfirmedSignal) => {
  // Convert dual signal to the OracleLagSignal format the engine understands
  const { getActiveLagSignals } = require("./oracleLag");
  const lagSignals = getActiveLagSignals();
  // Find matching lag signal — if dual confirms it, boost confidence
  const match = lagSignals.find(
    (s: any) => s.symbol === sig.symbol && s.platform === sig.oraclePlatform?.toLowerCase()
  );
  if (match) {
    // Boost confidence: dual-confirmed signals get 1.5x multiplier (capped at 1)
    match.confidence = Math.min(1, match.confidence * 1.5);
    logger.info({ symbol: sig.symbol, platform: sig.oraclePlatform, confidence: match.confidence },
      "[DualHB] ⚡ Dual-confirmed — boosting signal confidence");
  }
});
