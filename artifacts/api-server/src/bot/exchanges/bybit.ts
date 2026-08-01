import * as bybitClient from "../bybit/client";

import type { ExchangeClient, ExchangeCreds } from "./types";

/** Wraps the existing native Bybit client so it satisfies the generic ExchangeClient interface. */
export const bybitExchangeClient: ExchangeClient = {
  name: "bybit",

  async getUsdtBalance(creds: ExchangeCreds) {
    return bybitClient.getUsdtBalance({ apiKey: creds.apiKey, apiSecret: creds.apiSecret, testnet: creds.testnet });
  },

  async getPublicKlineSeries(symbol, interval, limit = 100) {
    return bybitClient.getPublicKlineSeries(symbol, interval, limit);
  },

  async getPublicKlineHistory(symbol, interval, count = 2000) {
    return bybitClient.getPublicKlineHistory(symbol, interval, count);
  },

  async getOpenPositions(creds, symbol) {
    const positions = await bybitClient.getOpenPositions(
      { apiKey: creds.apiKey, apiSecret: creds.apiSecret, testnet: creds.testnet },
      symbol,
    );
    return positions.map((p) => ({
      side: p.side as "Buy" | "Sell",
      size: p.size,
      avgPrice: p.avgPrice,
      unrealisedPnl: p.unrealisedPnl,
    }));
  },

  async setLeverage(creds, symbol, leverage) {
    await bybitClient.setLeverage({ apiKey: creds.apiKey, apiSecret: creds.apiSecret, testnet: creds.testnet }, symbol, leverage);
  },

  async placeMarketOrder(creds, symbol, side, qty) {
    return bybitClient.placeMarketOrder({ apiKey: creds.apiKey, apiSecret: creds.apiSecret, testnet: creds.testnet }, symbol, side, qty);
  },

  async closeAllPositions(creds, symbol) {
    return bybitClient.closeAllPositions({ apiKey: creds.apiKey, apiSecret: creds.apiSecret, testnet: creds.testnet }, symbol);
  },

  async validateSymbol(symbol) {
    return bybitClient.validateSymbol(symbol);
  },
};
