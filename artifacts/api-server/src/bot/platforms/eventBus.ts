/**
 * eventBus.ts — AJIKE Central Real-Time Event Bus (v28)
 *
 * ALL data flows through this bus. Nothing polls. Nothing scans.
 * Sources PUSH events here → subscribers react instantly.
 *
 * Architecture:
 *   Oracle WS feeds (Pyth/HL/dYdX/Bybit/Polymarket/Kalshi)
 *     → emit("price", tick)
 *       → priceAlerts, riskEngine, lagDetector all fire < 1ms
 *
 *   Order book WS (Bybit)
 *     → emit("book", update)
 *       → icebergDetector, marketMaker, smartMoney fire instantly
 *
 *   Trade feed WS (Bybit)
 *     → emit("trade", fill)
 *       → volumeProfile, VWAP, momentum all update on each fill
 *
 *   Intelligence stream (HN/GDELT/RSS/Twitter)
 *     → emit("intel", event)
 *       → newsbroadcast, sentimentScore fire on each article
 *
 * NO setInterval on any hot path. Everything is event-driven.
 */

import { EventEmitter } from "events";
import { logger } from "../../lib/logger";

// ── Event type definitions ─────────────────────────────────────────────────────
export interface PriceTick {
  symbol:    string;
  price:     number;
  source:    "bybit" | "hyperliquid" | "dydx" | "pyth" | "gmx" | "helix" | "polymarket" | "kalshi";
  timestamp: number; // epoch ms
  bid?:      number;
  ask?:      number;
  volume24h?: number;
  change24h?: number;
}

export interface BookUpdate {
  symbol:  string;
  bids:    [number, number][]; // [price, size][]
  asks:    [number, number][];
  source:  string;
  timestamp: number;
}

export interface TradeEvent {
  symbol:    string;
  price:     number;
  size:      number;
  side:      "Buy" | "Sell";
  source:    string;
  timestamp: number;
}

export interface LiquidationEvent {
  symbol:    string;
  side:      "Buy" | "Sell";
  price:     number;
  size:      number;
  timestamp: number;
}

export interface IntelEvent {
  source:    string;
  title:     string;
  url:       string;
  sentiment: number; // -1 to 1
  isFlash:   boolean;
  timestamp: number;
}

export interface OracleLagSignal {
  symbol:    string;
  lagPct:    number;
  direction: "LONG" | "SHORT";
  platform:  string;
  timestamp: number;
}

export interface FundingEvent {
  symbol:      string;
  fundingRate: number;
  exchange:    string;
  timestamp:   number;
}

export interface WhaleEvent {
  wallet:    string;
  chain:     string;
  symbol:    string;
  action:    "buy" | "sell" | "transfer";
  usdValue:  number;
  timestamp: number;
}

// ── The bus ────────────────────────────────────────────────────────────────────
class AjikeEventBus extends EventEmitter {
  private readonly tickCount: Record<string, number> = {};
  private readonly lastEmit:  Record<string, number>  = {};

  constructor() {
    super();
    this.setMaxListeners(500); // AJIKE has many subscribers
  }

  // ── Core emitters ────────────────────────────────────────────────────────────

  price(tick: PriceTick): void {
    this.tickCount[tick.symbol] = (this.tickCount[tick.symbol] ?? 0) + 1;
    this.lastEmit[`price:${tick.symbol}`] = tick.timestamp;
    this.emit("price", tick);
    this.emit(`price:${tick.symbol}`, tick);
    this.emit(`price:${tick.source}`, tick);
  }

  book(update: BookUpdate): void {
    this.emit("book", update);
    this.emit(`book:${update.symbol}`, update);
  }

  trade(event: TradeEvent): void {
    this.emit("trade", event);
    this.emit(`trade:${event.symbol}`, event);
  }

  liquidation(event: LiquidationEvent): void {
    this.emit("liquidation", event);
    this.emit(`liquidation:${event.symbol}`, event);
  }

  intel(event: IntelEvent): void {
    this.emit("intel", event);
  }

  lag(signal: OracleLagSignal): void {
    this.emit("lag", signal);
    this.emit(`lag:${signal.symbol}`, signal);
  }

  funding(event: FundingEvent): void {
    this.emit("funding", event);
    this.emit(`funding:${event.symbol}`, event);
  }

  whale(event: WhaleEvent): void {
    this.emit("whale", event);
  }

  // ── Subscription helpers ──────────────────────────────────────────────────────
  onPrice(symbol: string, fn: (tick: PriceTick) => void): () => void {
    const ev = `price:${symbol}`;
    this.on(ev, fn);
    return () => this.off(ev, fn);
  }

  onBook(symbol: string, fn: (update: BookUpdate) => void): () => void {
    const ev = `book:${symbol}`;
    this.on(ev, fn);
    return () => this.off(ev, fn);
  }

  onTrade(symbol: string, fn: (event: TradeEvent) => void): () => void {
    const ev = `trade:${symbol}`;
    this.on(ev, fn);
    return () => this.off(ev, fn);
  }

  // ── Diagnostic ───────────────────────────────────────────────────────────────
  stats(): Record<string, unknown> {
    return {
      subscribers: this.eventNames().length,
      ticksTotal:  Object.values(this.tickCount).reduce((a, b) => a + b, 0),
      symbols:     Object.keys(this.tickCount).length,
    };
  }
}

export const bus = new AjikeEventBus();

// ── Log bus health every 60 seconds (non-invasive) ───────────────────────────
setInterval(() => {
  logger.debug(bus.stats(), "[EventBus] health");
}, 60_000);

logger.info("[EventBus] AJIKE Central Real-Time Event Bus online ✅");
