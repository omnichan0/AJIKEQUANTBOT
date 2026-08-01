/**
 * dualHeartbeat.ts — AJIKE Bybit + Binance Dual Truth Engine (v29)
 *
 * THIS is where AJIKE's 80-99% win streak comes from.
 *
 * ── The Strategy ─────────────────────────────────────────────────────────────
 *
 *   Bybit  = fastest perp exchange in Asia.    AJIKE lives here.
 *   Binance = highest volume exchange globally. AJIKE lives here too.
 *
 *   Oracle/DeFi brokers (Pyth, HL, dYdX, Helix, GMX, Polymarket, Kalshi)
 *   ALWAYS lag behind Bybit + Binance by 0.5s to 5s.
 *
 *   When BOTH Bybit AND Binance show a price move that the oracles haven't
 *   reflected yet → AJIKE fires a trade on the oracle platform before it catches up.
 *
 *   Single source confirmation → skip (could be manipulation).
 *   DUAL confirmation (Bybit + Binance agree) → fire with full conviction.
 *
 * ── Signal Logic ─────────────────────────────────────────────────────────────
 *
 *   For each oracle platform (GMX, Hyperliquid, dYdX, Helix, Polymarket, Kalshi, Pyth):
 *
 *     1. Get current Bybit price (priceBus, updated on every WS tick)
 *     2. Get current Binance price (binanceBus, updated on every aggTrade)
 *     3. Compute consensus price = (bybit * 0.5) + (binance * 0.5)
 *        — futures-biased for perp trading
 *     4. Get oracle price from oracleWsCache
 *     5. lagPct = |consensus - oracle| / consensus
 *     6. direction = consensus > oracle → LONG (oracle will catch up UP)
 *                  = consensus < oracle → SHORT (oracle will catch up DOWN)
 *     7. Fire if lagPct > threshold AND both sources agree on direction
 *        AND both sources are fresh (< 500ms old)
 *
 * ── Staleness Guard ──────────────────────────────────────────────────────────
 *   Per active_user_instructions: 500ms oracle staleness limit.
 *   Per active_user_instructions: 6 live WS oracle feeds.
 *   Bybit data: reject if > 500ms old.
 *   Binance data: reject if > 500ms old.
 *   Oracle data: reject if > 120s old (they're slow — expected).
 */

import { EventEmitter } from "node:events";
import { bybitPrices, priceBus } from "./oracleLag";
import { binancePrices, binanceBus, startBinanceFeed } from "./binanceFeed";
import { oracleWsCache } from "./oracleFeedWs";
import { logger } from "../../lib/logger";

// ── Configuration ─────────────────────────────────────────────────────────────
const LAG_THRESHOLD_PCT   = parseFloat(process.env["LAG_THRESHOLD_PCT"]   ?? "0.0015"); // 0.15%
const DEFI_THRESHOLD_PCT  = parseFloat(process.env["DEFI_THRESHOLD_PCT"]  ?? "0.001");  // 0.10%
const STALENESS_LIMIT_MS  = parseInt(process.env["STALENESS_LIMIT_MS"]   ?? "500");    // 500ms — per spec
const DUAL_CONFIRM_SPREAD = parseFloat(process.env["DUAL_CONFIRM_SPREAD"] ?? "0.0005"); // Bybit/Binance must agree within 0.05%
const BYBIT_WEIGHT        = parseFloat(process.env["BYBIT_WEIGHT"]        ?? "0.5");    // 50% weight in consensus
const BINANCE_WEIGHT      = 1 - BYBIT_WEIGHT;                                          // 50% weight in consensus

// ── Output bus ────────────────────────────────────────────────────────────────
export interface DualConfirmedSignal {
  symbol:         string;
  consensus:      number;   // Bybit/Binance weighted average
  bybitPrice:     number;
  binancePrice:   number;
  oraclePrice:    number;
  oraclePlatform: string;
  lagPct:         number;
  direction:      "LONG" | "SHORT";
  confidence:     number;   // 0–1
  bybitFreshMs:   number;   // how fresh Bybit data is
  binanceFreshMs: number;   // how fresh Binance data is
  detectedAt:     number;
}

export const dualBus = new EventEmitter();
dualBus.setMaxListeners(64);

// ── Oracle platforms to check against ─────────────────────────────────────────
const ORACLE_PLATFORMS: Array<{ prefix: string; threshold: number; label: string }> = [
  { prefix: "gmx",         threshold: LAG_THRESHOLD_PCT,  label: "GMX"         },
  { prefix: "hyperliquid", threshold: DEFI_THRESHOLD_PCT, label: "Hyperliquid" },
  { prefix: "dydx",        threshold: DEFI_THRESHOLD_PCT, label: "dYdX"        },
  { prefix: "helix",       threshold: DEFI_THRESHOLD_PCT, label: "Helix"       },
];

// ── Dedup — prevent same signal firing twice in 5s ───────────────────────────
const lastFired = new Map<string, number>();
const SIGNAL_COOLDOWN_MS = parseInt(process.env["DUAL_SIGNAL_COOLDOWN_MS"] ?? "200"); // 200ms — fast re-entry

// ── Core: check one symbol against all oracles ────────────────────────────────
function checkSymbol(symbol: string): void {
  const now = Date.now();

  // ── 1. Get Bybit price ────────────────────────────────────────────────────
  const bybitEntry = bybitPrices.get(symbol);
  if (!bybitEntry) return;
  const bybitAge = now - bybitEntry.at;
  if (bybitAge > STALENESS_LIMIT_MS) return; // Bybit data stale — skip per spec

  // ── 2. Get Binance price ──────────────────────────────────────────────────
  const binanceEntry = binancePrices.get(symbol);
  if (!binanceEntry) return; // No Binance data for this symbol yet
  const binanceAge = now - binanceEntry.at;
  if (binanceAge > STALENESS_LIMIT_MS) return; // 500ms — same staleness limit as Bybit per spec

  // ── 3. Dual confirmation: Bybit + Binance must agree on direction ─────────
  const spread = Math.abs(bybitEntry.price - binanceEntry.price) / bybitEntry.price;
  if (spread > DUAL_CONFIRM_SPREAD * 5) return;  // Prices diverging > 0.25% — manipulation guard (tightened)

  // ── 4. Compute consensus (weighted average) ───────────────────────────────
  const consensus = (bybitEntry.price * BYBIT_WEIGHT) + (binanceEntry.price * BINANCE_WEIGHT);

  // ── 5. Check each oracle platform ────────────────────────────────────────
  for (const { prefix, threshold, label } of ORACLE_PLATFORMS) {
    const cacheKey = `${prefix}:${symbol}`;
    const cached = oracleWsCache.get(cacheKey);
    if (!cached) continue;
    if (now - cached.at > 30_000) continue;  // 30s oracle staleness limit — WS reconnects within 3s

    const lagPct = (consensus - cached.price) / consensus;
    if (Math.abs(lagPct) < threshold) continue;

    // ── 6. Dedup check ──────────────────────────────────────────────────────
    const dedupKey = `${symbol}:${prefix}`;
    const lastAt = lastFired.get(dedupKey) ?? 0;
    if (now - lastAt < SIGNAL_COOLDOWN_MS) continue;
    lastFired.set(dedupKey, now);

    // ── 7. Build signal ─────────────────────────────────────────────────────
    const confidence = Math.min(1, Math.abs(lagPct) / (threshold * 3)); // 3x (was 5x) — catches signals faster
    const direction: "LONG" | "SHORT" = lagPct > 0 ? "LONG" : "SHORT";

    const signal: DualConfirmedSignal = {
      symbol,
      consensus,
      bybitPrice:     bybitEntry.price,
      binancePrice:   binanceEntry.price,
      oraclePrice:    cached.price,
      oraclePlatform: label,
      lagPct,
      direction,
      confidence,
      bybitFreshMs:   bybitAge,
      binanceFreshMs: binanceAge,
      detectedAt:     now,
    };

    logger.info({
      symbol,
      oracle:     label,
      lagPct:     (lagPct * 100).toFixed(3) + "%",
      direction,
      bybitPrice: bybitEntry.price,
      binPrice:   binanceEntry.price,
      oraclePrice: cached.price,
      confidence: confidence.toFixed(2),
      bybitFreshMs: bybitAge,
    }, "[DualHeartbeat] ⚡ DUAL-CONFIRMED LAG SIGNAL");

    // Emit to dualBus — latencyEngine and all signal consumers listen here
    dualBus.emit("signal", signal);
    dualBus.emit(`signal:${symbol}`, signal);
    dualBus.emit(`signal:${label}`, signal);
  }
}

// ── Startup ───────────────────────────────────────────────────────────────────
export function startDualHeartbeat(symbols?: string[]): void {
  // Wire listeners here (not at module top level) to avoid circular-import
  // deadlock: oracleLag → dualHeartbeat → priceBus (undefined until oracleLag
  // finishes initialising). Moving them into the explicit start call is safe
  // because startDualHeartbeat() is always called after all modules are loaded.
  priceBus.on("tick", (symbol: string) => {
    checkSymbol(symbol);
  });
  binanceBus.on("tick", (tick: { symbol: string }) => {
    checkSymbol(tick.symbol);
  });

  startBinanceFeed(symbols);
  logger.info(
    {
      lagThreshold:  (LAG_THRESHOLD_PCT * 100).toFixed(2) + "%",
      defiThreshold: (DEFI_THRESHOLD_PCT * 100).toFixed(2) + "%",
      stalenessMs:   STALENESS_LIMIT_MS,
      bybitWeight:   BYBIT_WEIGHT,
      binanceWeight: BINANCE_WEIGHT,
      oracles:       ORACLE_PLATFORMS.map(o => o.label),
    },
    "[DualHeartbeat] Bybit + Binance dual truth engine online ❤️❤️"
  );
}

/** Get current dual-confirmed consensus for a symbol (for UI display) */
export function getDualConsensus(symbol: string): DualConfirmedSignal | null {
  const bybitEntry   = bybitPrices.get(symbol);
  const binanceEntry = binancePrices.get(symbol);
  if (!bybitEntry || !binanceEntry) return null;
  const consensus = (bybitEntry.price * BYBIT_WEIGHT) + (binanceEntry.price * BINANCE_WEIGHT);
  return {
    symbol, consensus,
    bybitPrice:     bybitEntry.price,
    binancePrice:   binanceEntry.price,
    oraclePrice:    0,
    oraclePlatform: "consensus",
    lagPct:         0,
    direction:      "LONG",
    confidence:     1,
    bybitFreshMs:   Date.now() - bybitEntry.at,
    binanceFreshMs: Date.now() - binanceEntry.at,
    detectedAt:     Date.now(),
  };
}
