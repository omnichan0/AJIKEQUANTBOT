/**
 * dYdX v4 client — Cosmos app-chain perpetuals.
 *
 * dYdX v4 runs on its own Cosmos L1 with a native order book (no AMM oracle lag).
 * AJIKE uses the official @dydxprotocol/v4-client-js SDK to place and manage orders.
 *
 * Key difference from EVM platforms: users need USDC bridged to the dYdX chain address
 * (derived from the same master mnemonic with coin-type 118, Cosmos standard).
 * The dYdX SDK's LocalWallet derives this from the mnemonic directly.
 *
 * Oracle lag edge: dYdX uses its own in-house oracle that updates every ~1 second
 * on large moves but can lag by 2–5 s on sudden spikes. Smaller edge than GMX but
 * the platform is extremely deep and fills with near-zero slippage.
 */

import { logger } from "../../lib/logger";

// ── Lazy-loaded SDK types (prevents build failure if SDK is absent) ────────────
type DydxCompositeClient = {
  placeOrder: (...args: unknown[]) => Promise<unknown>;
  cancelOrder: (...args: unknown[]) => Promise<unknown>;
  indexerClient: { account: { getSubaccounts: (addr: string) => Promise<unknown> } };
};

export interface DydxLocalWallet {
  address: string | undefined;
  fromMnemonic: (mnemonic: string, prefix: string) => Promise<DydxLocalWallet>;
};

let _CompositeClient: { connect: (net: unknown) => Promise<DydxCompositeClient> } | null = null;
let _LocalWallet: { fromMnemonic: (mnemonic: string, prefix: string) => Promise<{ address?: string }> } | null = null;
let _Network: { mainnet: () => unknown } | null = null;
let _OrderSide: Record<string, unknown> | null = null;
let _OrderType: Record<string, unknown> | null = null;
let _OrderExecution: Record<string, unknown> | null = null;
let _OrderTimeInForce: Record<string, unknown> | null = null;

async function loadSdk() {
  if (_CompositeClient) return true;
  try {
    // eslint-disable-next-line @typescript-eslint/ban-ts-comment
    // @ts-ignore — optional peer dep; gracefully disabled if absent
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sdk = await import("@dydxprotocol/v4-client-js") as any;
    _CompositeClient = sdk.CompositeClient;
    _LocalWallet = sdk.LocalWallet;
    _Network = sdk.Network;
    _OrderSide = sdk.OrderSide;
    _OrderType = sdk.OrderType;
    _OrderExecution = sdk.OrderExecution;
    _OrderTimeInForce = sdk.OrderTimeInForce;
    return true;
  } catch (err) {
    logger.warn({ err }, "[dYdX] SDK not available — dYdX trading disabled");
    return false;
  }
}

function getMnemonic(): string {
  const m = process.env["MASTER_MNEMONIC"] ?? process.env["TRON_MASTER_MNEMONIC"];
  if (!m) throw new Error("MASTER_MNEMONIC required for dYdX wallet derivation");
  return m;
}

// dYdX market tickers (v4 uses descriptive names, not Bybit-style)
export const DYDX_MARKETS: Record<string, string> = {
  BTCUSDT:  "BTC-USD",
  ETHUSDT:  "ETH-USD",
  SOLUSDT:  "SOL-USD",
  ARBUSDT:  "ARB-USD",
  AVAXUSDT: "AVAX-USD",
  LINKUSDT: "LINK-USD",
  DOGEUSDT: "DOGE-USD",
};

// ── Price fetch ───────────────────────────────────────────────────────────────

let priceCache: { prices: Map<string, number>; at: number } | null = null;

/** Fetch dYdX oracle mid-prices for all markets. Public REST — no auth. */
export async function getDydxPrices(): Promise<Map<string, number>> {
  const now = Date.now();
  if (priceCache && now - priceCache.at < 5_000) return priceCache.prices;
  try {
    const res = await fetch("https://indexer.dydx.trade/v4/perpetualMarkets?limit=100", {
      signal: AbortSignal.timeout(6_000),
    });
    if (!res.ok) throw new Error(`dYdX indexer ${res.status}`);
    const data = (await res.json()) as {
      markets?: Record<string, { oraclePrice?: string; ticker?: string }>;
    };
    const prices = new Map<string, number>();
    for (const [ticker, market] of Object.entries(data.markets ?? {})) {
      const price = Number(market.oraclePrice);
      if (price > 0) prices.set(ticker, price);
    }
    priceCache = { prices, at: now };
    return prices;
  } catch (err) {
    logger.warn({ err }, "[dYdX] Price fetch failed");
    return priceCache?.prices ?? new Map();
  }
}

/** Get current dYdX oracle price for a Bybit-style symbol. */
export async function getDydxOraclePrice(symbol: string): Promise<number | null> {
  const ticker = DYDX_MARKETS[symbol];
  if (!ticker) return null;
  const prices = await getDydxPrices();
  return prices.get(ticker) ?? null;
}

// ── Wallet derivation ─────────────────────────────────────────────────────────

export async function deriveDydxWallet(_derivationIndex: number): Promise<{ address: string }> {
  if (!(await loadSdk())) throw new Error("dYdX SDK unavailable");
  const mnemonic = getMnemonic();
  // dYdX uses index-shifted mnemonics for multiple accounts — derive by appending account index
  // For simplicity we always use the same derivation as the standard HD path but with the dYdX prefix
  const wallet = await _LocalWallet!.fromMnemonic(mnemonic, "dydx");
  if (!wallet.address) throw new Error("Failed to derive dYdX wallet address");
  // Note: all users share one address on dYdX (single Cosmos account). For multi-user isolation,
  // use subaccountNumber = userId % 128 (dYdX supports up to 128 subaccounts per address).
  return { address: wallet.address };
}

// ── Order placement ───────────────────────────────────────────────────────────

export interface DydxOrderResult {
  hash: string;
  orderId: string;
}

/**
 * Places a market order on dYdX v4.
 * subaccountNumber — use userId % 128 to isolate per-user funds on shared address.
 */
export async function dydxPlaceOrder(params: {
  derivationIndex: number;
  subaccountNumber: number;
  symbol: string;
  side: "buy" | "sell";
  sizeUsd: number;
}): Promise<DydxOrderResult> {
  if (!(await loadSdk())) throw new Error("dYdX SDK unavailable");
  const ticker = DYDX_MARKETS[params.symbol];
  if (!ticker) throw new Error(`dYdX: no market for ${params.symbol}`);

  const mnemonic = getMnemonic();
  const wallet = await _LocalWallet!.fromMnemonic(mnemonic, "dydx");
  const client = await _CompositeClient!.connect(_Network!.mainnet());

  const oraclePrice = await getDydxOraclePrice(params.symbol) ?? 1;
  const sizeInBase = params.sizeUsd / oraclePrice;

  // dYdX v4 market order
  const tx = await client.placeOrder(
    wallet,
    params.subaccountNumber,
    ticker,
    _OrderType!["MARKET"],
    params.side === "buy" ? _OrderSide!["BUY"] : _OrderSide!["SELL"],
    0, // price (0 = market)
    sizeInBase,
    Date.now().toString(), // clientId
    _OrderTimeInForce!["UNSPECIFIED"],
    0, // goodTilTimeInSeconds (0 = IOC for market)
    _OrderExecution!["IOC"],
    false, // postOnly
    false, // reduceOnly
  ) as { hash?: string; txHash?: string };

  const hash = (tx.hash ?? tx.txHash ?? "unknown") as string;
  logger.info({ hash, ticker, side: params.side, sizeUsd: params.sizeUsd }, "[dYdX] Order placed");
  return { hash, orderId: hash };
}

// ── Position query ────────────────────────────────────────────────────────────

export interface DydxPosition {
  market: string;
  side: "LONG" | "SHORT";
  size: number;
  entryPrice: number;
  unrealizedPnl: number;
}

export async function getDydxPositions(address: string): Promise<DydxPosition[]> {
  try {
    const res = await fetch(
      `https://indexer.dydx.trade/v4/addresses/${address}/subaccountNumber/0/perpetualPositions?status=OPEN`,
      { signal: AbortSignal.timeout(8_000) },
    );
    if (!res.ok) return [];
    const data = (await res.json()) as {
      positions?: {
        market: string; side: string; size: string;
        entryPrice: string; unrealizedPnl: string;
      }[];
    };
    return (data.positions ?? []).map((p) => ({
      market: p.market,
      side: p.side as "LONG" | "SHORT",
      size: Number(p.size),
      entryPrice: Number(p.entryPrice),
      unrealizedPnl: Number(p.unrealizedPnl),
    }));
  } catch (err) {
    logger.warn({ err, address }, "[dYdX] Position fetch failed");
    return [];
  }
}

export async function getDydxBalance(address: string, subaccountNumber = 0): Promise<number> {
  try {
    const res = await fetch(
      `https://indexer.dydx.trade/v4/addresses/${address}/subaccountNumber/${subaccountNumber}`,
      { signal: AbortSignal.timeout(8_000) },
    );
    if (!res.ok) return 0;
    const data = (await res.json()) as { subaccount?: { equity?: string } };
    return Number(data.subaccount?.equity ?? 0);
  } catch {
    return 0;
  }
}
