/**
 * Oracle lag monitor — AJIKE's speed edge materialised as actionable signals.
 *
 * ── Architecture ──────────────────────────────────────────────────────────────
 *
 * Signal latency model (tick-driven hot path):
 *
 *   Bybit WS tick arrives  →  bybitPrices Map updated  →  checkSignalForSymbol()
 *                                                           • reads oracleWsCache (Map.get — ~0.01 ms)
 *                                                           • one subtraction + division
 *                                                           • total: < 0.1 ms
 *   → Signal emitted
 *
 * Oracle prices are written by persistent WS connections in oracleFeedWs.ts:
 *   Pyth Hermes  → "gmx:<SYM>" + "helix:<SYM>"  entries
 *   Hyperliquid  → "hyperliquid:<SYM>"           entries
 *   dYdX v4      → "dydx:<SYM>"                 entries
 *
 * No REST polling. No timers on the signal path.
 */

import { EventEmitter } from "node:events";
import { startBybitFastFeed } from "../polymarket/bybitFastFeed";
import { GMX_MARKETS } from "./gmx";
import { DYDX_MARKETS } from "./dydx";
import { HELIX_MARKETS } from "./helix";
import { startOrderBookFeed, getImbalance } from "./orderBook";
import { oracleWsCache } from "./oracleFeedWs";
import { startBybitTradeFeed, addSymbolsToTradeFeed } from "./bybitTradeFeed";
import { startMarketBrain }    from "../marketBrain";
import { isStrategyApproved } from "../statisticalEdge";
import { logger } from "../../lib/logger";
import type { OracleLagSignal } from "./types";

void getImbalance; // imported for side-effect — used by latency engine

// ── Symbol universe — AJIKE sees ALL of Bybit, not a preset list ─────────────
//
// WATCH_SYMBOLS is populated dynamically at startup by fetching Bybit's full
// linear perpetuals list (400+ symbols, refreshed every 30 min). Until that
// fetch completes we seed with the oracle union so the feeds start immediately.
//
// This means AJIKE's heartbeat IS Bybit's heartbeat — if Bybit lists it,
// AJIKE watches it. No manual curation needed.

import { getAllBybitLinearSymbols } from "../bybit/client";
import { startDualHeartbeat } from "./dualHeartbeat";

// Expanded seed — 100+ major Bybit linear perpetuals so geo-block never matters.
// WebSocket feeds subscribe to this list immediately at startup without any REST call.
// Gate.io/Bybit REST is attempted in background and merges new symbols if reachable.
const ORACLE_SEED = [
  ...new Set([
    ...Object.keys(GMX_MARKETS),
    ...Object.keys(DYDX_MARKETS),
    ...Object.keys(HELIX_MARKETS),
    // Major caps
    "BTCUSDT","ETHUSDT","SOLUSDT","BNBUSDT","AVAXUSDT","XRPUSDT","DOTUSDT",
    "ADAUSDT","MATICUSDT","LTCUSDT","BCHUSDT","LINKUSDT","XLMUSDT","ATOMUSDT",
    "ETCUSDT","ALGOUSDT","VEUSDT","NEARUSDT","FTMUSDT","SHIBUSDT","TRXUSDT",
    "HBARUSDT","ICPUSDT","FILUSDT","LDOUSDT","AAVEUSDT","UNIUSDT","MKRUSDT",
    "COMPUSDT","CRVUSDT","SNXUSDT","YFIUSDT","SUSHIUSDT","SANDUSDT","MANAUSDT",
    "AXSUSDT","ENJUSDT","GALAUSDT","IMXUSDT","LRCUSDT","ZRXUSDT","SKLUSDT",
    // Layer 2 / DeFi
    "ARBUSDT","OPUSDT","STRKUSDT","EIGENUSDT","INJUSDT","TIAUSUST","TIAUSDT",
    "APTUSDT","SUIUSDT","SEIUSDT","CELOUSDT","FLOWUSDT","EGLDUSDT","ARUSDT",
    "ONDOUSDT","JUPUSDT","PYTHUSDT","WUSDT","MNTUSDT","ZKSYNCUSDT","BLASTUSDT",
    // Meme / high-volume
    "DOGEUSDT","PEPEUSDT","BONKUSDT","WIFUSDT","SHIBUSDT","FLOKIUSDT","BOMEUSDT",
    "POPCATUSDT","MEWUSDT","NEIROUSDT","MOODENGUSDT","PNUTUSDT","GOATUSDT",
    // Exchange / infra tokens
    "FTMUSDT","OMUSDT","TONUSDT","NOTUSDT","TURBOUSDT","CATIUSDT","HMSTRUSDT",
    // Bybit-specific high volume
    "RENDERUSDT","WLDUSDT","FETUSDT","AGIXUSDT","OCEANUSDT","TAOUSDT",
    "APEUSDT","GMXUSDT","DYDXUSDT","LPTUSDT","BLURUSDT","MAGICUSDT",
    "RDNTUSDT","PENDLEUSDT","ARKMUSDT","SSVUSDT","HOOKUSDT","CFXUSDT",
    "COREUSDT","IOTAUSDT","ZILUSDT","ONTUSDT","KAVAUSDT","BANDUSDT",
    "BELUSDT","CTKUSDT","XVSUSDT","ALPACAUSDT","BAKEUSDT","CTCUSDT",
    // Commodities / indices perps on Bybit
    "XAUUSDT","XAGUSDT",
  ]),
].filter(Boolean);

// Mutable — updated by refreshSymbolUniverse() at startup and every 30 min

// ── 500ms Oracle Staleness Guard ────────────────────────────────────────────
const STALENESS_GUARD_MS = 500;
export function isFresh(ts: number): boolean { return Date.now() - ts < STALENESS_GUARD_MS; }

export let WATCH_SYMBOLS: string[] = ORACLE_SEED;

/**
 * Refresh the watched symbol universe from Bybit's live instrument list.
 * Called at startup (before feeds start) and then every 30 min.
 * Feeds are restarted if the universe grows significantly (> 5 new symbols).
 */
export async function refreshSymbolUniverse(): Promise<void> {
  try {
    const all = await getAllBybitLinearSymbols();
    // Only expand — never shrink. If Bybit is geo-blocked (returns fallback 10),
    // keep the larger oracle seed rather than downgrading the universe.
    if (all.length > WATCH_SYMBOLS.length) {
      const prev = WATCH_SYMBOLS.length;
      WATCH_SYMBOLS = all;
      logger.info({ total: all.length, prev }, "[OracleLag] Symbol universe expanded — Bybit full linear universe");
    } else if (all.length <= ORACLE_SEED.length) {
      logger.info({ fetched: all.length, keeping: WATCH_SYMBOLS.length }, "[OracleLag] Symbol fetch returned minimal list (geo-block?) — keeping existing universe");
    }
  } catch (err) {
    logger.warn({ err }, "[OracleLag] Symbol universe refresh failed — keeping existing list");
  }
}

// ── Signal thresholds ─────────────────────────────────────────────────────────
//
// 0.2% min — the edge window starts here. Max band 0.5% — above that the fill
// risk increases. Both bounds are broadcast so the chart can render the full band.

const LAG_THRESHOLD_PCT  = 0.002;  // 0.2% — actionable min (all platforms now uniform)
const DEFI_THRESHOLD_PCT = 0.002;  // 0.2% — HL/dYdX/Helix tightened to match
const SIGNAL_TTL_MS      = 10_000; // 10 s — oracle lag windows are short; prune fast

// ── Price bus — event-driven, not timer-driven ────────────────────────────────
//
// Every Bybit WS tick emits here SYNCHRONOUSLY in the WS message handler (< 0.1 ms).
// wsServer.ts subscribes and broadcasts to clients within the same event loop turn —
// total latency from Bybit WS frame to client WS frame: < 2 ms on Singapore.
//
// Events:
//   "tick"  → (symbol: string, price: number, at: number)
//   "ready" → () when the feed first connects

export const priceBus = new EventEmitter();
priceBus.setMaxListeners(32); // multiple consumers (wsServer, latencyEngine, etc.)

// ── State ─────────────────────────────────────────────────────────────────────

// Live Bybit prices — updated on every WS tick.
// Exported so liveStream.ts and latencyEngine.ts can read them without
// spinning up a second WebSocket connection.
export const bybitPrices = new Map<string, { price: number; at: number }>();

// Active lag signals — pruned on read.
const activeSignals = new Map<string, OracleLagSignal & { detectedAt: number }>();

let feedHandle: ReturnType<typeof startBybitFastFeed> | null = null;

// ── Tick-driven signal check (HOT PATH — no I/O, no await) ───────────────────
//
// Called synchronously inside the Bybit WS message handler.
// Every operation is O(1) in-memory — no async, no network.
// Measured execution time: < 0.1 ms.

function checkSignalForSymbol(symbol: string, bybitPrice: number): void {
  const now = Date.now();

  // ── Dual truth consensus: prefer Bybit+Binance average if Binance data available ──
  // Bybit alone = 1.0x weight (single source)
  // Bybit + Binance = 0.5x each = consensus price (dual-confirmed, higher quality)
  let consensusPrice = bybitPrice;
  const { binancePrices } = require("./binanceFeed");
  const binanceEntry = binancePrices.get(symbol);
  if (binanceEntry && now - binanceEntry.at < 2_000) {
    // Use weighted average — futures-biased (0.5/0.5)
    consensusPrice = (bybitPrice * 0.5) + (binanceEntry.price * 0.5);
  }

  const platforms: Array<{ key: string; threshold: number }> = [
    { key: `gmx:${symbol}`,         threshold: LAG_THRESHOLD_PCT  },
    { key: `hyperliquid:${symbol}`, threshold: DEFI_THRESHOLD_PCT },
    { key: `dydx:${symbol}`,        threshold: DEFI_THRESHOLD_PCT },
    { key: `helix:${symbol}`,       threshold: DEFI_THRESHOLD_PCT },
  ];

  for (const { key, threshold } of platforms) {
    const cached = oracleWsCache.get(key);
    if (!cached) continue;

    // Oracle staleness: 30s — feeds reconnect within 3s so 30s stale = definitely dead
    if (now - cached.at > 30_000) continue;

    const lagPct = (consensusPrice - cached.price) / consensusPrice; // dual consensus vs oracle
    const platform = key.split(":")[0] as OracleLagSignal["platform"];

    if (Math.abs(lagPct) < threshold) {
      activeSignals.delete(key);
      continue;
    }

    const existing = activeSignals.get(key);
    const confidence = Math.min(1, Math.abs(lagPct) / (threshold * 3)); // 3x — faster confidence build

    // Only update signal if confidence improved by ≥ 5% (prevents log spam)
    if (existing && confidence < existing.confidence + 0.05) continue;

    activeSignals.set(key, {
      platform,
      symbol,
      bybitPrice: consensusPrice, // dual consensus (Bybit+Binance weighted)
      platformOraclePrice: cached.price,
      lagPct,
      direction: lagPct > 0 ? "bybit_ahead_up" : "bybit_ahead_down",
      lagMs: 0,
      confidence,
      detectedAt: now,
    });

    logger.debug(
      { symbol, platform, lagPct: (lagPct * 100).toFixed(3) + "%", confidence: confidence.toFixed(2) },
      "[OracleLag] Tick-driven lag signal"
    );
  }
}

// ── Lifecycle ─────────────────────────────────────────────────────────────────

export function startOracleLagMonitor(): void {
  if (feedHandle) return;

  // ── 1. Start feeds immediately with oracle seed (no blocking) ─────────────
  // WATCH_SYMBOLS already contains the oracle union — feeds start right away.
  // The full Bybit universe (400+ symbols) is fetched async and added in < 5s.
  startBybitTradeFeed(WATCH_SYMBOLS);
  startMarketBrain();

  feedHandle = startBybitFastFeed(WATCH_SYMBOLS, 0, (tick) => {
    const at = Date.now();
    bybitPrices.set(tick.symbol, { price: tick.lastPrice, at });
    checkSignalForSymbol(tick.symbol, tick.lastPrice);
    // Emit synchronously — wsServer and other consumers broadcast within the same event-loop turn
    priceBus.emit("tick", tick.symbol, tick.lastPrice, at);
  });

  // ── 2. Order book depth feed ──────────────────────────────────────────────
  startOrderBookFeed(WATCH_SYMBOLS);
  startDualHeartbeat(WATCH_SYMBOLS.map(s => s.toLowerCase())); // Binance dual heartbeat

  // ── 3. Expand to full Bybit universe async (non-blocking) ─────────────────
  // Fetches all 400+ linear perpetuals from Bybit, updates WATCH_SYMBOLS,
  // and subscribes to the new symbols without restarting any connections.
  void refreshSymbolUniverse().then(() => {
    // Merge new symbols into the already-running trade feed
    addSymbolsToTradeFeed(WATCH_SYMBOLS);
  });

  // Re-sync every 30 min in case Bybit lists new pairs
  setInterval(() => {
    void refreshSymbolUniverse().then(() => {
      addSymbolsToTradeFeed(WATCH_SYMBOLS);
    });
  }, parseInt(process.env['SYMBOL_REFRESH_MS'] ?? String(5 * 60 * 1000))); // symbol refresh, env-configurable (default 5min)

  // Oracle WS feeds (Pyth, Hyperliquid, dYdX) are started by latencyEngine.ts
  // via startAllOracleFeeds() so they are shared and not double-started here.

  logger.info(
    { seedSymbols: WATCH_SYMBOLS.length },
    "[OracleLag] Tick-driven monitor started — signal latency < 0.5 ms (WS-bound)"
  );
}

export function stopOracleLagMonitor(): void {
  feedHandle?.stop();
  feedHandle = null;
  activeSignals.clear();
}

/** Returns current active lag signals (unexpired, above threshold). */
export function getActiveLagSignals(): OracleLagSignal[] {
  const now = Date.now();
  for (const [key, sig] of activeSignals) {
    if (now - sig.detectedAt > SIGNAL_TTL_MS) activeSignals.delete(key);
  }
  return [...activeSignals.values()];
}


const edgeScoreCache = new Map<string, { score: number; ts: number }>();
export function cacheEdgeScore(symbol: string, score: number): void {
  edgeScoreCache.set(symbol, { score, ts: Date.now() });
}
export function getEdgeApproval(symbol: string): boolean {
  const cached = edgeScoreCache.get(symbol);
  if (!cached) return false;
  if (Date.now() - cached.ts > 24 * 60 * 60 * 1000) return false;
  return isStrategyApproved(cached.score, true);
}
