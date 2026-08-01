/**
 * Multi-platform execution router.
 *
 * AJIKE's brain for deciding WHERE to execute. Given a signal and a user, this
 * router picks the best platform, derives the right wallet, checks balances and
 * kill switches, executes, then logs the decision back to the DB.
 *
 * Platform priority for oracle lag trades:
 *   1. GMX  — deepest lag (Chainlink heartbeat), best edge when signal is strong
 *   2. Hyperliquid — faster oracle recovery but very liquid, good second choice
 *
 * For prediction market plays (Kalshi, Polymarket) the signal is always passed
 * directly through — there's no shared routing needed between them.
 */

import type { Bot } from "grammy";
import type { User } from "@workspace/db";
import { deriveWallet, getUsdcBalance, getNativeBalance, type SupportedChain } from "../wallet/multichain";
import { getUserMultiWallet } from "../wallet/userWallet";
import { getTronUsdtBalance } from "../wallet/tron";
import { getBitcoinBalance, getBtcUsdPrice } from "../wallet/bitcoin";
import { getSolanaBalance, getSolUsdPrice } from "../wallet/solana";
import { getOrCreatePolymarketWallet } from "../repo";
import { gmxOpenPosition, getGmxOraclePrice, GMX_MARKETS } from "./gmx";
import { hlOpenPosition, getHlBalance, getHlPositions } from "./hyperliquid";
import { kalshiLogin, placeKalshiOrder, getKalshiBalance } from "./kalshi";
import { getActiveLagSignals, startOracleLagMonitor } from "./oracleLag";

import { getBotSettings, getAllUsersWithSubscriptions, storeAutonomousDecision } from "../repo";
import { logger } from "../../lib/logger";
import type { OracleLagSignal, PlatformBalance } from "./types";

// Hard cap on per-trade notional size for oracle lag plays — these are opportunistic,
// not conviction trades. Size is capped here regardless of user balance.
const MAX_LAG_TRADE_NOTIONAL_USD = 50;
const MIN_COLLATERAL_USD = 5;

// ── Wallet helpers ────────────────────────────────────────────────────────────

/**
 * Get or create the user's universal EVM wallet (same address on all EVM chains).
 * Reuses the Polymarket wallet derivation index so there's one derivation per user
 * across all EVM chains — Arbitrum, Base, Optimism, Avalanche, Polygon all share
 * the same private key (different RPC, same key).
 */
export async function getUserEvmWallet(userId: number) {
  const wallet = await getOrCreatePolymarketWallet(
    userId,
    (idx) => deriveWallet(idx, "arbitrum").address,
  );
  return { derivationIndex: wallet.derivationIndex, address: wallet.address };
}

/**
 * Derives the live private key for a user on a given chain.
 * SECURITY: returned key is for immediate use only — do not log or persist.
 */
export function deriveUserWallet(derivationIndex: number, chain: SupportedChain) {
  return deriveWallet(derivationIndex, chain);
}

// ── Balance aggregation ───────────────────────────────────────────────────────

export interface ChainWalletInfo {
  chain: SupportedChain;
  address: string;
  usdcBalance: number;
  nativeBalance: number;
  nativeSymbol: string;
}

const NATIVE_SYMBOLS: Record<SupportedChain, string> = {
  arbitrum: "ETH",
  base: "ETH",
  optimism: "ETH",
  avalanche: "AVAX",
  polygon: "POL",
};

/** Returns all EVM chain balances for a user in parallel. Non-blocking on RPC errors. */
export async function getAllChainBalances(derivationIndex: number): Promise<ChainWalletInfo[]> {
  const chains: SupportedChain[] = ["arbitrum", "base", "optimism", "avalanche", "polygon"];
  const results = await Promise.allSettled(
    chains.map(async (chain): Promise<ChainWalletInfo> => {
      const { address } = deriveWallet(derivationIndex, chain);
      const [usdcBalance, nativeBalance] = await Promise.allSettled([
        getUsdcBalance(address, chain),
        getNativeBalance(address, chain),
      ]);
      return {
        chain,
        address,
        usdcBalance: usdcBalance.status === "fulfilled" ? usdcBalance.value : 0,
        nativeBalance: nativeBalance.status === "fulfilled" ? nativeBalance.value : 0,
        nativeSymbol: NATIVE_SYMBOLS[chain],
      };
    }),
  );
  return results.map((r, i) =>
    r.status === "fulfilled"
      ? r.value
      : {
          chain: chains[i]!,
          address: deriveWallet(derivationIndex, chains[i]!).address,
          usdcBalance: 0,
          nativeBalance: 0,
          nativeSymbol: NATIVE_SYMBOLS[chains[i]!],
        },
  );
}

// ── Full multi-chain wallet balances ─────────────────────────────────────────

export interface FullWalletData {
  evm:     ChainWalletInfo[];
  tron:    { address: string; usdtBalance: number };
  bitcoin: { address: string; btcBalance: number; btcUsdPrice: number | null };
  solana:  { address: string; solBalance: number; solUsdPrice: number | null };
}

/**
 * Fetch all chain balances for a user in one parallel sweep.
 * Uses the unified derivation from userWallet.ts — one key, all chains.
 * Non-blocking: RPC failures per chain return zeroes; the wallet still loads.
 */
export async function getFullWalletBalances(derivationIndex: number): Promise<FullWalletData> {
  const w = getUserMultiWallet(derivationIndex);

  const [evmRes, tronRes, btcBalRes, btcPriceRes, solBalRes, solPriceRes] =
    await Promise.allSettled([
      getAllChainBalances(derivationIndex),
      getTronUsdtBalance(w.tron.address),
      getBitcoinBalance(w.bitcoin.address),
      getBtcUsdPrice(),
      getSolanaBalance(w.solana.address),
      getSolUsdPrice(),
    ]);

  return {
    evm:     evmRes.status     === "fulfilled" ? evmRes.value     : [],
    tron:    { address: w.tron.address,    usdtBalance: tronRes.status   === "fulfilled" ? tronRes.value   : 0 },
    bitcoin: { address: w.bitcoin.address, btcBalance:  btcBalRes.status  === "fulfilled" ? btcBalRes.value  : 0,
               btcUsdPrice: btcPriceRes.status === "fulfilled" ? btcPriceRes.value : null },
    solana:  { address: w.solana.address,  solBalance:  solBalRes.status  === "fulfilled" ? solBalRes.value  : 0,
               solUsdPrice: solPriceRes.status === "fulfilled" ? solPriceRes.value : null },
  };
}

// ── Oracle lag execution ──────────────────────────────────────────────────────

/**
 * Executes a single oracle lag trade for a user on the best available platform.
 * Called by the scheduler when a strong signal fires and the user has opted in.
 * Never touches user funds if any safety check fails.
 */
export async function executeOracleLagTrade(
  userId: number,
  user: User,
  signal: OracleLagSignal,
  notify: (text: string) => Promise<void>,
): Promise<void> {
  const settings = await getBotSettings();

  // Kill switches — both global and per-platform must be on
  if (signal.platform === "gmx" && !settings.gmxTradingEnabled) return;
  if (signal.platform === "hyperliquid" && !settings.hyperliquidTradingEnabled) return;

  // User must have opted in for this platform
  if (signal.platform === "gmx" && !user.gmxAutoTrade) return;
  if (signal.platform === "hyperliquid" && !user.hyperliquidAutoTrade) return;

  // Require real (non-demo) mode for decentralised platform execution
  if (user.demoMode) return;

  const evmWallet = await getUserEvmWallet(userId);
  const { privateKey, address } = deriveWallet(evmWallet.derivationIndex, "arbitrum");

  const isLong = signal.direction === "bybit_ahead_up";

  try {
    if (signal.platform === "gmx") {
      // Check Arbitrum USDC balance
      const usdcBal = await getUsdcBalance(address, "arbitrum");
      if (usdcBal < MIN_COLLATERAL_USD) {
        logger.info({ userId, usdcBal }, "[PlatformRouter] Not enough USDC on Arbitrum for GMX trade");
        return;
      }
      const collateral = Math.min(usdcBal * 0.1, MAX_LAG_TRADE_NOTIONAL_USD * 0.2);
      const notional = Math.min(collateral * 5, MAX_LAG_TRADE_NOTIONAL_USD);

      const result = await gmxOpenPosition({
        privateKey,
        symbol: signal.symbol,
        isLong,
        sizeUsd: notional,
        collateralUsdc: collateral,
      });

      await storeAutonomousDecision({
        userId,
        targetBoxId: null,
        symbol: signal.symbol,
        action: `gmx_lag_${isLong ? "long" : "short"}`,
        reason: `Oracle lag ${(signal.lagPct * 100).toFixed(2)}%, confidence ${(signal.confidence * 100).toFixed(0)}%`,
        price: String(signal.platformOraclePrice),
        qty: String(notional),
        outcome: result.txHash,
      });

      await notify(
        `⚡ Entered a ${isLong ? "long" : "short"} on GMX — ${signal.symbol} ran ${(Math.abs(signal.lagPct) * 100).toFixed(2)}% on Bybit but the oracle hasn't caught up. Went in at $${signal.platformOraclePrice.toFixed(2)}, notional $${notional.toFixed(0)}. Tx: ${result.txHash.slice(0, 10)}…`,
      );
    } else if (signal.platform === "hyperliquid") {
      const hlBal = await getHlBalance(address, privateKey);
      if (hlBal.usdcBalance < MIN_COLLATERAL_USD) return;

      const sizeUsd = Math.min(hlBal.usdcBalance * 0.1, MAX_LAG_TRADE_NOTIONAL_USD);
      const result = await hlOpenPosition({
        address,
        privateKey,
        symbol: signal.symbol,
        side: isLong ? "buy" : "sell",
        sizeUsd,
        leverage: 5,
      });

      await storeAutonomousDecision({
        userId,
        targetBoxId: null,
        symbol: signal.symbol,
        action: `hl_lag_${isLong ? "long" : "short"}`,
        reason: `HL oracle lag ${(signal.lagPct * 100).toFixed(2)}%`,
        price: String(signal.platformOraclePrice),
        qty: String(sizeUsd),
        outcome: result.orderId,
      });

      await notify(
        `⚡ Entered a ${isLong ? "long" : "short"} on Hyperliquid — ${signal.symbol} ahead on Bybit by ${(Math.abs(signal.lagPct) * 100).toFixed(2)}%. Size $${sizeUsd.toFixed(0)}, order ${result.orderId}.`,
      );
    }
  } catch (err) {
    logger.error({ err, userId, signal }, "[PlatformRouter] Oracle lag trade execution failed");
  }
}

// ── Aggregate platform status ─────────────────────────────────────────────────

export interface PlatformStatus {
  platform: string;
  enabled: boolean;
  balance: PlatformBalance | null;
  positionCount: number;
}

/** Summarises all platform statuses for a user — for the mini-app /platforms page. */
export async function getUserPlatformStatus(user: User): Promise<{
  chainWallets: ChainWalletInfo[];
  activeLagSignals: OracleLagSignal[];
  gmxEnabled: boolean;
  hlEnabled: boolean;
  kalshiEnabled: boolean;
  hlPositionCount: number;
}> {
  const evmWallet = await getUserEvmWallet(user.id).catch(() => null);
  const derivationIndex = evmWallet?.derivationIndex ?? 0;

  const [chainWallets, signals] = await Promise.all([
    evmWallet ? getAllChainBalances(derivationIndex) : Promise.resolve([]),
    Promise.resolve(getActiveLagSignals()),
  ]);

  let hlPositionCount = 0;
  if (user.hyperliquidAutoTrade && evmWallet) {
    const { address, privateKey } = deriveWallet(derivationIndex, "arbitrum");
    const positions = await getHlPositions(address, privateKey).catch(() => []);
    hlPositionCount = positions.length;
  }

  return {
    chainWallets,
    activeLagSignals: signals,
    gmxEnabled: user.gmxAutoTrade ?? false,
    hlEnabled: user.hyperliquidAutoTrade ?? false,
    kalshiEnabled: user.kalshiAutoTrade ?? false,
    hlPositionCount,
  };
}

// ── Scheduled multi-platform tick ─────────────────────────────────────────────

/**
 * Scheduled tick: check all active lag signals and execute on behalf of opted-in users.
 * Called every 30 s by the scheduler. Only runs if at least one signal is active.
 */
export async function runMultiPlatformTick(bot: Bot): Promise<void> {
  const signals = getActiveLagSignals();
  if (signals.length === 0) return;

  const users = await getAllUsersWithSubscriptions();
  const eligibleUsers = users.filter(
    (u) =>
      u.subscription?.status === "active" &&
      !u.demoMode &&
      (u.gmxAutoTrade || u.hyperliquidAutoTrade),
  );
  if (eligibleUsers.length === 0) return;

  // Pick the strongest signal per platform to avoid over-trading on correlated moves
  const bestSignal = signals.sort((a, b) => b.confidence - a.confidence)[0]!;
  logger.info(
    { platform: bestSignal.platform, symbol: bestSignal.symbol, lagPct: (bestSignal.lagPct * 100).toFixed(2) },
    "[MultiPlatform] Executing oracle lag trade for eligible users",
  );

  for (const user of eligibleUsers) {
    await executeOracleLagTrade(user.id, user, bestSignal, async (text) => {
      try {
        await bot.api.sendMessage(user.telegramId, text);
      } catch (err) {
        logger.warn({ err, userId: user.id }, "Oracle lag notification failed");
      }
    });
  }
}

/** Start oracle lag monitor. Called once from scheduler startup. */
export { startOracleLagMonitor };

// ── Re-exports for convenience ────────────────────────────────────────────────
export { getUserEvmWallet as getEvmWallet };
export { getActiveLagSignals };
export { placeKalshiOrder, kalshiLogin, getKalshiBalance };
export { getHlBalance, getHlPositions };
export { getGmxOraclePrice, GMX_MARKETS };

export * from "./dualHeartbeat";
export * from "./binanceFeed";

// soulEngine exported directly from bot/soulEngine.ts
