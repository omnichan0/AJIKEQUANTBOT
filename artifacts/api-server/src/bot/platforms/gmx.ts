/**
 * GMX v2 direct smart-contract client (Arbitrum).
 *
 * AJIKE's primary oracle-lag exploit platform. GMX uses Chainlink oracles that update
 * roughly every 30 seconds or 0.5% move — slower than Bybit's live tick stream. When
 * AJIKE sees a sustained move on Bybit that GMX hasn't reflected yet, she enters here
 * at the stale oracle price before the keeper settles it at the new one.
 *
 * No API key or login needed — all execution goes directly to Arbitrum public RPC nodes
 * via raw contract calls signed by AJIKE's derived HD wallet.
 */

import { Contract, Wallet, Interface, parseUnits, formatUnits, parseEther, zeroPadValue, toBeHex } from "ethers";
import { getProvider, USDC_ADDRESS, ERC20_ABI } from "../wallet/multichain";
import { logger } from "../../lib/logger";

// ── Contract addresses (Arbitrum mainnet) ────────────────────────────────────
const GMX_EXCHANGE_ROUTER = "0x7C68C7866A64FA2160F78EEaE12217FFbf871fa8";
const GMX_ORDER_VAULT     = "0x31eF83a530Fde1B38EE9A18093A333D8Bbbc40D5";
const GMX_ROUTER          = "0xaBBc5F99639c9B6bCb58544ddf04165ad37eA226";
const UI_FEE_RECEIVER     = "0x0000000000000000000000000000000000000000";
const REFERRAL_CODE       = zeroPadValue("0x", 32); // no referral

// ── Markets: symbol → GMX market token address ────────────────────────────────
export const GMX_MARKETS: Record<string, string> = {
  BTCUSDT:  "0x47c031236e19d024b42f8AE6780E44A573170703",
  ETHUSDT:  "0x70d95587d40A2caf56bd97485aB3Eec10Bee6336",
  SOLUSDT:  "0x09400D9DB990D5ed3f35D7be61DfAEB900Af03C9",
  ARBUSDT:  "0xC25cEf6061Cf5dE5eb761b50E4743c1F5D7E5407",
  AVAXUSDT: "0x7BbBf946883a5701350007320F525c5379B8178A",
  LINKUSDT: "0x7f1fa204bb700853D36994DA19F830b6Ad18d233",
  WIFUSDT:  "0xD9535bB5f58A1a75032416F2dFe7880C30575a41",
};

// ── ABIs ──────────────────────────────────────────────────────────────────────
const EXCHANGE_ROUTER_ABI = [
  "function multicall(bytes[] calldata data) external payable returns (bytes[] memory results)",
];

const ROUTER_ABI = [
  "function pluginTransfer(address token, address account, address receiver, uint256 amount) external",
];

// ExchangeRouter functions encoded into multicall bytes
const EXCHANGE_IFACE = new Interface([
  "function sendTokens(address token, address receiver, uint256 amount)",
  `function createOrder(tuple(
    address receiver,
    address cancellationReceiver,
    address callbackContract,
    address uiFeeReceiver,
    address market,
    address initialCollateralToken,
    address[] swapPath,
    uint256 sizeDeltaUsd,
    uint256 initialCollateralDeltaAmount,
    uint256 triggerPrice,
    uint256 acceptablePrice,
    uint256 executionFee,
    uint256 callbackGasLimit,
    uint256 minOutputAmount,
    uint8 orderType,
    uint8 decreasePositionSwapType,
    bool isLong,
    bool shouldUnwrapNativeToken,
    bool autoCancel,
    bytes32 referralCode
  ) params) returns (bytes32 key)`,
]);

const ORDER_TYPE_MARKET_INCREASE = 2n;
const ORDER_TYPE_MARKET_DECREASE = 4n;
const DECREASE_POSITION_SWAP_NO_SWAP = 0n;

// Execution fee for Arbitrum (~0.001 ETH, covers keeper gas)
const EXECUTION_FEE = parseEther("0.0012");
// GMX uses 30-decimal USD precision
const USD_PRECISION = 10n ** 30n;
// Slippage tolerance: 0.5% for oracle-lag entries (we WANT to enter near the stale price)
const SLIPPAGE_BPS = 50n; // 0.5%

// ── Oracle price fetcher ───────────────────────────────────────────────────────
interface GmxTicker { minPrice: string; maxPrice: string; tokenAddress: string; }

let oraclePriceCache: { prices: Map<string, number>; fetchedAt: number } | null = null;
const ORACLE_CACHE_TTL_MS = 8_000; // 8 s — fast enough to detect lag, not hammering the endpoint

/**
 * Fetches GMX's current Chainlink oracle prices for all markets.
 * Returns a map of lowercase token address → mid price in USD.
 * Public endpoint — no auth required.
 */
export async function fetchGmxOraclePrices(): Promise<Map<string, number>> {
  const now = Date.now();
  if (oraclePriceCache && now - oraclePriceCache.fetchedAt < ORACLE_CACHE_TTL_MS) {
    return oraclePriceCache.prices;
  }
  try {
    const res = await fetch("https://arbitrum-api.gmxinfra.io/prices/tickers", { signal: AbortSignal.timeout(5000) });
    if (!res.ok) throw new Error(`GMX price API ${res.status}`);
    const tickers = (await res.json()) as GmxTicker[];
    const prices = new Map<string, number>();
    for (const t of tickers) {
      const min = Number(t.minPrice) / 1e30;
      const max = Number(t.maxPrice) / 1e30;
      prices.set(t.tokenAddress.toLowerCase(), (min + max) / 2);
    }
    oraclePriceCache = { prices, fetchedAt: now };
    return prices;
  } catch (err) {
    logger.warn({ err }, "GMX oracle price fetch failed");
    return oraclePriceCache?.prices ?? new Map();
  }
}

// Map our Bybit-style symbols to their index token addresses in GMX
export const SYMBOL_TO_INDEX_TOKEN: Record<string, string> = {
  BTCUSDT:  "0x47904963fc8b2340414262125af798b9ad573786", // BTC on Arbitrum (wrapped)
  ETHUSDT:  "0x82aF49447D8a07e3bd95BD0d56f35241523fBab1", // WETH on Arbitrum
  SOLUSDT:  "0x2bcC6D6CdBbDC0a4071e48bb3B969b06B3330c07", // SOL bridged
  ARBUSDT:  "0x912CE59144191C1204E64559FE8253a0e49E6548", // ARB
  AVAXUSDT: "0x565609fAF65B92F7be02468acF86952926703272", // AVAX bridged
  LINKUSDT: "0xf97f4df75117a78c1A5a0DBb814Af92458539FB4", // LINK
  WIFUSDT:  "0xA1b91fe9FD52141Ff8cac388Ce3F10BFDcE57b34", // WIF
};

/**
 * Get the GMX oracle mid-price for a Bybit-style symbol (e.g. "BTCUSDT").
 * Returns null if the symbol isn't traded on GMX or the price can't be fetched.
 */
export async function getGmxOraclePrice(symbol: string): Promise<number | null> {
  const indexToken = SYMBOL_TO_INDEX_TOKEN[symbol];
  if (!indexToken) return null;
  const prices = await fetchGmxOraclePrices();
  return prices.get(indexToken.toLowerCase()) ?? null;
}

// ── Position opening ──────────────────────────────────────────────────────────

export interface GmxOpenResult {
  txHash: string;
  orderKey: string;
}

/**
 * Opens a perpetual position on GMX v2 via direct ExchangeRouter multicall.
 * Requires the user to have USDC on Arbitrum (for collateral) and ETH (for execution fee).
 *
 * privateKey — derived fresh from master mnemonic, used only here, never persisted.
 * symbol     — Bybit-style, e.g. "BTCUSDT"
 * isLong     — true = long, false = short
 * sizeUsd    — notional position size in USD (e.g. 200 for $200 perp)
 * collateralUsdc — USDC deposited as collateral (e.g. 20 for $20 margin)
 */
export async function gmxOpenPosition(params: {
  privateKey: string;
  symbol: string;
  isLong: boolean;
  sizeUsd: number;
  collateralUsdc: number;
}): Promise<GmxOpenResult> {
  const { privateKey, symbol, isLong, sizeUsd, collateralUsdc } = params;
  const marketAddr = GMX_MARKETS[symbol];
  if (!marketAddr) throw new Error(`GMX: no market for ${symbol}`);

  const provider = getProvider("arbitrum");
  const signer = new Wallet(privateKey, provider);
  const address = await signer.getAddress();

  const usdc = USDC_ADDRESS["arbitrum"];
  const usdcDecimals = 6;
  const collateralRaw = parseUnits(collateralUsdc.toFixed(6), usdcDecimals);

  // Step 1: approve USDC to GMX Router (if needed)
  const usdcContract = new Contract(usdc, ERC20_ABI, signer);
  const allowance = (await usdcContract["allowance"]!(address, GMX_ROUTER)) as bigint;
  if (allowance < collateralRaw) {
    const approveTx = await usdcContract["approve"]!(GMX_ROUTER, collateralRaw * 10n);
    await approveTx.wait(1);
  }

  // Step 2: compute acceptable price with slippage
  const oraclePrice = await getGmxOraclePrice(symbol);
  const currentPrice = BigInt(Math.round((oraclePrice ?? sizeUsd / 1) * 1e10)) * 10n ** 20n; // 30-decimal
  const slippage = (currentPrice * SLIPPAGE_BPS) / 10000n;
  const acceptablePrice = isLong ? currentPrice + slippage : currentPrice - slippage;

  // Step 3: encode multicall — sendTokens + createOrder
  const sizeDeltaUsd = BigInt(Math.round(sizeUsd)) * USD_PRECISION;

  const sendTokensCall = EXCHANGE_IFACE.encodeFunctionData("sendTokens", [
    usdc, GMX_ORDER_VAULT, collateralRaw,
  ]);

  const createOrderCall = EXCHANGE_IFACE.encodeFunctionData("createOrder", [{
    receiver: address,
    cancellationReceiver: address,
    callbackContract: "0x0000000000000000000000000000000000000000",
    uiFeeReceiver: UI_FEE_RECEIVER,
    market: marketAddr,
    initialCollateralToken: usdc,
    swapPath: [],
    sizeDeltaUsd,
    initialCollateralDeltaAmount: collateralRaw,
    triggerPrice: 0n,
    acceptablePrice,
    executionFee: EXECUTION_FEE,
    callbackGasLimit: 0n,
    minOutputAmount: 0n,
    orderType: ORDER_TYPE_MARKET_INCREASE,
    decreasePositionSwapType: DECREASE_POSITION_SWAP_NO_SWAP,
    isLong,
    shouldUnwrapNativeToken: false,
    autoCancel: false,
    referralCode: REFERRAL_CODE,
  }]);

  const router = new Contract(GMX_EXCHANGE_ROUTER, EXCHANGE_ROUTER_ABI, signer);
  const tx = await (router["multicall"]!(
    [sendTokensCall, createOrderCall],
    { value: EXECUTION_FEE }
  ) as Promise<{ wait: (n: number) => Promise<{ hash: string }> }>);

  const receipt = await tx.wait(1);
  const txHash = receipt?.hash ?? (tx as unknown as { hash: string }).hash;

  logger.info({ txHash, symbol, isLong, sizeUsd, collateralUsdc }, "GMX v2 position opened");
  void (toBeHex); void (formatUnits); void (ROUTER_ABI); // silence unused imports
  return { txHash, orderKey: txHash }; // key comes back in event logs; txHash is stable enough
}

/**
 * Closes an existing GMX v2 position via a market decrease order.
 * sizeUsd — how much of the position to close (use the full position size to close entirely).
 */
export async function gmxClosePosition(params: {
  privateKey: string;
  symbol: string;
  isLong: boolean;
  sizeUsd: number;
}): Promise<GmxOpenResult> {
  const { privateKey, symbol, isLong, sizeUsd } = params;
  const marketAddr = GMX_MARKETS[symbol];
  if (!marketAddr) throw new Error(`GMX: no market for ${symbol}`);

  const provider = getProvider("arbitrum");
  const signer = new Wallet(privateKey, provider);
  const address = await signer.getAddress();

  const oraclePrice = await getGmxOraclePrice(symbol);
  const currentPrice = BigInt(Math.round((oraclePrice ?? 1) * 1e10)) * 10n ** 20n;
  const slippage = (currentPrice * SLIPPAGE_BPS) / 10000n;
  const acceptablePrice = isLong ? currentPrice - slippage : currentPrice + slippage;

  const sizeDeltaUsd = BigInt(Math.round(sizeUsd)) * USD_PRECISION;

  const createOrderCall = EXCHANGE_IFACE.encodeFunctionData("createOrder", [{
    receiver: address,
    cancellationReceiver: address,
    callbackContract: "0x0000000000000000000000000000000000000000",
    uiFeeReceiver: UI_FEE_RECEIVER,
    market: marketAddr,
    initialCollateralToken: USDC_ADDRESS["arbitrum"],
    swapPath: [],
    sizeDeltaUsd,
    initialCollateralDeltaAmount: 0n,
    triggerPrice: 0n,
    acceptablePrice,
    executionFee: EXECUTION_FEE,
    callbackGasLimit: 0n,
    minOutputAmount: 0n,
    orderType: ORDER_TYPE_MARKET_DECREASE,
    decreasePositionSwapType: DECREASE_POSITION_SWAP_NO_SWAP,
    isLong,
    shouldUnwrapNativeToken: false,
    autoCancel: false,
    referralCode: REFERRAL_CODE,
  }]);

  const router = new Contract(GMX_EXCHANGE_ROUTER, EXCHANGE_ROUTER_ABI, signer);
  const tx = await (router["multicall"]!(
    [createOrderCall],
    { value: EXECUTION_FEE }
  ) as Promise<{ wait: (n: number) => Promise<{ hash: string }> }>);

  const receipt = await tx.wait(1);
  const txHash = receipt?.hash ?? (tx as unknown as { hash: string }).hash;

  logger.info({ txHash, symbol, isLong, sizeUsd }, "GMX v2 position closed");
  return { txHash, orderKey: txHash };
}
