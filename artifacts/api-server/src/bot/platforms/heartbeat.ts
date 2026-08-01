/**
 * heartbeat.ts — AJIKE Unified Live Heartbeat Engine (v31)
 *
 * ONE beating heart. Always on. Always live. No fallbacks. No slowdowns.
 * Weekends, holidays, quiet markets — same speed. Always.
 *
 * ── Architecture ──────────────────────────────────────────────────────────────
 *
 * The heartbeat fires from TWO real-time sources simultaneously:
 *
 *   1. Bybit WS tick  → priceBus.emit("tick")  → beat fires instantly (< 1ms)
 *   2. Binance aggTrade → binanceBus.emit("tick") → beat fires instantly (< 1ms)
 *
 * There is NO fallback timer. NO quiet-market slowdown. NO weekend mode.
 * If both feeds are live (they always are — Bybit and Binance never close),
 * the heartbeat fires on every single price event from either exchange.
 *
 * Bybit and Binance trade 24/7/365. So does AJIKE's heart.
 *
 * If a WS feed disconnects (handled by auto-reconnect in bybitFastFeed.ts and
 * binanceFeed.ts), the reconnect fires within 1–3 seconds and heartbeat resumes.
 * During a reconnect gap we use a single 100ms WATCHDOG — not a fallback
 * heartbeat but a pure connection monitor that pings both feeds and logs the gap.
 * The watchdog does NOT slow the heartbeat — it just watches.
 *
 *  ┌────────────────────────────────────────────────────────────────────┐
 *  │                    AJIKE LIVE HEARTBEAT (v31)                      │
 *  ├────────────────────────────────────────────────────────────────────┤
 *  │  Source 1: Bybit WS tick   → fires on every Bybit price event      │
 *  │  Source 2: Binance aggTrade → fires on every Binance trade          │
 *  │  Watchdog: 100ms timer     → monitors feed health ONLY (no beats)  │
 *  ├────────────────────────────────────────────────────────────────────┤
 *  │  ON EVERY BEAT (tick-speed, no throttle):                          │
 *  │    ✅ Price alerts (every tick — critical)                          │
 *  │    ✅ Velocity alerts (rapid move detection)                        │
 *  │    ✅ Stablecoin depeg monitor                                      │
 *  │    ✅ Black swan detector                                           │
 *  │    ✅ WS client broadcast (MiniApp + SSE)                           │
 *  ├────────────────────────────────────────────────────────────────────┤
 *  │  Every 30 beats (natural rate — no clock dependency):              │
 *  │    ✅ Risk engine (stop-loss / TP eval)                             │
 *  │    ✅ Subscription sweep                                            │
 *  │    ✅ Demo position eval                                            │
 *  ├────────────────────────────────────────────────────────────────────┤
 *  │  Every 600 beats (natural rate):                                   │
 *  │    ✅ Demo balance rebound                                          │
 *  │    ✅ Funding regime refresh                                        │
 *  │    ✅ Social momentum                                               │
 *  └────────────────────────────────────────────────────────────────────┘
 */

import { EventEmitter } from "events";
import { priceBus, bybitPrices } from "./oracleLag";
import { binanceBus } from "./binanceFeed";
import { isWeeklyEvolutionDue, runAutonomousEvolution } from "../autonomousDeployer";
import { logger } from "../../lib/logger";

// ── Types ─────────────────────────────────────────────────────────────────────
export interface HeartbeatFrame {
  ts:          number;   // epoch ms of this beat
  beat:        number;   // ever-increasing beat counter
  prices:      Map<string, { price: number; at: number }>; // live Bybit price map
  tickSymbol?: string;   // set when a real tick triggered this beat
  tickPrice?:  number;
  source?:     "bybit" | "binance"; // which exchange triggered this beat
}

// ── Heartbeat engine ──────────────────────────────────────────────────────────
class HeartbeatEngine extends EventEmitter {
  private beat = 0;
  private lastBybitTickMs  = 0;
  private lastBinanceTickMs = 0;
  private watchdogTimer: ReturnType<typeof setInterval> | null = null;
  private running = false;

  // Registered listeners (name, fn, every-N-beats)
  readonly handlerList: Array<{
    name:  string;
    fn:    (frame: HeartbeatFrame) => void | Promise<void>;
    every: number;
  }> = [];

  start(): void {
    if (this.running) return;
    this.running = true;

    // ── Source 1: Bybit WS tick ──────────────────────────────────────────────
    // Every single Bybit price update fires a heartbeat beat.
    // Bybit trades 24/7. This never stops.
    priceBus.on("tick", (symbol: string, price: number) => {
      this.lastBybitTickMs = Date.now();
      this._fire(symbol, price, "bybit");
    });

    // ── Source 2: Binance aggTrade ───────────────────────────────────────────
    // Every Binance fill fires a heartbeat beat.
    // Binance is the world's largest exchange — it never sleeps.
    binanceBus.on("tick", (tick: { symbol: string; price: number }) => {
      this.lastBinanceTickMs = Date.now();
      this._fire(tick.symbol, tick.price, "binance");
    });

    // ── Watchdog (100ms) ─────────────────────────────────────────────────────
    // This is NOT a heartbeat fallback. It ONLY monitors feed health.
    // If either feed has been silent > 5 seconds, it logs a warning.
    // Feed reconnection is handled by bybitFastFeed.ts and binanceFeed.ts.
    // The watchdog never fires a beat — it only watches.
    this.watchdogTimer = setInterval(() => {
      const now = Date.now();
      const bybitSilentMs   = now - this.lastBybitTickMs;
      const binanceSilentMs = now - this.lastBinanceTickMs;

      if (bybitSilentMs > 5_000) {
        logger.warn({ bybitSilentMs }, "[Heartbeat] ⚠️ Bybit feed silent — reconnect in progress");
      }
      if (binanceSilentMs > 5_000) {
        logger.warn({ binanceSilentMs }, "[Heartbeat] ⚠️ Binance feed silent — reconnect in progress");
      }
    }, 100);

    logger.info(
      "[Heartbeat] ❤️ AJIKE Live Heartbeat online — Bybit + Binance dual-source, always live, no fallbacks"
    );
  }

  /** Register a subsystem. every=1 means every beat. every=30 means every 30 beats. */
  register(name: string, fn: (frame: HeartbeatFrame) => void | Promise<void>, every = 1): void {
    this.handlerList.push({ name, fn, every });
    logger.debug({ name, every }, "[Heartbeat] Listener registered");
  }

  /** Internal: fire one beat. */
  private _fire(tickSymbol?: string, tickPrice?: number, source?: "bybit" | "binance"): void {
    this.beat++;

    const frame: HeartbeatFrame = {
      ts:    Date.now(),
      beat:  this.beat,
      prices: bybitPrices,
      tickSymbol,
      tickPrice,
      source,
    };

    // Emit raw event
    this.emit("beat", frame);

    // Run registered listeners
    for (const listener of this.handlerList) {
      if (this.beat % listener.every !== 0) continue;
      try {
        const result = listener.fn(frame);
        if (result instanceof Promise) {
          result.catch(err =>
            logger.error({ err, listener: listener.name }, "[Heartbeat] Listener error")
          );
        }
      } catch (err) {
        logger.error({ err, listener: listener.name }, "[Heartbeat] Sync listener error");
      }
    }
  }

  stats(): Record<string, unknown> {
    const now = Date.now();
    return {
      beat:              this.beat,
      listeners:         this.handlerList.length,
      bybitSilentMs:     now - this.lastBybitTickMs,
      binanceSilentMs:   now - this.lastBinanceTickMs,
      bybitSymbols:      bybitPrices.size,
    };
  }

  stop(): void {
    if (this.watchdogTimer) clearInterval(this.watchdogTimer);
    this.running = false;
    priceBus.removeAllListeners("tick");
    binanceBus.removeAllListeners("tick");
    logger.info("[Heartbeat] Stopped");
  }
}

// ── Singleton ─────────────────────────────────────────────────────────────────
export const heartbeat = new HeartbeatEngine();

// Log stats every 60 seconds — diagnostic only, does not affect heartbeat
setInterval(() => {
  logger.debug(heartbeat.stats(), "[Heartbeat] stats");
}, 60_000);

let _lastEvolutionCheck = 0;
export function checkWeeklyEvolution(notifyFn: (msg: string) => Promise<void>): void {
  const now = Date.now();
  if (now - _lastEvolutionCheck < 5 * 60 * 1000) return;
  _lastEvolutionCheck = now;
  if (isWeeklyEvolutionDue()) {
    logger.info("[heartbeat] Weekly evolution triggered");
    runAutonomousEvolution({ notifyFn }).catch(err => logger.error({ err }, "[heartbeat] Evolution failed"));
  }
}
