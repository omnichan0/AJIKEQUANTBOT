/**
 * Vela Exchange client — on-chain perps on Arbitrum.
 *
 * Vela is a concentrated liquidity perp DEX on Arbitrum with VLP as the counterparty.
 * Price feeds come from Chainlink + Pyth. Update frequency: ~1–5 s depending on the asset.
 *
 * Lag edge: Vela's oracle update threshold is 0.3% per update, same cadence as GMX but
 * independent — when a fast move happens, both GMX and Vela lag simultaneously, giving
 * AJIKE TWO venues to enter concurrently before either oracle catches up.
 *
 * Execution: direct smart contract calls via ethers.js (same approach as GMX).
 */

import { Contract, Wallet, Interface, parseUnits, formatUnits } from "ethers";
import { getProvider, deriveWallet, USDC_ADDRESS, ERC20_ABI } from "../wallet/multichain";
import { logger } from "../../lib/logger";

// ── Vela Exchange contracts (Arbitrum mainnet) ────────────────────────────────
const VELA_VAULT          = "0xC4ABADE3a15064F9E3596943c699032748b13352"; // PositionVault
const VELA_ORDER_MANAGER  = "0xf6b6921FE5EC5Be35Fc32DFAE5A0e2610C8a5e12"; // OrderManager
const VELA_SETTINGS_MANAGER = "0x8E2A60e0098DE63ABB97a161d7cC7c3E4B0E1A25"; // SettingsManager (for fees)

export const VELA_TOKEN_IDS: Record<string, number> = {
  BTCUSDT:  0,
  ETHUSDT:  1,
  SOLUSDT:  4,
  ARBUSDT:  2,
  LINKUSDT: 3,
  AVAXUSDT: 5,
};

const ORDER_MANAGER_ABI = new Interface([
  `function createIncreasePositionOrder(
    uint256 tokenId,
    address indexToken,
    uint256 sizeDelta,
    uint256 collateralDelta,
    uint256 acceptablePrice,
    bool isLong,
    address account,
    uint256 executionFee,
    bytes32 referralCode
  ) external payable`,
  `function createDecreasePositionOrder(
    uint256 tokenId,
    uint256 sizeDelta,
    uint256 collateralDelta,
    uint256 acceptablePrice,
    bool isLong,
    address account,
    uint256 executionFee
  ) external payable`,
  "function getVaultTokenBalance(address token) external view returns (uint256)",
]);

const SETTINGS_ABI = new Interface([
  "function getLatestPrice(uint256 tokenId, bool isMax) external view returns (uint256 price, uint256 timestamp)",
]);

// ── Oracle price ──────────────────────────────────────────────────────────────

export async function getVelaOraclePrice(symbol: string): Promise<number | null> {
  const tokenId = VELA_TOKEN_IDS[symbol];
  if (tokenId === undefined) return null;
  try {
    const provider = getProvider("arbitrum");
    const settings = new Contract(VELA_SETTINGS_MANAGER, SETTINGS_ABI, provider);
    const [minPrice, maxPrice] = await Promise.all([
      settings["getLatestPrice"]!(tokenId, false) as Promise<{ price: bigint }>,
      settings["getLatestPrice"]!(tokenId, true) as Promise<{ price: bigint }>,
    ]);
    const mid = (Number(formatUnits(minPrice.price, 30)) + Number(formatUnits(maxPrice.price, 30))) / 2;
    return mid;
  } catch (err) {
    logger.warn({ err, symbol }, "[Vela] Oracle price fetch failed");
    return null;
  }
}

// ── Order placement ───────────────────────────────────────────────────────────

const VELA_EXECUTION_FEE = parseUnits("0.0008", 18); // ~$2 at current ETH price
const VELA_REFERRAL_CODE = "0x414a494b45000000000000000000000000000000000000000000000000000000"; // "AJIKE"

export interface VelaOrderResult {
  txHash: string;
}

/**
 * Opens a Vela perpetual position.
 * Collateral is USDC on Arbitrum. Size is the notional (leveraged) position value.
 */
export async function velaOpenPosition(params: {
  derivationIndex: number;
  symbol: string;
  isLong: boolean;
  sizeUsd: number;
  collateralUsdc: number;
}): Promise<VelaOrderResult> {
  const tokenId = VELA_TOKEN_IDS[params.symbol];
  if (tokenId === undefined) throw new Error(`Vela: no market for ${params.symbol}`);

  const { privateKey, address } = deriveWallet(params.derivationIndex, "arbitrum");
  const provider = getProvider("arbitrum");
  const signer = new Wallet(privateKey, provider);

  // Approve USDC to Vela
  const usdcContract = new Contract(USDC_ADDRESS["arbitrum"], ERC20_ABI, signer);
  const collateralRaw = parseUnits(params.collateralUsdc.toFixed(6), 6);
  const allowance = (await usdcContract["allowance"]!(address, VELA_VAULT)) as bigint;
  if (allowance < collateralRaw) {
    const approveTx = await usdcContract["approve"]!(VELA_VAULT, collateralRaw * 10n) as { wait: () => Promise<void> };
    await approveTx.wait();
  }

  const oraclePrice = await getVelaOraclePrice(params.symbol) ?? 1;
  const sizeDeltaRaw = parseUnits(params.sizeUsd.toFixed(2), 30); // Vela uses 1e30 USD precision
  const slippage = params.isLong ? 1.005 : 0.995;
  const acceptablePrice = parseUnits((oraclePrice * slippage).toFixed(2), 30);

  // Vela's index token addresses (WBTC / WETH / WSOL / etc. on Arbitrum)
  const INDEX_TOKENS: Record<number, string> = {
    0: "0x2f2a2543B76A4166549F7aaB2e75Bef0aefC5B0f", // WBTC
    1: "0x82aF49447D8a07e3bd95BD0d56f35241523fBab1", // WETH
    4: "0x2bcC6D6CdBbDC0a4071e48bb3B969b06B3330c07", // SOL
    2: "0x912CE59144191C1204E64559FE8253a0e49E6548", // ARB
    3: "0xf97f4df75117a78c1A5a0DBb814Af92458539FB4", // LINK
    5: "0x565609fAF65B92F7be02468acF86952926703272", // AVAX
  };
  const indexToken = INDEX_TOKENS[tokenId] ?? "0x0000000000000000000000000000000000000000";

  const orderManager = new Contract(VELA_ORDER_MANAGER, ORDER_MANAGER_ABI, signer);
  const tx = await orderManager["createIncreasePositionOrder"]!(
    tokenId,
    indexToken,
    sizeDeltaRaw,
    collateralRaw,
    acceptablePrice,
    params.isLong,
    address,
    VELA_EXECUTION_FEE,
    VELA_REFERRAL_CODE,
    { value: VELA_EXECUTION_FEE },
  ) as { wait: () => Promise<{ hash: string }> };

  const receipt = await tx.wait();
  logger.info({ txHash: receipt.hash, symbol: params.symbol, isLong: params.isLong }, "[Vela] Order placed");
  return { txHash: receipt.hash };
}
