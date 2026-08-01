/**
 * AJIKE Oracle Feed WebSockets
 *
 * Replaces REST polling entirely. Three persistent WS connections push oracle
 * prices the instant the upstream feed publishes them — before any keeper has
 * submitted the update to an on-chain contract.
 *
 * ┌──────────────────────────────────────────────────────────────────┐
 * │  Feed          Source          Covers          Typical lag edge  │
 * │  Pyth Hermes   pyth.network    GMX v2, Helix   2–5 s before     │
 * │  Hyperliquid   hyperliquid.xyz Hyperliquid     0.5–3 s before   │
 * │  dYdX v4       dydx.trade      dYdX v4         1–4 s before     │
 * └──────────────────────────────────────────────────────────────────┘
 *
 * All three feeds write into the same `oracleWsCache` Map so the latency
 * engine hot path has exactly one Map.get() to call, regardless of source.
 *
 * Key format:  "<platform>:<BYBIT_SYMBOL>"  e.g.  "gmx:BTCUSDT"
 */

import WebSocket from "ws";
import { checkDemoStopsAndTPs } from '../demoMode';
import { logger } from "../../lib/logger";

// ── Shared oracle price cache ─────────────────────────────────────────────────
// Written to by WS push; read synchronously in the latency engine hot path.
// Each entry: platform:symbol → { price (USD mid), at (epoch ms) }
export const oracleWsCache = new Map<string, { price: number; at: number }>();

// ── Connection status (exposed for telemetry) ─────────────────────────────────
export interface OracleFeedStatus {
  connected: boolean;
  reconnects: number;
  lastMsgAt: number;       // epoch ms of last price message
  pricesTracked: number;   // how many symbols currently cached from this feed
}

export const feedStatus: Record<string, OracleFeedStatus> = {
  pyth:         { connected: false, reconnects: 0, lastMsgAt: 0, pricesTracked: 0 },
  hyperliquid:  { connected: false, reconnects: 0, lastMsgAt: 0, pricesTracked: 0 },
  dydx:         { connected: false, reconnects: 0, lastMsgAt: 0, pricesTracked: 0 },
};

// ── Symbol maps ───────────────────────────────────────────────────────────────

// Pyth price feed IDs → Bybit-style symbol
const PYTH_ID_TO_SYMBOL: Record<string, string> = {
  "0xe62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43": "BTCUSDT",
  "0xff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace":  "ETHUSDT",
  "0xef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d": "SOLUSDT",
  "0x3fa4252848f9f0a1480be62745a4629d9eb1322aebab8a791e344b3b9c1adcf5": "ARBUSDT",
  "0x93da3352f9f1d105fdfe4971cfa80e9dd777bfc5d0f683ebb6e1294b92137bb7": "AVAXUSDT",
  "0x8ac0c70fff57e9aefdf5edf44b51d62c2d433653cbb2cf5cc06bb115af04d221": "LINKUSDT",
  "0x4ca4beeca86f0d164160323817a4e42b10010a724c2217c6ee41b54cd4cc61fc": "WIFUSDT",
};

// Normalise a Hyperliquid asset name to Bybit-style symbol
// HL sends bare base assets (BTC, ETH) or already-paired (BTCUSDT) — handle both
function hlAssetToSymbol(asset: string): string {
  if (asset.endsWith("USDT")) return asset;
  if (asset.endsWith("USD"))  return `${asset.slice(0, -3)}USDT`;
  return `${asset}USDT`;
}

// Normalise a dYdX v4 market string to Bybit-style symbol
// dYdX sends "BTC-USD", "ETH-USD", "1000PEPE-USD", etc.
function dydxMarketToSymbol(market: string): string {
  // Strip the trailing -USD / -USDT and re-append USDT
  const base = market.replace(/-USD(T)?$/, "");
  return `${base}USDT`;
}

// ── Generic reconnecting WS helper ────────────────────────────────────────────

interface ReconnectingWsOptions {
  url: string;
  name: string;
  onOpen: (ws: WebSocket) => void;
  onMessage: (data: string) => void;
  pingIntervalMs?: number;
  reconnectDelayMs?: number;
}

function makeReconnectingWs(opts: ReconnectingWsOptions): () => void {
  const { url, name, onOpen, onMessage, pingIntervalMs = 10_000, reconnectDelayMs = 500 } = opts; // 500ms reconnect — military grade
  let stopped = false;
  let ws: WebSocket | null = null;
  let pingTimer: NodeJS.Timeout | null = null;
  const status = feedStatus[name]!;

  function connect() {
    if (stopped) return;
    ws = new WebSocket(url, { perMessageDeflate: false });

    ws.on("open", () => {
      status.connected = true;
      logger.info({ feed: name }, `[OracleWs] ${name} connected`);
      onOpen(ws!);
      // Keep-alive ping
      if (pingIntervalMs > 0) {
        pingTimer = setInterval(() => {
          if (ws?.readyState === WebSocket.OPEN) ws.ping();
        }, pingIntervalMs);
      }
    });

    ws.on("message", (raw) => {
      try {
        onMessage(raw.toString());
        status.lastMsgAt = Date.now();
      } catch { /* parse failures are non-fatal */ }
    });

    ws.on("pong", () => { /* connection alive */ });

    ws.on("close", () => {
      status.connected = false;
      if (pingTimer) { clearInterval(pingTimer); pingTimer = null; }
      if (!stopped) {
        status.reconnects++;
        logger.warn({ feed: name, reconnects: status.reconnects }, `[OracleWs] ${name} disconnected — reconnecting in ${reconnectDelayMs}ms`);
        setTimeout(connect, reconnectDelayMs);
      }
    });

    ws.on("error", (err) => {
      logger.warn({ feed: name, err }, `[OracleWs] ${name} socket error`);
      ws?.close();
    });
  }

  connect();

  return () => {
    stopped = true;
    if (pingTimer) clearInterval(pingTimer);
    ws?.close();
    status.connected = false;
  };
}

// ── Pyth Hermes WS ─────────────────────────────────────────────────────────────
// Publishes signed price attestations for every Pyth feed every 400 ms.
// GMX v2 keepers read from this same feed and submit to Arbitrum ~2–5 s later.
// Helix/Injective uses Pyth via Wormhole bridge — similar delay but cross-chain.

interface PythPriceMessage {
  type: string;
  data?: {
    id?: string;
    price?: { price: string; expo: number; publish_time: number };
  };
}

let stopPyth: (() => void) | null = null;

function startPythFeed(): void {
  const PYTH_WS = "wss://hermes.pyth.network/ws";
  const ids = Object.keys(PYTH_ID_TO_SYMBOL);

  stopPyth = makeReconnectingWs({
    url: PYTH_WS,
    name: "pyth",
    onOpen: (ws) => {
      ws.send(JSON.stringify({ ids, type: "subscribe" }));
    },
    onMessage: (raw) => {
      const msg = JSON.parse(raw) as PythPriceMessage;
      if (msg.type !== "price_update") return;
      const id = msg.data?.id;
      const priceData = msg.data?.price;
      if (!id || !priceData) return;

      const symbol = PYTH_ID_TO_SYMBOL[id];
      if (!symbol) return;

      // Pyth price = parseInt(price) * 10^expo
      const price = parseInt(priceData.price, 10) * Math.pow(10, priceData.expo);
      if (!isFinite(price) || price <= 0) return;

      const at = Date.now();
      // GMX v2 uses Pyth on Arbitrum (keeper submits 2–5 s later)
      _demoCheck((symbol as string), price);
oracleWsCache.set(`gmx:${symbol}`,        { price, at });
      // Helix/Injective uses Pyth via Wormhole bridge (~2–6 s keeper lag)
      _demoCheck((symbol as string), price);
oracleWsCache.set(`helix:${symbol}`,      { price, at });
      // Synthetix v3 uses Pyth on Base (keeper submits 1–3 s later, 1-block settlement delay)
      _demoCheck((symbol as string), price);
oracleWsCache.set(`synthetix:${symbol}`,  { price, at });
      // Vela Exchange uses Pyth + Chainlink on Arbitrum (0.3% threshold keeper lag)
      _demoCheck((symbol as string), price);
oracleWsCache.set(`vela:${symbol}`,       { price, at });

      feedStatus["pyth"]!.pricesTracked = [...oracleWsCache.keys()].filter(k => k.startsWith("gmx:")).length;
    },
  });
}

// ── Hyperliquid allMids WS ────────────────────────────────────────────────────
// Publishes all mid prices on every book update — effectively tick by tick.
// AJIKE sees HL's oracle price the moment it changes, before it's reflected
// in order matching.

interface HlAllMidsMessage {
  channel?: string;
  data?: { mids?: Record<string, string> };
}

let stopHl: (() => void) | null = null;

function startHyperliquidFeed(): void {
  stopHl = makeReconnectingWs({
    url: "wss://api.hyperliquid.xyz/ws",
    name: "hyperliquid",
    onOpen: (ws) => {
      ws.send(JSON.stringify({ method: "subscribe", subscription: { type: "allMids" } }));
    },
    onMessage: (raw) => {
      const msg = JSON.parse(raw) as HlAllMidsMessage;
      if (msg.channel !== "allMids" || !msg.data?.mids) return;
      const at = Date.now();
      let count = 0;
      for (const [asset, midStr] of Object.entries(msg.data.mids)) {
        // Accept ALL assets HL sends — open universe, no static filter
        const symbol = hlAssetToSymbol(asset);
        const price = parseFloat(midStr);
        if (!isFinite(price) || price <= 0) continue;
        _demoCheck((symbol as string), price);
oracleWsCache.set(`hyperliquid:${symbol}`, { price, at });
        count++;
      }
      feedStatus["hyperliquid"]!.pricesTracked = count;
    },
  });
}

// ── dYdX v4 WS ───────────────────────────────────────────────────────────────
// v4_markets channel pushes oracle price updates for all perpetuals.
// dYdX's oracle is in-house (MegaVault) and updates ~1–3 s after market moves.

interface DydxMarketsMessage {
  type?: string;
  channel?: string;
  contents?: {
    markets?: Record<string, { oraclePrice?: string }>;  // initial
    trading?: Record<string, { oraclePrice?: string }>;  // incremental
  };
}

let stopDydx: (() => void) | null = null;

function startDydxFeed(): void {
  stopDydx = makeReconnectingWs({
    url: "wss://indexer.dydx.trade/v4/ws",
    name: "dydx",
    onOpen: (ws) => {
      ws.send(JSON.stringify({ type: "subscribe", channel: "v4_markets" }));
    },
    onMessage: (raw) => {
      const msg = JSON.parse(raw) as DydxMarketsMessage;
      if (msg.channel !== "v4_markets") return;

      // Both initial ("subscribed") and incremental ("channel_data") messages
      const markets = msg.contents?.markets ?? msg.contents?.trading ?? {};
      const at = Date.now();
      let count = 0;
      for (const [market, data] of Object.entries(markets)) {
        if (!data.oraclePrice) continue;
        // Accept ALL dYdX markets — open universe, no static filter
        const symbol = dydxMarketToSymbol(market);
        const price = parseFloat(data.oraclePrice);
        if (!isFinite(price) || price <= 0) continue;
        _demoCheck((symbol as string), price);
oracleWsCache.set(`dydx:${symbol}`, { price, at });
        count++;
      }
      if (count > 0) feedStatus["dydx"]!.pricesTracked = count;
    },
  });
}

// ── Lifecycle ─────────────────────────────────────────────────────────────────

let allStarted = false;

export function startAllOracleFeeds(): void {
  if (allStarted) return;
  allStarted = true;
  startPythFeed();
  startHyperliquidFeed();
  startDydxFeed();
  logger.info("[OracleWs] All oracle WS feeds started — Pyth (GMX+Helix), Hyperliquid, dYdX");
}

export function stopAllOracleFeeds(): void {
  stopPyth?.();
  stopHl?.();
  stopDydx?.();
  allStarted = false;
  oracleWsCache.clear();
  logger.info("[OracleWs] All oracle WS feeds stopped");
}

// Demo stop/TP check on every live price tick
const _notifyCache = new Map<number, (msg: string) => Promise<void>>();
export function registerDemoNotifier(userId: number, fn: (msg: string) => Promise<void>) {
  _notifyCache.set(userId, fn);
}
function _demoCheck(symbol: string, price: number) {
  checkDemoStopsAndTPs(symbol, price, async (userId, msg) => {
    const fn = _notifyCache.get(userId);
    if (fn) await fn(msg).catch(() => {});
  }).catch(() => {});
}
