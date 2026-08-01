/**
 * "The Fast Eye" — a keyless, public Bybit WebSocket ticker stream used purely as a
 * lead indicator for sudden price spikes. This module never trades on its own; it just
 * calls `onSpike` when a large, fast price move is detected so the caller can decide
 * (behind the polymarketArbitrageEnabled kill switch) whether to react.
 */
import WebSocket from "ws";
import { logger } from "../../lib/logger";

const BYBIT_WS_URL = "wss://stream.bybit.com/v5/public/linear";
const RECONNECT_DELAY_MS = 5000;

export interface SpikeEvent {
  symbol: string;
  lastPrice: number;
  priorPrice: number;
  deltaAbs: number;
  deltaPct: number;
}

interface BybitTickerMessage {
  topic?: string;
  data?: { lastPrice?: string; symbol?: string };
}

/**
 * Opens a persistent public ws connection tracking `symbols` and fires `onSpike`
 * whenever a tick moves more than `minPctMove` (as a fraction, e.g. 0.0015 = 0.15%) in a
 * single update — a percentage threshold works uniformly across assets of any price,
 * unlike a fixed dollar amount. Auto-reconnects on drop. Returns a stop() to tear down.
 */
export function startBybitFastFeed(
  symbols: string[],
  minPctMove: number,
  onSpike: (spike: SpikeEvent) => void,
): { stop: () => void } {
  let stopped = false;
  let ws: WebSocket | null = null;
  const lastPrices = new Map<string, number>();

  function connect() {
    if (stopped) return;
    ws = new WebSocket(BYBIT_WS_URL);

    ws.on("open", () => {
      logger.info({ symbols }, "Bybit fast feed connected");
      ws?.send(JSON.stringify({ op: "subscribe", args: symbols.map((s) => `tickers.${s}`) }));
    });

    ws.on("message", (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as BybitTickerMessage;
        const symbol = msg.data?.symbol;
        const priceStr = msg.data?.lastPrice;
        if (!symbol || !priceStr) return;
        const price = Number(priceStr);
        const prior = lastPrices.get(symbol);
        if (prior !== undefined && prior > 0) {
          const deltaAbs = price - prior;
          const deltaPct = deltaAbs / prior;
          if (Math.abs(deltaPct) >= minPctMove) {
            onSpike({ symbol, lastPrice: price, priorPrice: prior, deltaAbs, deltaPct });
          }
        }
        lastPrices.set(symbol, price);
      } catch (err) {
        logger.warn({ err }, "Bybit fast feed message parse failed");
      }
    });

    ws.on("close", () => {
      if (!stopped) setTimeout(connect, RECONNECT_DELAY_MS);
    });
    ws.on("error", (err) => {
      logger.warn({ err }, "Bybit fast feed socket error");
      ws?.close();
    });
  }

  connect();

  return {
    stop: () => {
      stopped = true;
      ws?.close();
    },
  };
}
