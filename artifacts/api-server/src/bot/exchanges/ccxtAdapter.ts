import ccxt, { type Exchange } from "ccxt";
import { logger } from "../../lib/logger";
import type { ExchangeClient, ExchangeCreds, PublicCandle, OpenPosition } from "./types";

/**
 * Generic adapter over ccxt's unified API so AJIKE can trade perpetual swaps
 * on any of: binance, okx, bitget, kucoinfutures, gateio, mexc — using the
 * exact same interface as the native Bybit client.
 */

const TIMEFRAME_MAP: Record<"15" | "60" | "240" | "D", string> = { "15": "15m", "60": "1h", "240": "4h", "D": "1d" };

/** Convert AJIKE's Bybit-style symbol ("BTCUSDT") into ccxt's unified perpetual symbol ("BTC/USDT:USDT"). */
function toCcxtSymbol(symbol: string, marketType = "swap"): string {
  const s = symbol.toUpperCase().replace("/", "");
  if (!s.endsWith("USDT")) return s;
  const base = s.slice(0, -4);
  if (marketType === "spot" || marketType === "margin") return `${base}/USDT`;
  return `${base}/USDT:USDT`;
}

function detectCcxtType(symbol: string): string {
  const s = symbol.toUpperCase();
  if (s.includes("/") && !s.includes(":")) return "spot";
  if (/[_-]\d{6}$/.test(s)) return "future";
  if (/\d{4,}-[CP]$/.test(s)) return "option";
  return "swap";
}

const publicClients = new Map<string, Exchange>();

function getExchangeCtor(exchangeId: string): new (config: Record<string, unknown>) => Exchange {
  const ctor = (ccxt as unknown as Record<string, new (config: Record<string, unknown>) => Exchange>)[exchangeId];
  if (!ctor) throw new Error(`Unsupported exchange: ${exchangeId}`);
  return ctor;
}

function makeClient(exchangeId: string, creds?: ExchangeCreds): Exchange {
  const Ctor = getExchangeCtor(exchangeId);
  const ex = new Ctor({
    apiKey: creds?.apiKey,
    secret: creds?.apiSecret,
    enableRateLimit: true,
    options: { defaultType: "swap" },
  });
  if (creds?.testnet) {
    try {
      ex.setSandboxMode(true);
    } catch {
      logger.warn({ exchangeId }, "Exchange has no ccxt sandbox mode — falling back to live endpoints for testnet request");
    }
  }
  return ex;
}

function publicClient(exchangeId: string): Exchange {
  let client = publicClients.get(exchangeId);
  if (!client) {
    client = makeClient(exchangeId);
    publicClients.set(exchangeId, client);
  }
  return client;
}

export function makeCcxtExchangeClient(exchangeId: string): ExchangeClient {
  return {
    name: exchangeId,

    async getUsdtBalance(creds: ExchangeCreds) {
      const ex = makeClient(exchangeId, creds);
      const balance = await ex.fetchBalance({ type: "swap" });
      const usdt = balance["USDT"];
      return usdt && typeof usdt.total === "number" ? usdt.total : Number(usdt?.total ?? 0);
    },

    async getPublicKlineSeries(symbol, interval, limit = 100): Promise<PublicCandle[]> {
      try {
        const ex = publicClient(exchangeId);
        const timeframe = TIMEFRAME_MAP[interval];
        const ohlcv = await ex.fetchOHLCV(toCcxtSymbol(symbol), timeframe, undefined, limit);
        return ohlcv.map((c) => ({
          ts: Number(c[0]),
          open: Number(c[1]),
          high: Number(c[2]),
          low: Number(c[3]),
          close: Number(c[4]),
          volume: Number(c[5]),
        }));
      } catch (err) {
        logger.warn({ err, exchangeId, symbol }, "ccxt public kline fetch failed");
        return [];
      }
    },

    async getPublicKlineHistory(symbol, interval, count = 2000): Promise<PublicCandle[]> {
      const intervalMs: Record<"15" | "60" | "240" | "D", number> = {
        "15": 15 * 60 * 1000,
        "60": 60 * 60 * 1000,
        "240": 4 * 60 * 60 * 1000,
        "D": 24 * 60 * 60 * 1000,
      };
      const PAGE = 1000;
      const ex = publicClient(exchangeId);
      const timeframe = TIMEFRAME_MAP[interval];
      const ccxtSymbol = toCcxtSymbol(symbol);
      const all: PublicCandle[] = [];
      let since = Date.now() - count * intervalMs[interval];
      let guard = 0;
      const maxRequests = Math.ceil(count / PAGE) + 3;

      while (all.length < count && guard < maxRequests) {
        guard++;
        try {
          const ohlcv = await ex.fetchOHLCV(ccxtSymbol, timeframe, since, PAGE);
          if (!ohlcv || ohlcv.length === 0) break;
          for (const c of ohlcv) {
            all.push({
              ts: Number(c[0]),
              open: Number(c[1]),
              high: Number(c[2]),
              low: Number(c[3]),
              close: Number(c[4]),
              volume: Number(c[5]),
            });
          }
          const lastTs = ohlcv[ohlcv.length - 1]?.[0];
          if (lastTs === undefined) break;
          const nextSince = Number(lastTs) + intervalMs[interval];
          if (nextSince <= since) break; // exchange isn't advancing — stop instead of looping forever
          since = nextSince;
          if (ohlcv.length < PAGE) break; // caught up to present / no more candles available
        } catch (err) {
          logger.warn({ err, exchangeId, symbol }, "ccxt public kline history page fetch failed");
          break;
        }
      }

      const seen = new Set<number>();
      const deduped = all.filter((c) => (seen.has(c.ts) ? false : (seen.add(c.ts), true)));
      deduped.sort((a, b) => a.ts - b.ts);
      return deduped.slice(Math.max(0, deduped.length - count));
    },

    async getOpenPositions(creds, symbol): Promise<OpenPosition[]> {
      const ex = makeClient(exchangeId, creds);
      const ccxtSymbol = toCcxtSymbol(symbol);
      const positions = await ex.fetchPositions([ccxtSymbol]);
      return positions
        .filter((p) => Number(p.contracts ?? 0) > 0)
        .map((p) => ({
          side: p.side === "short" ? "Sell" : "Buy",
          size: String(p.contracts ?? 0),
          avgPrice: String(p.entryPrice ?? 0),
          unrealisedPnl: String(p.unrealizedPnl ?? 0),
        }));
    },

    async setLeverage(creds, symbol, leverage) {
      const ex = makeClient(exchangeId, creds);
      try {
        await ex.setLeverage(leverage, toCcxtSymbol(symbol));
      } catch (err) {
        logger.warn({ err, exchangeId }, "ccxt setLeverage failed (may already be set)");
      }
    },

    async placeMarketOrder(creds, symbol, side, qty) {
      const ex = makeClient(exchangeId, creds);
      const ccxtSide = side === "Buy" ? "buy" : "sell";
      const mType = detectCcxtType(symbol);
      return ex.createOrder(toCcxtSymbol(symbol, mType), "market", ccxtSide, Number(qty));
    },

    async closeAllPositions(creds, symbol) {
      const client = makeCcxtExchangeClient(exchangeId);
      const positions = await client.getOpenPositions(creds, symbol);
      const closed: unknown[] = [];
      for (const pos of positions) {
        const closeSide = pos.side === "Buy" ? "Sell" : "Buy";
        closed.push(await client.placeMarketOrder(creds, symbol, closeSide, pos.size));
      }
      return closed;
    },

    async validateSymbol(symbolRaw) {
      const symbol = symbolRaw.trim().toUpperCase();
      try {
        const ex = publicClient(exchangeId);
        await ex.loadMarkets();
        const ok = ex.markets ? Object.prototype.hasOwnProperty.call(ex.markets, toCcxtSymbol(symbol)) : true;
        return { ok, symbol };
      } catch (err) {
        logger.warn({ err, exchangeId, symbol }, "ccxt symbol validation failed — allowing through");
        return { ok: true, symbol };
      }
    },
  };
}
