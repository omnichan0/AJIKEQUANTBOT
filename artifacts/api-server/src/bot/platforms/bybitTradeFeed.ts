/**
 * Bybit Public Trade Feed — real-time aggressor tape, no auth needed.
 *
 * Subscribes to `publicTrade.{SYMBOL}` on Bybit's public linear WS.
 * Each frame contains the most recent trades with:
 *   - price, qty, side (Buy/Sell = aggressor)
 *   - timestamp (microsecond precision)
 *
 * This data is used to:
 *  1. Drive the DataFlowReactor particle visualization (Bybit lane density)
 *  2. Feed delta-flow into the order book imbalance engine
 *  3. Give AJIKE a "tape reader" view — who is actually hitting the market
 *
 * Also subscribes to global liquidation events — these are high-signal moments
 * where leveraged positions are force-closed, often causing cascading moves.
 */

import WebSocket from "ws";
import { EventEmitter } from "node:events";
import { logger } from "../../lib/logger";

// ── Types ─────────────────────────────────────────────────────────────────────

export interface PublicTrade {
  symbol:    string;
  side:      "Buy" | "Sell";
  price:     number;
  qty:       number;
  value:     number;      // USD notional = price × qty
  ts:        number;      // epoch ms
  isBlock:   boolean;     // large block trade (> $100k notional)
}

export interface LiquidationEvent {
  symbol:  string;
  side:    "Buy" | "Sell"; // side of the liquidated position
  price:   number;
  qty:     number;
  value:   number;
  ts:      number;
}

// ── Event bus ─────────────────────────────────────────────────────────────────

export const tradeBus = new EventEmitter();
tradeBus.setMaxListeners(16);

// Ring buffers — keep last N trades per symbol for initial WS sync
const TRADE_RING = 50;
const tradeRings = new Map<string, PublicTrade[]>();
const liquidationRing: LiquidationEvent[] = [];

export function getRecentTrades(symbol: string): PublicTrade[] {
  return tradeRings.get(symbol) ?? [];
}

export function getRecentLiquidations(): LiquidationEvent[] {
  return [...liquidationRing];
}

// ── Bybit message shapes ──────────────────────────────────────────────────────

interface BybitTradeMsg {
  topic?: string;
  data?: {
    T: number;   // timestamp ms
    s: string;   // symbol
    S: "Buy" | "Sell";
    v: string;   // qty
    p: string;   // price
    L?: "PlusTick" | "MinusTick" | "ZeroMinusTick" | "ZeroPlusTick";
    BT?: boolean; // block trade
  }[];
}

interface BybitLiquidationMsg {
  topic?: string;
  data?: {
    updatedTime: number;
    symbol:      string;
    side:        "Buy" | "Sell";
    price:       string;
    qty:         string;
  };
}

// ── Connection management ─────────────────────────────────────────────────────

const BYBIT_WS = "wss://stream.bybit.com/v5/public/linear";
const RECONNECT_MS = 3_000;
const BLOCK_THRESHOLD_USD = 100_000;

let ws: WebSocket | null = null;
let watchSymbols: string[] = [];
let stopped = false;
let pingTimer: NodeJS.Timeout | null = null;

function handleTrade(frame: BybitTradeMsg) {
  if (!frame.data) return;
  const at = Date.now();
  for (const t of frame.data) {
    const price = parseFloat(t.p);
    const qty   = parseFloat(t.v);
    if (!isFinite(price) || !isFinite(qty) || price <= 0 || qty <= 0) continue;
    const value = price * qty;
    const trade: PublicTrade = {
      symbol:  t.s,
      side:    t.S,
      price,
      qty,
      value,
      ts:      t.T ?? at,
      isBlock: value >= BLOCK_THRESHOLD_USD || (t.BT ?? false),
    };
    // Ring buffer per symbol
    let ring = tradeRings.get(t.s);
    if (!ring) { ring = []; tradeRings.set(t.s, ring); }
    ring.push(trade);
    if (ring.length > TRADE_RING) ring.splice(0, ring.length - TRADE_RING);
    // Emit
    tradeBus.emit("trade", trade);
  }
}

function handleLiquidation(frame: BybitLiquidationMsg) {
  if (!frame.data) return;
  const d = frame.data;
  const price = parseFloat(d.price);
  const qty   = parseFloat(d.qty);
  if (!isFinite(price) || !isFinite(qty)) return;
  const liq: LiquidationEvent = {
    symbol: d.symbol,
    side:   d.side,
    price,
    qty,
    value:  price * qty,
    ts:     d.updatedTime ?? Date.now(),
  };
  liquidationRing.push(liq);
  if (liquidationRing.length > 200) liquidationRing.splice(0, liquidationRing.length - 200);
  tradeBus.emit("liquidation", liq);
}

function subscribe() {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  // Trade tape — all watched symbols
  const tradeArgs = watchSymbols.map(s => `publicTrade.${s}`);
  // Liquidation stream — global (one topic covers all)
  const liqArgs   = ["allLiquidation.linear"];

  const allArgs = [...tradeArgs, ...liqArgs];
  for (let i = 0; i < allArgs.length; i += 10) {
    ws.send(JSON.stringify({ op: "subscribe", args: allArgs.slice(i, i + 10) }));
  }
}

function connect() {
  if (stopped || watchSymbols.length === 0) return;
  ws = new WebSocket(BYBIT_WS, { perMessageDeflate: false });

  ws.on("open", () => {
    logger.info({ symbols: watchSymbols.length }, "[TradeFeed] Bybit public trade feed connected");
    subscribe();
    pingTimer = setInterval(() => {
      if (ws?.readyState === WebSocket.OPEN) ws.ping();
    }, 20_000);
  });

  ws.on("message", (raw) => {
    try {
      const msg = JSON.parse(raw.toString()) as (BybitTradeMsg | BybitLiquidationMsg);
      const topic = (msg as BybitTradeMsg).topic ?? "";
      if (topic.startsWith("publicTrade."))     handleTrade(msg as BybitTradeMsg);
      else if (topic.startsWith("allLiquidation")) handleLiquidation(msg as BybitLiquidationMsg);
    } catch { /* parse errors non-fatal */ }
  });

  ws.on("pong", () => { /* alive */ });

  ws.on("close", () => {
    if (pingTimer) { clearInterval(pingTimer); pingTimer = null; }
    if (!stopped) {
      logger.warn("[TradeFeed] Disconnected — reconnecting");
      setTimeout(connect, RECONNECT_MS);
    }
  });

  ws.on("error", (err) => {
    logger.warn({ err }, "[TradeFeed] Socket error");
    ws?.close();
  });
}

// ── Public API ────────────────────────────────────────────────────────────────

export function startBybitTradeFeed(symbols: string[]): void {
  if (ws && !stopped) return; // already running
  watchSymbols = [...new Set(symbols)];
  stopped      = false;
  connect();
}

/**
 * Dynamically subscribe to additional symbols without restarting the connection.
 * Called when the full Bybit universe is fetched after the initial seed start.
 */
export function addSymbolsToTradeFeed(newSymbols: string[]): void {
  const before = watchSymbols.length;
  const combined = [...new Set([...watchSymbols, ...newSymbols])];
  const added    = combined.filter((s) => !watchSymbols.includes(s));
  watchSymbols   = combined;

  if (added.length === 0) return;
  logger.info({ added: added.length, total: watchSymbols.length, prev: before }, "[TradeFeed] Symbol universe expanded");

  // If WS is live, subscribe to new topics immediately without reconnecting
  if (ws?.readyState === WebSocket.OPEN) {
    const args = added.map((s) => `publicTrade.${s}`);
    for (let i = 0; i < args.length; i += 10) {
      ws.send(JSON.stringify({ op: "subscribe", args: args.slice(i, i + 10) }));
    }
  }
  // If not connected yet, watchSymbols is already updated — subscribe() will pick them up on next connect
}

export function stopBybitTradeFeed(): void {
  stopped = true;
  if (pingTimer) { clearInterval(pingTimer); pingTimer = null; }
  ws?.close();
  ws = null;
  tradeRings.clear();
  liquidationRing.length = 0;
  logger.info("[TradeFeed] Trade feed stopped");
}
