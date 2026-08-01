/**
 * Shared types for AJIKE's multi-platform trading layer.
 */

export type PlatformId = "bybit" | "gmx" | "hyperliquid" | "kalshi" | "polymarket" | "dydx" | "helix" | "synthetix" | "vela";

export interface PlatformPosition {
  platform: PlatformId;
  symbol: string;
  side: "long" | "short";
  sizeUsd: number;
  entryPrice: number;
  unrealizedPnl: number;
  openedAt?: Date;
}

export interface PlatformBalance {
  platform: PlatformId;
  usdcBalance: number;
  nativeBalance?: number; // ETH/AVAX/MATIC for gas
  chain?: string;
}

export interface OracleLagSignal {
  platform: PlatformId;
  symbol: string;            // e.g. "BTCUSDT"
  bybitPrice: number;        // what Bybit WebSocket says right now
  platformOraclePrice: number; // what the target platform's oracle currently shows
  lagPct: number;            // (bybitPrice - platformOraclePrice) / platformOraclePrice
  direction: "bybit_ahead_up" | "bybit_ahead_down";
  lagMs: number;             // estimated age of the oracle in ms
  confidence: number;        // 0..1
}

export interface PlatformOrderResult {
  platform: PlatformId;
  orderId: string;
  status: "submitted" | "filled" | "failed";
  executedPrice?: number;
  fee?: number;
}
