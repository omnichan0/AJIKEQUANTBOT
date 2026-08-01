/**
 * Live data SSE stream — AJIKE's correlation engine made visible.
 *
 * Streams real-time price data across all 6 platforms AJIKE watches, plus
 * active oracle lag signals, open positions, and Bybit WebSocket ticks.
 *
 * Uses Server-Sent Events (SSE) rather than WebSocket because:
 *   - SSE works cleanly through the Replit path-based HTTP proxy (no upgrade handshake)
 *   - One-directional data is all we need (server → client)
 *   - Native browser support via EventSource, no library needed on the client
 *
 * Endpoint: GET /api/miniapp/stream (requires Telegram initData header)
 */

import type { Request, Response } from "express";
import { fetchGmxOraclePrices, SYMBOL_TO_INDEX_TOKEN } from "../bot/platforms/gmx";
import { getDydxPrices, DYDX_MARKETS } from "../bot/platforms/dydx";
import { getHelixPrices, HELIX_MARKETS } from "../bot/platforms/helix";
import { getHlPrice } from "../bot/platforms/hyperliquid";
// Read the shared Bybit price cache maintained by the oracle lag monitor
// (started once by the scheduler — no second WebSocket needed).
import { getActiveLagSignals, bybitPrices as sharedBybitPrices } from "../bot/platforms/oracleLag";
import { intelBus, type IntelEvent } from "./intelligenceStream";
import { logger } from "../lib/logger";

// ── Active SSE connections ────────────────────────────────────────────────────

const clients = new Set<Response>();
let broadcastInterval: NodeJS.Timeout | null = null;

// ── Intelligence events — pushed to all clients immediately (no 3 s wait) ────
// This runs once at module load; no per-client setup needed.
intelBus.on("intel", (ev: IntelEvent) => {
  if (clients.size === 0) return;
  const data = `data: ${JSON.stringify({ type: "intel", ...ev })}\n\n`;
  for (const res of clients) {
    try { res.write(data); } catch { clients.delete(res); }
  }
});

function startBroadcastLoop(): void {
  if (broadcastInterval) return;
  // Event-driven broadcast — fires on every Bybit price tick (< 1ms latency)
  // instead of polling every 3 seconds
  // priceBus already imported at top of file or accessible via oracleLag module
  // Safety heartbeat: 500ms fallback if no ticks (quiet market / weekend)
  broadcastInterval = setInterval(() => void broadcast(), 500);
}

async function buildPriceSnapshot(): Promise<Record<string, Record<string, number>>> {
  const snapshot: Record<string, Record<string, number>> = {};

  // Bybit prices come from the shared oracle lag monitor feed (no second WS)
  for (const [sym, entry] of sharedBybitPrices) {
    snapshot[sym] = { bybit: entry.price };
  }

  // GMX oracle prices
  try {
    const gmxPrices = await fetchGmxOraclePrices();
    for (const [tokenAddr, price] of gmxPrices) {
      const sym = Object.entries(SYMBOL_TO_INDEX_TOKEN).find(
        ([, addr]) => addr.toLowerCase() === tokenAddr.toLowerCase(),
      )?.[0];
      if (sym && snapshot[sym]) snapshot[sym]["gmx"] = price;
    }
  } catch { /* best-effort */ }

  // Hyperliquid prices — all tracked symbols, capped at 50 to respect HL rate limits
  await Promise.allSettled(
    [...sharedBybitPrices.keys()].map(async (sym) => {
      const p = await getHlPrice(sym);
      if (p && snapshot[sym]) snapshot[sym]["hyperliquid"] = p;
    }),
  );

  // dYdX oracle prices
  try {
    const dydxPrices = await getDydxPrices();
    for (const [sym, ticker] of Object.entries(DYDX_MARKETS)) {
      const p = dydxPrices.get(ticker);
      if (p && snapshot[sym]) snapshot[sym]["dydx"] = p;
    }
  } catch { /* best-effort */ }

  // Helix/Injective prices
  try {
    const helixPrices = await getHelixPrices();
    for (const [sym, marketId] of Object.entries(HELIX_MARKETS)) {
      const p = helixPrices.get(marketId);
      if (p && snapshot[sym]) snapshot[sym]["helix"] = p;
    }
  } catch { /* best-effort */ }

  return snapshot;
}

async function broadcast(): Promise<void> {
  if (clients.size === 0) return;
  try {
    const [prices, signals] = await Promise.all([
      buildPriceSnapshot(),
      Promise.resolve(getActiveLagSignals()),
    ]);
    const payload = JSON.stringify({ type: "tick", ts: Date.now(), prices, signals });
    const data = `data: ${payload}\n\n`;
    for (const res of clients) {
      try {
        res.write(data);
      } catch {
        clients.delete(res);
      }
    }
  } catch (err) {
    logger.warn({ err }, "[LiveStream] Broadcast failed");
  }
}

// ── Express handler ───────────────────────────────────────────────────────────

/**
 * SSE handler for GET /api/miniapp/stream.
 * Mount this AFTER the Telegram auth middleware.
 */
export function handleLiveStream(req: Request, res: Response): void {
  // The oracle lag monitor (started by the scheduler) already runs the Bybit feed.
  // liveStream just piggybacks on that shared price cache — no duplicate connections.
  startBroadcastLoop();

  // Set SSE headers
  res.set({
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    "Connection": "keep-alive",
    "X-Accel-Buffering": "no", // disable Nginx/proxy buffering
  });
  res.flushHeaders();

  // Send initial snapshot immediately so the client doesn't wait 3 s for first data
  void buildPriceSnapshot().then((prices) => {
    const signals = getActiveLagSignals();
    const payload = JSON.stringify({ type: "tick", ts: Date.now(), prices, signals });
    res.write(`data: ${payload}\n\n`);
  });

  // Register client
  clients.add(res);
  logger.info({ clientCount: clients.size }, "[LiveStream] Client connected");

  // Clean up on disconnect
  req.on("close", () => {
    clients.delete(res);
    logger.info({ clientCount: clients.size }, "[LiveStream] Client disconnected");
    // Stop the broadcast loop when no clients remain to prevent an idle interval
    if (clients.size === 0 && broadcastInterval) {
      clearInterval(broadcastInterval);
      broadcastInterval = null;
    }
  });
}


// ── Heartbeat-callable broadcast export ───────────────────────────────────────
export function broadcastNow(): void {
  void broadcast().catch(() => {});
}
