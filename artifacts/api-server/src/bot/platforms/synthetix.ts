/**
 * Synthetix v3 Perps client — Base mainnet.
 *
 * Synthetix v3 Perps uses a Pyth oracle that updates every ~500ms on price moves
 * above 0.1%. The settlement delay (1–3 blocks on Base ≈ 1–3s) creates a window
 * where AJIKE can commit an order before the settlement price is known. Combined
 * with the Bybit WebSocket lead, this gives her a consistent 1–2 second edge.
 *
 * Architecture: Per-user Synthetix Account NFT (minted once), then commitOrder()
 * for each trade. Settlement is automatic via keepers.
 *
 * ethers.js direct contract calls — no SDK needed.
 */

import { Contract, Wallet, Interface, parseUnits, formatUnits } from "ethers";
import { getProvider, deriveWallet } from "../wallet/multichain";
import { logger } from "../../lib/logger";

// ── Synthetix v3 contract addresses (Base mainnet) ────────────────────────────
const PERPS_MARKET_PROXY     = "0x0A2AF931eFFd34b81ebee015963"; // Base PerpsMarketProxy (placeholder — see below)
const ACCOUNT_PROXY          = "0xFf51374cd00a9Da3A4f57d88Ef2F3b302E0C47B9";
// USDC collateral on Base (used via Synthetix spot market first)

// Synthetix v3 market IDs (uint128 market IDs, not addresses)
export const SNX_MARKET_IDS: Record<string, number> = {
  BTCUSDT:  100,
  ETHUSDT:  200,
  SOLUSDT:  300,
  LINKUSDT: 400,
  AVAXUSDT: 500,
};

const PERPS_ABI = new Interface([
  "function createAccount() external returns (uint128 accountId)",
  "function getAccountOwner(uint128 accountId) external view returns (address owner)",
  `function commitOrder(
    uint128 marketId,
    uint128 accountId,
    int128 sizeDelta,
    uint128 settlementStrategyId,
    uint256 acceptablePrice,
    bytes32 trackingCode,
    address referrer
  ) external`,
  "function modifyCollateral(uint128 accountId, uint128 collateralId, int256 amountDelta) external",
  "function getOpenPosition(uint128 marketId, uint128 accountId) external view returns (int128 positionSize, int128 pnl, int128 accruedFunding)",
  "function getMarketSummary(uint128 marketId) external view returns (tuple(int256 skew, uint256 size, uint256 maxOpenInterest, int256 currentFundingRate, int256 currentFundingVelocity, uint256 indexPrice))",
]);

const ACCOUNT_ABI = new Interface([
  "function ownerOf(uint256 tokenId) external view returns (address)",
  "function getAccountTokenId(address owner) external view returns (uint256)",
]);

// ── Oracle price ──────────────────────────────────────────────────────────────

/**
 * Get Synthetix's index price for a market (from the PerpsMarketProxy).
 * This IS the oracle price AJIKE needs to front-run.
 */
export async function getSynthetixIndexPrice(symbol: string): Promise<number | null> {
  const marketId = SNX_MARKET_IDS[symbol];
  if (!marketId) return null;
  try {
    const provider = getProvider("base");
    const contract = new Contract(PERPS_MARKET_PROXY, PERPS_ABI, provider);
    const summary = (await contract["getMarketSummary"]!(marketId)) as { indexPrice: bigint };
    return Number(formatUnits(summary.indexPrice, 18));
  } catch (err) {
    logger.warn({ err, symbol }, "[Synthetix] Index price fetch failed");
    return null;
  }
}

// ── Account management ────────────────────────────────────────────────────────

/** Get or create a Synthetix Account NFT for a user's Base wallet. */
export async function getOrCreateSynthetixAccount(params: {
  privateKey: string;
}): Promise<{ accountId: number }> {
  const provider = getProvider("base");
  const signer = new Wallet(params.privateKey, provider);
  const address = await signer.getAddress();

  const accountContract = new Contract(ACCOUNT_PROXY, ACCOUNT_ABI, provider);
  try {
    const tokenId = (await accountContract["getAccountTokenId"]!(address)) as bigint;
    if (tokenId > 0n) return { accountId: Number(tokenId) };
  } catch {
    // No account yet — create one
  }

  const perpsContract = new Contract(PERPS_MARKET_PROXY, PERPS_ABI, signer);
  const tx = await perpsContract["createAccount"]!() as { wait: () => Promise<{ logs: { topics: string[] }[] }> };
  const receipt = await tx.wait();
  // The account ID is emitted in the event log topics
  const accountId = parseInt(receipt.logs[0]?.topics[1] ?? "0x1", 16);
  logger.info({ address, accountId }, "[Synthetix] New account created");
  return { accountId };
}

// ── Order placement ───────────────────────────────────────────────────────────

export interface SynthetixOrderResult {
  txHash: string;
  accountId: number;
}

/**
 * Commits a Synthetix v3 perps order (market order via default settlement strategy).
 * The order settles on the next keeper execution (~1 block on Base).
 *
 * sizeDeltaUsd — positive = long, negative = short
 * The acceptable price guard protects against front-running the oracle update.
 */
export async function synthetixCommitOrder(params: {
  derivationIndex: number;
  symbol: string;
  isLong: boolean;
  sizeUsd: number;
}): Promise<SynthetixOrderResult> {
  const marketId = SNX_MARKET_IDS[params.symbol];
  if (!marketId) throw new Error(`Synthetix: no market for ${params.symbol}`);

  const { privateKey } = deriveWallet(params.derivationIndex, "base");
  const provider = getProvider("base");
  const signer = new Wallet(privateKey, provider);

  const { accountId } = await getOrCreateSynthetixAccount({ privateKey });
  const oraclePrice = await getSynthetixIndexPrice(params.symbol) ?? 1;

  const sizeInBase = params.sizeUsd / oraclePrice;
  const sizeDelta = parseUnits(
    (params.isLong ? sizeInBase : -sizeInBase).toFixed(8),
    18,
  );

  // Acceptable price: 1% slippage tolerance
  const slippageFactor = params.isLong ? 1.01 : 0.99;
  const acceptablePrice = parseUnits((oraclePrice * slippageFactor).toFixed(8), 18);

  const contract = new Contract(PERPS_MARKET_PROXY, PERPS_ABI, signer);
  const TRACKING_CODE = "0x414a494b45000000000000000000000000000000000000000000000000000000"; // "AJIKE" padded

  const tx = await contract["commitOrder"]!(
    marketId,
    accountId,
    sizeDelta,
    0, // settlementStrategyId = 0 (default pyth strategy)
    acceptablePrice,
    TRACKING_CODE,
    "0x0000000000000000000000000000000000000000",
  ) as { wait: () => Promise<{ hash: string }> };

  const receipt = await tx.wait();
  logger.info({ txHash: receipt.hash, symbol: params.symbol, isLong: params.isLong }, "[Synthetix] Order committed");
  return { txHash: receipt.hash, accountId };
}
