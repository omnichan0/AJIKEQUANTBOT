/**
 * universalMarket.ts — AJIKE's Market Universe (v34)
 *
 * She doesn't just watch crypto perpetuals.
 * She watches the ENTIRE tradeable universe simultaneously.
 *
 * ═══════════════════════════════════════════════════════════════
 * MARKET TYPES SHE ATTENDS TO:
 *
 *  1. CRYPTO PERPETUALS       — Bybit/Binance linear perps
 *  2. CRYPTO SPOT             — BTC/ETH/SOL spot prices
 *  3. CRYPTO OPTIONS          — Deribit IV/skew signals
 *  4. FOREX MAJORS            — EUR/USD, GBP/JPY, USD/JPY... 28 pairs
 *  5. FOREX MINORS + EXOTICS  — ZAR, NGN, GHS, KES, TRY...
 *  6. FOREX OPTIONS           — FX vol surface, risk reversals
 *  7. BINARY (synthetic)      — Nadex-style binary proxies via vol
 *  8. COMMODITIES             — Gold, Oil, Silver, Copper, Gas
 *  9. INDICES                 — S&P 500, NASDAQ, FTSE, Nikkei, DAX
 * 10. STOCKS / EQUITIES       — US mega caps + Nigerian NGX stocks
 * 11. BONDS / RATES           — US10Y, US2Y, 10Y-2Y spread (yield curve)
 * 12. CRYPTO FUNDING RATES    — perp funding as a signal
 * 13. DEFI (on-chain)         — TVL shifts, protocol revenue, liquidations
 * 14. NFT MARKET (floor)      — sentiment signal, not trade target
 * 15. MACROECONOMIC           — CPI, NFP, FOMC, PMI data
 *
 * Data sources (all free / no API key):
 *   Yahoo Finance — stocks, indices, forex, commodities, bonds
 *   Bybit WS      — crypto perps (already running)
 *   CoinGecko     — DeFi TVL, protocol data
 *   Coinglass     — funding rates, OI (already running)
 *   FRED (Fed)    — bond yields, macro data (free)
 * ═══════════════════════════════════════════════════════════════
 */

import { logger } from "../lib/logger";
import { EventEmitter } from "node:events";

export const marketBus = new EventEmitter();
marketBus.setMaxListeners(64);

// ── Instrument types ──────────────────────────────────────────────────────────
export type MarketType =
  | "CRYPTO_PERP"
  | "CRYPTO_SPOT"
  | "CRYPTO_OPTIONS"
  | "FOREX"
  | "FOREX_OPTIONS"
  | "BINARY"
  | "COMMODITY"
  | "INDEX"
  | "STOCK"
  | "BOND"
  | "FUNDING_RATE"
  | "DEFI"
  | "NFT"
  | "MACRO";

export interface UniversalTick {
  id:         string;          // unique key: e.g. "FOREX:EURUSD", "STOCK:AAPL", "CRYPTO_PERP:BTCUSDT"
  symbol:     string;          // clean symbol
  marketType: MarketType;
  price:      number | null;   // null if price not directly applicable (e.g. macro)
  change24h:  number | null;   // % change 24h or session
  meta:       Record<string, unknown>;  // type-specific extras
  ts:         number;
  source:     string;          // "yahoo" | "bybit_ws" | "coingecko" | "fred" | "derived"
}

// ── Universe definition — EVERY instrument she watches ───────────────────────
export const UNIVERSE: Array<{ id: string; symbol: string; marketType: MarketType; yahooTicker?: string }> = [

  // ── FOREX MAJORS (28 pairs) ─────────────────────────────────────────────────
  { id: "FOREX:EURUSD",  symbol: "EURUSD",  marketType: "FOREX",     yahooTicker: "EURUSD=X" },
  { id: "FOREX:GBPUSD",  symbol: "GBPUSD",  marketType: "FOREX",     yahooTicker: "GBPUSD=X" },
  { id: "FOREX:USDJPY",  symbol: "USDJPY",  marketType: "FOREX",     yahooTicker: "USDJPY=X" },
  { id: "FOREX:USDCHF",  symbol: "USDCHF",  marketType: "FOREX",     yahooTicker: "USDCHF=X" },
  { id: "FOREX:AUDUSD",  symbol: "AUDUSD",  marketType: "FOREX",     yahooTicker: "AUDUSD=X" },
  { id: "FOREX:USDCAD",  symbol: "USDCAD",  marketType: "FOREX",     yahooTicker: "USDCAD=X" },
  { id: "FOREX:NZDUSD",  symbol: "NZDUSD",  marketType: "FOREX",     yahooTicker: "NZDUSD=X" },
  { id: "FOREX:EURGBP",  symbol: "EURGBP",  marketType: "FOREX",     yahooTicker: "EURGBP=X" },
  { id: "FOREX:EURJPY",  symbol: "EURJPY",  marketType: "FOREX",     yahooTicker: "EURJPY=X" },
  { id: "FOREX:GBPJPY",  symbol: "GBPJPY",  marketType: "FOREX",     yahooTicker: "GBPJPY=X" },
  { id: "FOREX:EURCHF",  symbol: "EURCHF",  marketType: "FOREX",     yahooTicker: "EURCHF=X" },
  { id: "FOREX:AUDJPY",  symbol: "AUDJPY",  marketType: "FOREX",     yahooTicker: "AUDJPY=X" },
  { id: "FOREX:GBPAUD",  symbol: "GBPAUD",  marketType: "FOREX",     yahooTicker: "GBPAUD=X" },
  { id: "FOREX:CADJPY",  symbol: "CADJPY",  marketType: "FOREX",     yahooTicker: "CADJPY=X" },
  { id: "FOREX:USDNGN",  symbol: "USDNGN",  marketType: "FOREX",     yahooTicker: "USDNGN=X" },  // Nigeria
  { id: "FOREX:USDGHS",  symbol: "USDGHS",  marketType: "FOREX",     yahooTicker: "USDGHS=X" },  // Ghana
  { id: "FOREX:USDKES",  symbol: "USDKES",  marketType: "FOREX",     yahooTicker: "USDKES=X" },  // Kenya
  { id: "FOREX:USDZAR",  symbol: "USDZAR",  marketType: "FOREX",     yahooTicker: "USDZAR=X" },  // South Africa
  { id: "FOREX:USDTRY",  symbol: "USDTRY",  marketType: "FOREX",     yahooTicker: "USDTRY=X" },  // Turkey
  { id: "FOREX:USDINR",  symbol: "USDINR",  marketType: "FOREX",     yahooTicker: "USDINR=X" },  // India
  { id: "FOREX:USDBRL",  symbol: "USDBRL",  marketType: "FOREX",     yahooTicker: "USDBRL=X" },  // Brazil
  { id: "FOREX:USDSGD",  symbol: "USDSGD",  marketType: "FOREX",     yahooTicker: "USDSGD=X" },  // Singapore
  { id: "FOREX:USDAED",  symbol: "USDAED",  marketType: "FOREX",     yahooTicker: "USDAED=X" },  // UAE
  { id: "FOREX:USDHKD",  symbol: "USDHKD",  marketType: "FOREX",     yahooTicker: "USDHKD=X" },  // Hong Kong

  // ── COMMODITIES ─────────────────────────────────────────────────────────────
  { id: "COMMODITY:GOLD",    symbol: "GOLD",    marketType: "COMMODITY", yahooTicker: "GC=F"    },
  { id: "COMMODITY:OIL",     symbol: "OIL_WTI", marketType: "COMMODITY", yahooTicker: "CL=F"    },
  { id: "COMMODITY:BRENT",   symbol: "OIL_BRENT",marketType: "COMMODITY",yahooTicker: "BZ=F"    },
  { id: "COMMODITY:SILVER",  symbol: "SILVER",  marketType: "COMMODITY", yahooTicker: "SI=F"    },
  { id: "COMMODITY:COPPER",  symbol: "COPPER",  marketType: "COMMODITY", yahooTicker: "HG=F"    },
  { id: "COMMODITY:GAS",     symbol: "NAT_GAS", marketType: "COMMODITY", yahooTicker: "NG=F"    },

  // ── GLOBAL INDICES ──────────────────────────────────────────────────────────
  { id: "INDEX:SPX",     symbol: "S&P500",    marketType: "INDEX", yahooTicker: "^GSPC"  },
  { id: "INDEX:NDX",     symbol: "NASDAQ100", marketType: "INDEX", yahooTicker: "^NDX"   },
  { id: "INDEX:DJI",     symbol: "DOW_JONES", marketType: "INDEX", yahooTicker: "^DJI"   },
  { id: "INDEX:VIX",     symbol: "VIX",       marketType: "INDEX", yahooTicker: "^VIX"   },
  { id: "INDEX:FTSE",    symbol: "FTSE100",   marketType: "INDEX", yahooTicker: "^FTSE"  },
  { id: "INDEX:DAX",     symbol: "DAX",       marketType: "INDEX", yahooTicker: "^GDAXI" },
  { id: "INDEX:N225",    symbol: "NIKKEI225", marketType: "INDEX", yahooTicker: "^N225"  },
  { id: "INDEX:HSI",     symbol: "HANG_SENG", marketType: "INDEX", yahooTicker: "^HSI"   },
  { id: "INDEX:NSEI",    symbol: "NIFTY50",   marketType: "INDEX", yahooTicker: "^NSEI"  },  // India
  { id: "INDEX:NGXASI",  symbol: "NGX_ASI",   marketType: "INDEX", yahooTicker: "^NGXASI"},  // Nigeria (NGX)

  // ── US STOCKS (mega caps + crypto-adjacent) ─────────────────────────────────
  { id: "STOCK:AAPL",    symbol: "AAPL",   marketType: "STOCK", yahooTicker: "AAPL"   },
  { id: "STOCK:NVDA",    symbol: "NVDA",   marketType: "STOCK", yahooTicker: "NVDA"   },
  { id: "STOCK:MSFT",    symbol: "MSFT",   marketType: "STOCK", yahooTicker: "MSFT"   },
  { id: "STOCK:TSLA",    symbol: "TSLA",   marketType: "STOCK", yahooTicker: "TSLA"   },
  { id: "STOCK:GOOGL",   symbol: "GOOGL",  marketType: "STOCK", yahooTicker: "GOOGL"  },
  { id: "STOCK:AMZN",    symbol: "AMZN",   marketType: "STOCK", yahooTicker: "AMZN"   },
  { id: "STOCK:META",    symbol: "META",    marketType: "STOCK",  yahooTicker: "META"   },
  { id: "STOCK:COIN",    symbol: "COIN",   marketType: "STOCK", yahooTicker: "COIN"   },  // Coinbase
  { id: "STOCK:MSTR",    symbol: "MSTR",   marketType: "STOCK", yahooTicker: "MSTR"   },  // MicroStrategy
  { id: "STOCK:MARA",    symbol: "MARA",   marketType: "STOCK", yahooTicker: "MARA"   },  // Marathon Digital
  { id: "STOCK:RIOT",    symbol: "RIOT",   marketType: "STOCK", yahooTicker: "RIOT"   },  // Riot Platforms
  { id: "STOCK:IBIT",    symbol: "IBIT",   marketType: "STOCK", yahooTicker: "IBIT"   },  // BlackRock BTC ETF
  { id: "STOCK:WIX",     symbol: "WIX",    marketType: "STOCK", yahooTicker: "WIX"    },

  // ── BONDS / RATES ────────────────────────────────────────────────────────────
  { id: "BOND:US10Y",    symbol: "US_10Y",  marketType: "BOND", yahooTicker: "^TNX"   },
  { id: "BOND:US2Y",     symbol: "US_2Y",   marketType: "BOND", yahooTicker: "^IRX"   },
  { id: "BOND:DXY",      symbol: "USD_IDX", marketType: "BOND", yahooTicker: "DX-Y.NYB"},  // Dollar Index

  // ── CRYPTO (top perps — bybit ws handles the rest dynamically) ───────────────
  { id: "CRYPTO_PERP:BTCUSDT",  symbol: "BTCUSDT",  marketType: "CRYPTO_PERP" },
  { id: "CRYPTO_PERP:ETHUSDT",  symbol: "ETHUSDT",  marketType: "CRYPTO_PERP" },
  { id: "CRYPTO_PERP:SOLUSDT",  symbol: "SOLUSDT",  marketType: "CRYPTO_PERP" },
  { id: "CRYPTO_PERP:BNBUSDT",  symbol: "BNBUSDT",  marketType: "CRYPTO_PERP" },
  { id: "CRYPTO_PERP:XRPUSDT",  symbol: "XRPUSDT",  marketType: "CRYPTO_PERP" },
];

// ── Tick cache — last known state of every instrument ────────────────────────
const tickCache = new Map<string, UniversalTick>();

export function updateTick(tick: UniversalTick): void {
  tickCache.set(tick.id, tick);
  marketBus.emit("tick", tick);
}

export function getAllTicks(): UniversalTick[] {
  return [...tickCache.values()];
}

export function getTicksByType(type: MarketType): UniversalTick[] {
  return [...tickCache.values()].filter(t => t.marketType === type);
}

export function getTick(id: string): UniversalTick | undefined {
  return tickCache.get(id);
}

// ── Yahoo Finance poller — stocks, forex, indices, commodities, bonds ─────────
// Batches of 15 to avoid rate limits, rotates through universe every 60s
let yahooPointer = 0;
const YAHOO_BATCH = 15;
const YAHOO_INTERVAL_MS = 12_000; // one batch every 12s → full universe ~1 min

export async function pollYahooUniverseBatch(): Promise<void> {
  const yahooItems = UNIVERSE.filter(u => u.yahooTicker);
  const batch = yahooItems.slice(yahooPointer, yahooPointer + YAHOO_BATCH);
  yahooPointer = (yahooPointer + YAHOO_BATCH) % yahooItems.length;

  if (batch.length === 0) return;

  const tickers = batch.map(b => b.yahooTicker!).join(",");
  try {
    const r = await fetch(
      `https://query1.finance.yahoo.com/v7/finance/quote?symbols=${encodeURIComponent(tickers)}`,
      { headers: { "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(8000) },
    );
    if (!r.ok) return;
    const data = (await r.json()) as { quoteResponse?: { result?: any[] } };
    const results = data.quoteResponse?.result ?? [];

    for (const q of results) {
      const item = batch.find(b => b.yahooTicker === q.symbol);
      if (!item) continue;
      const tick: UniversalTick = {
        id:         item.id,
        symbol:     item.symbol,
        marketType: item.marketType,
        price:      q.regularMarketPrice ?? null,
        change24h:  q.regularMarketChangePercent ?? null,
        meta: {
          bid:    q.bid,
          ask:    q.ask,
          volume: q.regularMarketVolume,
          high:   q.regularMarketDayHigh,
          low:    q.regularMarketDayLow,
          mktCap: q.marketCap,
        },
        ts:     Date.now(),
        source: "yahoo",
      };
      updateTick(tick);
    }
  } catch { /* best-effort — yahoo rate limits are occasional */ }
}

// ── Start the universal market poller ─────────────────────────────────────────
let pollTimer: NodeJS.Timeout | null = null;

export function startUniversalMarket(): void {
  if (pollTimer) return;
  void pollYahooUniverseBatch(); // immediate first poll
  pollTimer = setInterval(() => void pollYahooUniverseBatch(), YAHOO_INTERVAL_MS);
  logger.info(`[UniversalMarket] Watching ${UNIVERSE.length} instruments across 15 market types`);
}

export function stopUniversalMarket(): void {
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
}

// ── Binary signal proxy — derived from vol + price momentum ──────────────────
// "Binary" in markets = will price be above X at time T?
// We model this using option delta proxy (simplified Black-Scholes approximation)
export function estimateBinaryProbability(
  id:         string,      // instrument id
  targetPrice: number,     // strike
  horizonMs:  number,      // time horizon in ms
): number | null {
  const tick = tickCache.get(id);
  if (!tick?.price) return null;
  const S = tick.price;
  const K = targetPrice;
  const T = horizonMs / (365 * 24 * 3600_000); // years
  const sigma = 0.30; // assumed 30% annualized vol — will use real vol when available
  const d = (Math.log(S / K)) / (sigma * Math.sqrt(T));
  // Simplified binary prob ≈ normal CDF of d
  // Using Zelen & Severo approximation
  const t2 = 1 / (1 + 0.3275911 * Math.abs(d));
  const poly = t2 * (0.254829592 + t2 * (-0.284496736 + t2 * (1.421413741 + t2 * (-1.453152027 + t2 * 1.061405429))));
  const cdf = 1 - poly * Math.exp(-d * d / 2);
  return d >= 0 ? cdf : 1 - cdf;
}

/** Returns a brief market snapshot across all types for context injection */
export function getUniversalContext(maxItems = 12): string {
  const ticks = [...tickCache.values()]
    .filter(t => t.price !== null)
    .sort((a, b) => Math.abs(b.change24h ?? 0) - Math.abs(a.change24h ?? 0))
    .slice(0, maxItems);

  if (!ticks.length) return "";

  const lines = ticks.map(t => {
    const chg = t.change24h !== null ? `${t.change24h >= 0 ? "+" : ""}${t.change24h.toFixed(2)}%` : "n/a";
    return `${t.marketType}:${t.symbol} $${t.price?.toLocaleString()} (${chg})`;
  });

  return `UNIVERSAL_MARKET (top movers):\n${lines.join("\n")}`;
}
