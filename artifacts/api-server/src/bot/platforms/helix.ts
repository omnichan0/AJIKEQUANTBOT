/**
 * Helix (Injective Network) client — on-chain order-book perps on Injective L1.
 *
 * Helix is the premier DEX on the Injective blockchain. It uses a fully on-chain
 * order book (not AMM) with Cosmos-based accounts and INJ for gas.
 *
 * AJIKE uses @injectivelabs/sdk-ts for all on-chain interaction. The private key
 * is derived from the master mnemonic using Injective's coin type (60' — same as
 * Ethereum, since Injective is EVM-compatible at the signing layer but Cosmos at
 * the chain layer). This means the same derived key works on Injective as on ETH.
 *
 * Lag edge: Helix's oracle updates every ~2 seconds via Band Protocol / Pyth.
 * On fast moves, there is a 1–3 second window where the oracle price hasn't updated.
 */

import { logger } from "../../lib/logger";

// Lazy-load the Injective SDK (large package, avoid loading at startup if unused)
let sdkLoaded = false;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let _sdk: Record<string, any> | null = null;

async function loadSdk(): Promise<boolean> {
  if (sdkLoaded) return _sdk !== null;
  sdkLoaded = true;
  try {
    // eslint-disable-next-line @typescript-eslint/ban-ts-comment
    // @ts-ignore — optional peer dep; gracefully disabled if absent
    _sdk = await import("@injectivelabs/sdk-ts") as Record<string, unknown>;
    return true;
  } catch (err) {
    logger.warn({ err }, "[Helix] Injective SDK not available — Helix trading disabled");
    return false;
  }
}

function getMnemonic(): string {
  const m = process.env["MASTER_MNEMONIC"] ?? process.env["TRON_MASTER_MNEMONIC"];
  if (!m) throw new Error("MASTER_MNEMONIC required for Injective wallet derivation");
  return m;
}

// Injective mainnet endpoints
const INJECTIVE_LCD = "https://lcd.injective.network";
const INJECTIVE_EXCHANGE_API = "https://exchange.injective.network/api/exchange/v1beta1";

// Helix derivative market IDs (Injective chain addresses for perp markets)
export const HELIX_MARKETS: Record<string, string> = {
  BTCUSDT:  "0x4ca0f92fc28be0c9761326016b5a1a2177dd6375558365116b5bdda9abc229ce",
  ETHUSDT:  "0xd5e4b12b19ecf176e4e14b42944731c27677819d2ed93be4104ad7025529c7ff",
  SOLUSDT:  "0x9b9980167ecc3645ff1a5517886652d94a0825e54a77d2057cbbe3ebee015963",
  INJUSDT:  "0x1f73e21972972c69c03fb105a5864592ac2b47996ffea3c500d1ea2d20138717",
};

// ── Price fetch ───────────────────────────────────────────────────────────────────────


let priceCache: { prices: Map<string, number>; at: number } | null = null;
// Circuit breaker — if DNS/network fails, back off for 10 min before retrying
let _helixFailedAt = 0;
const HELIX_BACKOFF_MS = 10 * 60 * 1_000; // 10 minutes

/** Fetch current Helix oracle prices via the Injective Exchange API. */
export async function getHelixPrices(): Promise<Map<string, number>> {
  const now = Date.now();
  if (priceCache && now - priceCache.at < 5_000) return priceCache.prices;
  // Circuit breaker: if last attempt failed recently, return stale/empty without spamming logs
  if (_helixFailedAt && now - _helixFailedAt < HELIX_BACKOFF_MS) {
    return priceCache?.prices ?? new Map();
  }
  try {
    const res = await fetch(`${INJECTIVE_EXCHANGE_API}/derivative/markets?market_status=active`, {
      signal: AbortSignal.timeout(7_000),
    });
    if (!res.ok) throw new Error(`Helix market API ${res.status}`);
    const data = (await res.json()) as {
      markets?: { marketId?: string; perpetualMarketFunding?: { cumulativeFunding?: string }; markPrice?: string }[];
    };
    const prices = new Map<string, number>();
    for (const market of data.markets ?? []) {
      if (!market.marketId || !market.markPrice) continue;
      const price = Number(market.markPrice) / 1e18; // Injective uses 1e18 precision
      if (price > 0) prices.set(market.marketId, price);
    }
    priceCache = { prices, at: now };
    return prices;
  } catch (err) {
    _helixFailedAt = Date.now();
    // Only log once per backoff window — not every 500 ms
    logger.warn({ err, backoffMinutes: HELIX_BACKOFF_MS / 60_000 }, "[Helix] Price fetch failed — circuit open, retrying in 10 min");
    return priceCache?.prices ?? new Map();
  }
}

/** Get current Helix oracle price for a Bybit-style symbol. */
export async function getHelixOraclePrice(symbol: string): Promise<number | null> {
  const marketId = HELIX_MARKETS[symbol];
  if (!marketId) return null;
  const prices = await getHelixPrices();
  return prices.get(marketId) ?? null;
}

// ── Wallet derivation ─────────────────────────────────────────────────────────

export interface InjWallet {
  address: string;       // inj1... bech32 address
  privateKey: string;    // hex private key
  ethereumAddress: string; // 0x... EVM address (same key)
}

export async function deriveHelixWallet(derivationIndex: number): Promise<InjWallet> {
  const available = await loadSdk();
  if (!available || !_sdk) throw new Error("Injective SDK unavailable");

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const PrivateKey: any = _sdk["PrivateKey"];
  const mnemonic = getMnemonic();

  // Injective uses the same derivation as Ethereum (coin type 60)
  const path = `m/44'/60'/0'/0/${derivationIndex}`;
  // PrivateKey.fromMnemonic does BIP44 derivation
  const pk = PrivateKey.fromMnemonic(mnemonic, path);
  return {
    address: pk.toBech32(), // inj1...
    privateKey: Buffer.from(pk.toPrivateKeyHex().replace("0x", ""), "hex").toString("hex"),
    ethereumAddress: pk.toAddress().toHex(),
  };
}

// ── Order placement ───────────────────────────────────────────────────────────

export interface HelixOrderResult {
  txHash: string;
}

/**
 * Places a market derivative order on Helix/Injective.
 * marginUsd — amount of USDT to use as margin (leverage is fixed in the market params).
 */
export async function helixPlaceOrder(params: {
  derivationIndex: number;
  symbol: string;
  isLong: boolean;
  sizeUsd: number;
  marginUsd: number;
}): Promise<HelixOrderResult> {
  const available = await loadSdk();
  if (!available || !_sdk) throw new Error("Injective SDK unavailable");

  const marketId = HELIX_MARKETS[params.symbol];
  if (!marketId) throw new Error(`Helix: no market for ${params.symbol}`);

  const wallet = await deriveHelixWallet(params.derivationIndex);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const MsgBroadcasterWithPk: any = _sdk["MsgBroadcasterWithPk"];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const MsgCreateDerivativeMarketOrder: any = _sdk["MsgCreateDerivativeMarketOrder"];

  const oraclePrice = await getHelixOraclePrice(params.symbol) ?? 1;

  // Injective quantities in 1e18 precision
  const quantity = String(Math.round((params.sizeUsd / oraclePrice) * 1e18));
  const margin = String(Math.round(params.marginUsd * 1e6)); // USDT has 6 decimals
  const price = String(Math.round(oraclePrice * (params.isLong ? 1.005 : 0.995) * 1e18)); // 0.5% slippage

  const msg = MsgCreateDerivativeMarketOrder.fromJSON({
    subaccountId: `${wallet.ethereumAddress}000000000000000000000000`,
    injectiveAddress: wallet.address,
    orderInfo: {
      subaccountId: `${wallet.ethereumAddress}000000000000000000000000`,
      feeRecipient: wallet.address,
      price,
      quantity,
    },
    margin,
    orderType: params.isLong ? 1 : 2, // 1 = BUY, 2 = SELL
    triggerPrice: "0",
    marketId,
  });

  const broadcaster = new MsgBroadcasterWithPk({
    privateKey: wallet.privateKey,
    network: "MainnetK8s",
    endpoints: { lcdEndpoint: INJECTIVE_LCD },
  });

  const result = (await broadcaster.broadcast({ msgs: [msg] })) as { txHash?: string };
  const txHash = result.txHash ?? "unknown";
  logger.info({ txHash, symbol: params.symbol, isLong: params.isLong }, "[Helix] Order placed");
  return { txHash };
}

// ── Portfolio query ───────────────────────────────────────────────────────────

export interface HelixPosition {
  marketId: string;
  direction: "long" | "short";
  quantity: number;
  entryPrice: number;
  unrealizedPnl: number;
}

export async function getHelixPositions(address: string): Promise<HelixPosition[]> {
  try {
    const res = await fetch(
      `${INJECTIVE_EXCHANGE_API}/derivative/positions?address=${address}&is_direction_long=true`,
      { signal: AbortSignal.timeout(8_000) },
    );
    if (!res.ok) return [];
    const data = (await res.json()) as {
      positions?: {
        marketId: string; isLong: boolean;
        quantity: string; entryPrice: string; unrealizedPnl: string;
      }[];
    };
    return (data.positions ?? []).map((p) => ({
      marketId: p.marketId,
      direction: p.isLong ? "long" as const : "short" as const,
      quantity: Number(p.quantity) / 1e18,
      entryPrice: Number(p.entryPrice) / 1e18,
      unrealizedPnl: Number(p.unrealizedPnl) / 1e18,
    }));
  } catch (err) {
    logger.warn({ err, address }, "[Helix] Position fetch failed");
    return [];
  }
}
