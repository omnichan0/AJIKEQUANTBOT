/**
 * binanceFeed.ts — AJIKE Binance Live Heartbeat Feed (v29)
 *
 * Binance is the world's highest-volume exchange.
 * Bybit + Binance together = the TRUTH about what price actually is.
 * Oracle/DeFi brokers (Pyth, HL, dYdX, Helix, GMX, Polymarket, Kalshi) ALWAYS lag behind.
 * AJIKE sits inside both heartbeats and fires trades when oracles fall behind.
 *
 * ── Why Binance + Bybit dual heartbeat? ──────────────────────────────────────
 *
 *   Bybit alone:  400+ perpetuals, Singapore-based, < 1ms WS latency
 *   Binance alone: 300+ perpetuals, global CDN, massive volume, price discovery leader
 *   Combined:     Cross-validate both. If Bybit AND Binance agree → signal is real.
 *                 If only one shows a move → potential manipulation, skip.
 *
 * Architecture:
 *   wss://fstream.binance.com/stream?streams=btcusdt@aggTrade/ethusdt@aggTrade/...
 *   → aggTrade events (real fills, not synthetic) → binancePrices Map
 *   → priceBus.emit("binance_tick", tick)
 *   → heartbeat fires
 *   → lag check against 7 oracles runs
 *   → if Bybit AND Binance both ahead → fire trade
 *
 * Endpoints used (public, no API key needed):
 *   Spot:    wss://stream.binance.com:9443/stream
 *   Futures: wss://fstream.binance.com/stream
 */

import WebSocket from "ws";
import { EventEmitter } from "node:events";
import { logger } from "../../lib/logger";

// ── Binance price state ───────────────────────────────────────────────────────
// Map key: Bybit-style symbol (e.g. "BTCUSDT")
// value: { price, at (epoch ms), volume (24h), source: "spot"|"futures" }
export const binancePrices = new Map<string, {
  price:   number;
  at:      number;
  volume?: number;
  source:  "spot" | "futures";
}>();

// ── Price bus (re-exported so heartbeat.ts and oracleLag.ts can both listen) ──
export const binanceBus = new EventEmitter();
binanceBus.setMaxListeners(64);

// ── Reconnection state ────────────────────────────────────────────────────────
const feedStatus = {
  futures: { connected: false, reconnects: 0, lastMsgAt: 0, symbols: 0 },
  spot:    { connected: false, reconnects: 0, lastMsgAt: 0, symbols: 0 },
};

// ── Core 50 symbols to watch (expanded dynamically) ──────────────────────────
const BASE_SYMBOLS = [
  "btcusdt","ethusdt","bnbusdt","solusdt","xrpusdt","adausdt","dogeusdt",
  "avaxusdt","dotusdt","maticusdt","linkusdt","uniusdt","ltcusdt","atomusdt",
  "filusdt","aptusdt","arbusdt","opusdt","injusdt","suiusdt","seiusdt",
  "wldusdt","jupusdt","tiausdt","ordiusdt","1000pepeusdt","wifusdt","memeusdt",
  "tonusdt","nearusdt","fetusdt","renderusdt","arusdt","kasusdt","runeusdt",
  "eigenusdt","polusdt","1000shibusdt","galausdt","sandusdt","manausdt",
  "enausdt","ethfiusdt","rezusdt","notusdt","domusdt","mntusdt","strkusdt",
  "blurusdt","cyberusdt",
];

let _futureFeed: WebSocket | null = null;
let _spotFeed:   WebSocket | null = null;
let _watchSymbols: string[] = [...BASE_SYMBOLS];
let _started = false;

// ── Internal: process a single aggTrade event ─────────────────────────────────
function onAggTrade(data: any, source: "spot" | "futures"): void {
  // aggTrade: { s: "BTCUSDT", p: "45234.10", q: "0.003", T: 1234567890 }
  const symbol = (data.s as string).toUpperCase();
  const price  = parseFloat(data.p);
  if (isNaN(price) || price <= 0) return;

  const at = Date.now();
  binancePrices.set(symbol, { price, at, source });
  feedStatus[source].lastMsgAt = at;

  const tick = { symbol, price, at, source, exchange: "binance" };
  binanceBus.emit("tick", tick);
  binanceBus.emit(`tick:${symbol}`, tick);
}

// ── Futures feed (fstream.binance.com) ───────────────────────────────────────
function startFuturesFeed(symbols: string[]): void {
  const streams = symbols.map(s => `${s.toLowerCase()}@aggTrade`).join("/");
  const url = `wss://fstream.binance.com/stream?streams=${streams}`;

  function connect() {
    if (_futureFeed) { try { _futureFeed.terminate(); } catch {} }

    _futureFeed = new WebSocket(url, { perMessageDeflate: false });

    _futureFeed.on("open", () => {
      feedStatus.futures.connected = true;
      feedStatus.futures.symbols   = symbols.length;
      logger.info({ symbols: symbols.length }, "[Binance] Futures feed connected ✅");
    });

    _futureFeed.on("message", (raw: Buffer) => {
      try {
        const msg  = JSON.parse(raw.toString());
        const data = msg.data ?? msg;
        if (data.e === "aggTrade") onAggTrade(data, "futures");
      } catch { /* malformed frame — skip */ }
    });

    _futureFeed.on("error", (err: Error) => {
      logger.debug({ err: err.message }, "[Binance] Futures WS error");
    });

    _futureFeed.on("close", () => {
      feedStatus.futures.connected = false;
      feedStatus.futures.reconnects++;
      const delay = Math.min(30_000, 1_000 * feedStatus.futures.reconnects);
      logger.debug({ delay }, "[Binance] Futures feed disconnected — reconnecting");
      setTimeout(connect, delay);
    });
  }

  connect();
}

// ── Spot feed (stream.binance.com) ───────────────────────────────────────────
function startSpotFeed(symbols: string[]): void {
  const streams = symbols.map(s => `${s.toLowerCase()}@aggTrade`).join("/");
  const url = `wss://stream.binance.com:9443/stream?streams=${streams}`;

  function connect() {
    if (_spotFeed) { try { _spotFeed.terminate(); } catch {} }

    _spotFeed = new WebSocket(url, { perMessageDeflate: false });

    _spotFeed.on("open", () => {
      feedStatus.spot.connected = true;
      feedStatus.spot.symbols   = symbols.length;
      logger.info({ symbols: symbols.length }, "[Binance] Spot feed connected ✅");
    });

    _spotFeed.on("message", (raw: Buffer) => {
      try {
        const msg  = JSON.parse(raw.toString());
        const data = msg.data ?? msg;
        if (data.e === "aggTrade") onAggTrade(data, "spot");
      } catch { /* skip */ }
    });

    _spotFeed.on("error", (err: Error) => {
      logger.debug({ err: err.message }, "[Binance] Spot WS error");
    });

    _spotFeed.on("close", () => {
      feedStatus.spot.connected = false;
      feedStatus.spot.reconnects++;
      const delay = Math.min(30_000, 1_000 * feedStatus.spot.reconnects);
      logger.debug({ delay }, "[Binance] Spot feed disconnected — reconnecting");
      setTimeout(connect, delay);
    });
  }

  connect();
}

// ── Public API ────────────────────────────────────────────────────────────────

/** Start both Binance feeds (futures + spot) */
export function startBinanceFeed(symbols: string[] = BASE_SYMBOLS): void {
  if (_started) return;
  _started = true;
  _watchSymbols = symbols.map(s => s.toLowerCase());

  startFuturesFeed(_watchSymbols);
  // Spot feed gives us the "real" price (futures can have funding premium)
  startSpotFeed(_watchSymbols.slice(0, 50)); // top 50 on spot

  logger.info(
    { symbols: _watchSymbols.length },
    "[Binance] Dual-feed heartbeat started (futures + spot) ❤️"
  );
}

/** Add symbols to the watch list (triggers reconnect with new list) */
export function addBinanceSymbols(newSymbols: string[]): void {
  const added = newSymbols.filter(s => !_watchSymbols.includes(s.toLowerCase()));
  if (!added.length) return;
  _watchSymbols = [..._watchSymbols, ...added.map(s => s.toLowerCase())];
  // Restart futures feed with expanded list
  _started = false;
  startBinanceFeed(_watchSymbols);
}

/** Get Binance's latest price for a symbol */
export function getBinancePrice(symbol: string): { price: number; at: number; source: string } | null {
  return binancePrices.get(symbol.toUpperCase()) ?? null;
}

/** Feed health status */
export function getBinanceFeedStatus() {
  return {
    futures: { ...feedStatus.futures },
    spot:    { ...feedStatus.spot },
    symbols: _watchSymbols.length,
    prices:  binancePrices.size,
  };
}
