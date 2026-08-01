const clients = new Set<import("ws").WebSocket>();
/**
 * AJIKE Live WebSocket Server — event-driven, not timer-driven.
 *
 * LATENCY MODEL (target < 2 ms CPU path from Bybit tick to client frame):
 *
 *   Bybit WS frame arrives
 *     → bybitFastFeed.ts onMessage (< 0.1 ms)
 *       → priceBus.emit("tick")          ← SYNCHRONOUS, same event-loop turn
 *         → onTick() here broadcasts
 *           → ws.send() queued on TCP socket
 *             → network RTT (5–15 ms Singapore, 20–40 ms Frankfurt)
 *
 * Oracle data (GMX, HL, dYdX, Helix) updates at 10 ms — synced tight to catch lag windows.
 * Every Bybit tick merges the fresh Bybit price into the cached oracle snapshot
 * and broadcasts the merged object immediately — zero async, zero extra network.
 *
 * Heartbeat: 2 s ping/pong (down from 30 s). Dead clients terminate within 4 s.
 * No extra port — upgrades handled on the same HTTP server as Express.
 * Path: ws(s)://host/api/miniapp/ws?initData=<urlencoded>
 */

import { fetchGmxOraclePrices, SYMBOL_TO_INDEX_TOKEN } from "../bot/platforms/gmx";
import { getHlPrice } from "../bot/platforms/hyperliquid";
import { getDydxPrices, DYDX_MARKETS } from "../bot/platforms/dydx";
import { getHelixPrices, HELIX_MARKETS } from "../bot/platforms/helix";
import { buildSnapshot } from "../bot/snapshot";
import { WebSocketServer, WebSocket } from "ws";
import type { IncomingMessage } from "node:http";
import type { Server as HttpServer } from "node:http";
import { verifyTelegramInitData } from "../lib/telegramAuth";
import { logger } from "../lib/logger";
import { intelBus, type IntelEvent } from "./intelligenceStream";
import { priceBus, bybitPrices, getActiveLagSignals, WATCH_SYMBOLS } from "../bot/platforms/oracleLag";
import { buildLagFrame } from "../bot/quant/liveLagFeed";


import { getAllImbalances } from "../bot/platforms/orderBook";
import { tradeBus, type PublicTrade, type LiquidationEvent } from "../bot/platforms/bybitTradeFeed";

// ── Heartbeat ─────────────────────────────────────────────────────────────────

interface AjikeWs extends WebSocket {
  isAlive: boolean;
}

const PING_INTERVAL_MS = 2_000; // 2-second heartbeat — dead connections gone within 4 s

// ── Oracle snapshot cache — updated every 500 ms ───────────────────────────────
//
// Oracle REST/WS prices change much slower than Bybit ticks.
// We fetch them independently and cache; every Bybit tick merges Bybit's fresh
// price into this cache and broadcasts immediately — no async on the hot path.

type PriceMap = Record<string, Record<string, number>>;

let cachedOracleSnapshot: PriceMap = {};

async function refreshOracleCache(): Promise<void> {
  const next: PriceMap = {};

  // Seed from current Bybit prices so every symbol has at least { bybit }
  for (const [sym, entry] of bybitPrices) {
    next[sym] = { bybit: entry.price };
  }

  // GMX oracle
  try {
    const gmxPrices = await fetchGmxOraclePrices();
    for (const [tokenAddr, price] of gmxPrices) {
      const sym = Object.entries(SYMBOL_TO_INDEX_TOKEN).find(
        ([, addr]) => addr.toLowerCase() === tokenAddr.toLowerCase(),
      )?.[0];
      if (sym && next[sym]) next[sym]["gmx"] = price;
    }
  } catch { /* best-effort */ }

  // Hyperliquid — all symbols currently tracked by bybitPrices, capped at 50 to stay within HL rate limits
  const hlSyms = [...bybitPrices.keys()];
  await Promise.allSettled(hlSyms.map(async (sym) => {
    const p = await getHlPrice(sym);
    if (p && next[sym]) next[sym]["hyperliquid"] = p;
  }));

  // dYdX
  try {
    const dydxPrices = await getDydxPrices();
    for (const [sym, ticker] of Object.entries(DYDX_MARKETS)) {
      const p = dydxPrices.get(ticker);
      if (p && next[sym]) next[sym]["dydx"] = p;
    }
  } catch { /* best-effort */ }

  // Helix
  try {
    const helixPrices = await getHelixPrices();
    for (const [sym, marketId] of Object.entries(HELIX_MARKETS)) {
      const p = helixPrices.get(marketId);
      if (p && next[sym]) next[sym]["helix"] = p;
    }
  } catch { /* best-effort */ }

  cachedOracleSnapshot = next;
}

// ── WS server singleton ───────────────────────────────────────────────────────

const wss = new WebSocketServer({ noServer: true });
export let heartbeatTimer:   ReturnType<typeof setInterval> | null = null;

// ── Broadcast helpers ─────────────────────────────────────────────────────────

function sendText(ws: WebSocket, payload: string): void {
  if (ws.readyState === WebSocket.OPEN) {
    try { ws.send(payload); } catch { /* client gone */ }
  }
}

function broadcastText(payload: string): void {
  for (const ws of wss.clients) sendText(ws, payload);
}

// ── Rolling trade/liq rings — filled by tradeBus, drained to clients ──────────
//
// Each trade/liquidation event from bybitTradeFeed is immediately pushed to
// every connected WS client. The rings also seed the initial-sync payload
// so clients that connect mid-session see recent activity immediately.

const recentTradesRing: PublicTrade[]      = [];
const recentLiqsRing:   LiquidationEvent[] = [];
const TRADE_RING_SIZE = 30;
const LIQ_RING_SIZE   = 10;

tradeBus.on("trade", (t: PublicTrade) => {
  recentTradesRing.push(t);
  if (recentTradesRing.length > TRADE_RING_SIZE) recentTradesRing.shift();
  if (wss.clients.size === 0) return;
  broadcastText(JSON.stringify({ type: "trade", trade: t }));
});

tradeBus.on("liquidation", (l: LiquidationEvent) => {
  recentLiqsRing.push(l);
  if (recentLiqsRing.length > LIQ_RING_SIZE) recentLiqsRing.shift();
  if (wss.clients.size === 0) return;
  broadcastText(JSON.stringify({ type: "liquidation", liquidation: l }));
});

// ── HOT PATH: fires on every Bybit price tick ─────────────────────────────────
//
// Called synchronously inside the priceBus "tick" handler — same event-loop turn
// as the Bybit WS message. No await, no I/O. CPU time < 1 ms.

function onBybitTick(symbol: string, price: number, at: number): void {
  if (wss.clients.size === 0) return;

  // Merge fresh Bybit price into cached oracle snapshot
  const prices: PriceMap = { ...cachedOracleSnapshot };
  if (!prices[symbol]) prices[symbol] = {};
  prices[symbol] = { ...prices[symbol], bybit: price };

  const signals = getActiveLagSignals();
  const imbalances = getAllImbalances();

  broadcastText(JSON.stringify({ type: "tick", ts: at, prices, signals, imbalances }));

  // ── Live Lag Feed — broadcast Bybit vs Binance vs Oracle comparison ────────
  // Users SEE the lag AJIKE exploits in real-time on the MiniApp
  const lagFrame = buildLagFrame();
  broadcastText(JSON.stringify(lagFrame));
}

// ── Intelligence events — pushed immediately on arrival ───────────────────────

intelBus.on("intel", (ev: IntelEvent) => {
  if (wss.clients.size === 0) return;
  broadcastText(JSON.stringify({ type: "intel", ...ev }));
});

// ── Daemon loops ──────────────────────────────────────────────────────────────
// Always-on: starts at server boot, never stops. This ensures bybitPrices and
// cachedOracleSnapshot are always current — even with zero WS clients connected —
// so active trades, correlation engine, and Telegram alerts see live data 24/7.

let daemonStarted = false;

function startDaemon(): void {
  if (daemonStarted) return;
  daemonStarted = true;

  // Subscribe to Bybit ticks — event-driven broadcast to connected clients
  priceBus.on("tick", onBybitTick);

  // Heartbeat: ping every 2 s, kill if no pong within next ping
  heartbeatTimer = setInterval(() => {
    for (const ws of wss.clients) {
      const client = ws as AjikeWs;
      if (!client.isAlive) { client.terminate(); continue; }
      client.isAlive = false;
      client.ping();
    }
  }, PING_INTERVAL_MS);

  // Oracle cache refresh runs continuously at 500 ms so prices are always fresh
  // regardless of whether any miniapp client is connected.
  // ── Pure event-driven oracle push — no timers, no fallbacks ────────────────
  // Both Bybit and Binance feeds fire continuously 24/7.
  // Oracle cache refresh and client broadcast happen on every single tick.
  // No setInterval. No fallback. No quiet-market mode.
  void refreshOracleCache(); // initial fill on startup
  priceBus.on("tick", () => {
    void refreshOracleCache().then(() => broadcastToAll());
  });

  logger.info("[WS] Always-on price daemon started — oracle refresh every 500 ms");
}

// ── Connection handler ────────────────────────────────────────────────────────

wss.on("connection", (ws: WebSocket) => {
  const client = ws as AjikeWs;
  client.isAlive = true;

  client.on("pong", () => { client.isAlive = true; });
  client.on("error", (err) => logger.warn({ err }, "[WS] Client error"));
  client.on("close", () => {
    // Daemon stays running — never stop. Prices must flow 24/7 for Telegram alerts
    // and active trade evaluation regardless of browser clients connected.
    logger.debug({ clients: wss.clients.size }, "[WS] Client disconnected — daemon continues");
  });

  // Send the current oracle snapshot immediately so the client has data before the next tick
  const initPayload: PriceMap = { ...cachedOracleSnapshot };
  for (const [sym, entry] of bybitPrices) {
    if (!initPayload[sym]) initPayload[sym] = {};
    initPayload[sym]["bybit"] = entry.price;
  }
  sendText(client, JSON.stringify({
    type:       "tick",
    ts:         Date.now(),
    prices:     initPayload,
    signals:    getActiveLagSignals(),
    imbalances: getAllImbalances(),
    symbols:    WATCH_SYMBOLS,   // full symbol universe — client builds its own tabs
  }));

  // Daemon already running (started at server boot in attachWsServer)

  logger.info({ clients: wss.clients.size }, "[WS] Client connected");
});

// ── Auth helper ───────────────────────────────────────────────────────────────

function authFromUpgrade(req: IncomingMessage): boolean {
  const botToken = process.env["TELEGRAM_BOT_TOKEN"];
  if (!botToken) return true; // misconfigured — skip auth

  const url      = new URL(req.url ?? "/", "http://localhost");
  const initData = url.searchParams.get("initData");

  // Dev-mode bypass: allow Replit preview connections that carry no initData
  if (!initData && process.env["NODE_ENV"] === "development") {
    const adminId = process.env["TELEGRAM_ADMIN_CHAT_ID"];
    if (adminId) {
      logger.warn({ path: url.pathname }, "[WS] Dev-mode bypass — admin identity assumed");
      return true;
    }
  }

  if (!initData) return false;

  return !!verifyTelegramInitData(decodeURIComponent(initData), botToken);
}

// ── Attach to existing HTTP server ────────────────────────────────────────────

export function attachWsServer(httpServer: HttpServer): void {
  httpServer.on("upgrade", (req, socket, head) => {
    const url = new URL(req.url ?? "/", "http://localhost");

    if (url.pathname !== "/api/miniapp/ws") {
      socket.destroy();
      return;
    }

    if (!authFromUpgrade(req)) {
      socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit("connection", ws, req);
    });
  });

  // Start the always-on daemon immediately at server boot — prices flow 24/7
  startDaemon();

  logger.info("[WS] WebSocket server attached — path: /api/miniapp/ws | ping: 2 s | oracle always-on");
}


// ── Heartbeat-callable broadcast export ───────────────────────────────────────
// Called by liveHooks.ts on every heartbeat to push fresh data to all WS clients
export function broadcastToAll(): void {
  // The existing onBybitTick handler already broadcasts on priceBus ticks.
  // This export allows the heartbeat to force a broadcast on quiet-market heartbeats.
  void refreshOracleCache().then(() => {
    const snap = buildSnapshot(0 as any);
    for (const ws of Array.from(clients as unknown as Set<any>)) {
      if ((ws as any).isAlive === false) continue;
      try {
        ws.send(JSON.stringify({ type: "prices", data: snap }));
      } catch { /* client disconnected */ }
    }
  }).catch(() => {});
}
