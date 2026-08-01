/**
 * Hyperliquid client — DeFi perpetuals via ccxt (already installed).
 *
 * Hyperliquid is a fully on-chain perps DEX built on its own L1. It uses EVM keys
 * (same derivation path as Arbitrum/Base) and settles in USDC. ccxt's hyperliquid
 * support is production-grade and handles all signing and API communication.
 *
 * Hyperliquid's own oracle updates faster than GMX's Chainlink feed, so the lag
 * edge is smaller — but the platform is extremely liquid and fills quickly, making
 * it AJIKE's default fallback for fast directional execution when GMX lag is absent.
 */

import ccxt from "ccxt";
import { logger } from "../../lib/logger";
import type { PlatformBalance } from "./types";

// Map Bybit-style symbols to Hyperliquid's naming convention
function toHlSymbol(symbol: string): string {
  // "BTCUSDT" → "BTC/USDC:USDC", "ETHUSDT" → "ETH/USDC:USDC"
  const s = symbol.toUpperCase();
  if (s.endsWith("USDT")) return `${s.slice(0, -4)}/USDC:USDC`;
  return s;
}

// Minimal exchange interface — avoids relying on ccxt namespace types
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type CcxtExchange = any;

function makeClient(address: string, privateKey: string): CcxtExchange {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const Ctor = (ccxt as any)["hyperliquid"] as new (c: Record<string, unknown>) => CcxtExchange;
  if (!Ctor) throw new Error("hyperliquid not found in ccxt — is ccxt up to date?");
  return new Ctor({ walletAddress: address, privateKey, enableRateLimit: true });
}

export interface HlPosition {
  symbol: string;
  side: "long" | "short";
  sizeUsd: number;
  entryPrice: number;
  unrealizedPnl: number;
}

/** Current mid-price on Hyperliquid's own oracle. */
export async function getHlPrice(symbol: string): Promise<number | null> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const Ctor = (ccxt as any)["hyperliquid"] as new (c: Record<string, unknown>) => CcxtExchange;
    if (!Ctor) return null;
    const pub = new Ctor({ enableRateLimit: true });
    const ticker = await pub.fetchTicker(toHlSymbol(symbol));
    return typeof ticker.last === "number" ? ticker.last : null;
  } catch (err) {
    logger.warn({ err, symbol }, "Hyperliquid price fetch failed");
    return null;
  }
}

/** USDC balance in the user's Hyperliquid account. */
export async function getHlBalance(address: string, privateKey: string): Promise<PlatformBalance> {
  try {
    const ex = makeClient(address, privateKey);
    const bal = await ex.fetchBalance({ type: "swap" });
    const usdc = bal["USDC"] ?? bal["USD"];
    return {
      platform: "hyperliquid",
      usdcBalance: typeof usdc?.total === "number" ? usdc.total : 0,
    };
  } catch (err) {
    logger.warn({ err, address }, "Hyperliquid balance fetch failed");
    return { platform: "hyperliquid", usdcBalance: 0 };
  }
}

/**
 * Opens a leveraged perp position on Hyperliquid.
 * leverage — multiplier (e.g. 5). Hyperliquid applies it to the notional size.
 * sizeUsd  — notional value in USD (not margin; margin = sizeUsd / leverage).
 */
export async function hlOpenPosition(params: {
  address: string;
  privateKey: string;
  symbol: string;
  side: "buy" | "sell";
  sizeUsd: number;
  leverage?: number;
}): Promise<{ orderId: string }> {
  const { address, privateKey, symbol, side, sizeUsd, leverage = 5 } = params;
  const ex = makeClient(address, privateKey);
  const hlSym = toHlSymbol(symbol);

  // Set leverage first
  try {
    await ex.setLeverage(leverage, hlSym);
  } catch {
    // may already be set — non-fatal
  }

  // Fetch price to compute quantity in base units
  const ticker = await ex.fetchTicker(hlSym);
  const price = typeof ticker.last === "number" ? ticker.last : 0;
  if (!price) throw new Error(`Hyperliquid: could not get price for ${symbol}`);

  const qty = sizeUsd / price;

  const order = await ex.createOrder(hlSym, "market", side, qty, undefined, {
    reduceOnly: false,
  });

  const orderId = String(order.id ?? order.clientOrderId ?? "unknown");
  logger.info({ orderId, symbol, side, sizeUsd, leverage }, "Hyperliquid position opened");
  return { orderId };
}

/**
 * Closes an open position on Hyperliquid by placing a reduce-only market order
 * on the opposite side for the full current size.
 */
export async function hlClosePosition(params: {
  address: string;
  privateKey: string;
  symbol: string;
}): Promise<{ orderId: string }> {
  const { address, privateKey, symbol } = params;
  const ex = makeClient(address, privateKey);
  const hlSym = toHlSymbol(symbol);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const positions: any[] = await ex.fetchPositions([hlSym]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const pos = positions.find((p: any) => Number(p.contracts ?? 0) > 0);
  if (!pos) throw new Error(`Hyperliquid: no open position found for ${symbol}`);

  const closeSide = pos.side === "short" ? "buy" : "sell";
  const closeQty = Number(pos.contracts ?? 0);

  const order = await ex.createOrder(hlSym, "market", closeSide, closeQty, undefined, {
    reduceOnly: true,
  });

  const orderId = String(order.id ?? "unknown");
  logger.info({ orderId, symbol }, "Hyperliquid position closed");
  return { orderId };
}

/** Fetch all open positions on Hyperliquid for a wallet. */
export async function getHlPositions(address: string, privateKey: string): Promise<HlPosition[]> {
  try {
    const ex = makeClient(address, privateKey);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const positions: any[] = await ex.fetchPositions();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return positions
      .filter((p: any) => Number(p.contracts ?? 0) > 0)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .map((p: any) => ({
        symbol: String(p.symbol ?? "?"),
        side: p.side === "short" ? "short" as const : "long" as const,
        sizeUsd: Number(p.notional ?? 0),
        entryPrice: Number(p.entryPrice ?? 0),
        unrealizedPnl: Number(p.unrealizedPnl ?? 0),
      }));
  } catch (err) {
    logger.warn({ err, address }, "Hyperliquid position fetch failed");
    return [];
  }
}
