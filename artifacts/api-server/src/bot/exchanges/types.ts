/**
 * Generic exchange abstraction so AJIKE can trade on more than just Bybit.
 * Every adapter (bybit.ts, ccxtAdapter.ts) implements this interface with the
 * exact same shape the autonomous engine and manual trade commands rely on.
 */

export interface ExchangeCreds {
  exchange: string;
  apiKey: string;
  apiSecret: string;
  testnet: boolean;
}

export interface PublicCandle {
  ts: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface OpenPosition {
  side: "Buy" | "Sell";
  size: string;
  avgPrice: string;
  unrealisedPnl: string;
}

export interface ExchangeClient {
  placeOrder?(orderOrSymbol: string | Record<string, unknown>, side?: 'Buy'|'Sell', qty?: number, price?: number): Promise<unknown>;
  readonly name: string;
  getUsdtBalance(creds: ExchangeCreds): Promise<number>;
  getPublicKlineSeries(symbol: string, interval: "15" | "60" | "240" | "D", limit?: number): Promise<PublicCandle[]>;
  /**
   * Paginated historical candles for backtesting — walks backward in time until
   * `count` candles are collected or the exchange runs out of history.
   * Unlike getPublicKlineSeries (capped at one exchange page, ~1000 candles),
   * this can return years of data by making multiple requests.
   * Use "D" (daily) for multi-year backtests — 5 years of 1h candles is
   * ~43,800 candles (44+ paginated requests per symbol); 5 years of daily
   * candles is ~1,825 candles (2 requests). Daily is the realistic choice
   * for "does this edge hold up over years" questions.
   */
  getPublicKlineHistory(symbol: string, interval: "15" | "60" | "240" | "D", count: number): Promise<PublicCandle[]>;
  getOpenPositions(creds: ExchangeCreds, symbol: string): Promise<OpenPosition[]>;
  setLeverage(creds: ExchangeCreds, symbol: string, leverage: number): Promise<void>;
  placeMarketOrder(creds: ExchangeCreds, symbol: string, side: "Buy" | "Sell", qty: string): Promise<unknown>;
  closeAllPositions(creds: ExchangeCreds, symbol: string): Promise<unknown[]>;
  validateSymbol(symbol: string): Promise<{ ok: boolean; symbol: string }>;
}

/** Exchanges AJIKE can trade on. "bybit" uses the native bybit-api SDK; the rest go through ccxt. */
export const SUPPORTED_EXCHANGES = [
  "bybit",
  "binance",
  "okx",
  "bitget",
  "kucoinfutures",
  "gateio",
  "mexc",
] as const;

export type SupportedExchange = (typeof SUPPORTED_EXCHANGES)[number];

export function isSupportedExchange(name: string): name is SupportedExchange {
  return (SUPPORTED_EXCHANGES as readonly string[]).includes(name.toLowerCase());
}
