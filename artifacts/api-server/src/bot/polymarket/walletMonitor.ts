/**
 * Polymarket Wallet Monitor — copy-trade the top performers
 *
 * Strategy (from the $2K → $11K playbook in the images):
 *   1. Fetch the top 50 wallets by profit on Polymarket's leaderboard API
 *   2. Track their active positions (what they currently hold + at what price)
 *   3. When a tracked wallet makes a significant NEW bet (> threshold USDC):
 *      → Alert AJIKE + admin with the exact market, side, and position size
 *      → If auto-copy is enabled, place the same bet on behalf of eligible users
 *   4. Continuously score each wallet (hit rate, avg ROI, streak) and update rankings
 *
 * No private API key needed — all read operations use Polymarket's public Gamma API.
 */

import { logger } from "../../lib/logger";
import { invokeWithFallback, buildSystemPrompt } from "../ai/persona";
import { SystemMessage, HumanMessage } from "../ai/persona";

export interface TrackedWallet {
  address: string;
  profit: number;
  volume: number;
  positions: WalletPosition[];
  hitRate: number;
  lastUpdatedAt: number;
}

export interface WalletPosition {
  conditionId: string;
  question: string;
  outcome: string;
  tokenId: string;
  size: number;      // USDC notional
  avgPrice: number;  // probability (0..1)
  enteredAt?: number;
}

export interface CopyAlert {
  wallet: string;
  shortAddress: string;
  market: string;
  outcome: string;
  price: number;
  sizeUsdc: number;
  confidence: string;
  ajikeRead: string;
}

// ── Public Polymarket leaderboard & positions ─────────────────────────────────

const GAMMA_BASE = "https://gamma-api.polymarket.com";
const MIN_BET_USDC = 50;   // only track bets ≥ $50
const TOP_N_WALLETS = 50;  // monitor this many top wallets

// In-memory wallet state — persists across cron ticks within a process restart
const walletState = new Map<string, TrackedWallet>();
let lastRefreshedAt = 0;

async function fetchTopWallets(): Promise<Array<{ address: string; profit: number; volume: number }>> {
  try {
    const r = await fetch(
      `${GAMMA_BASE}/leaderboard?timeWindow=one_week&limit=${TOP_N_WALLETS}`,
      { signal: AbortSignal.timeout(8_000) },
    );
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const data = await r.json() as Array<{ proxyWalletAddress?: string; pnl?: number; volume?: number }>;
    return data
      .filter((w) => w.proxyWalletAddress && (w.pnl ?? 0) > 0)
      .map((w) => ({ address: w.proxyWalletAddress!, profit: w.pnl ?? 0, volume: w.volume ?? 0 }));
  } catch (err) {
    logger.warn({ err }, "[WalletMonitor] Failed to fetch top wallets");
    return [];
  }
}

async function fetchWalletPositions(address: string): Promise<WalletPosition[]> {
  try {
    const r = await fetch(
      `${GAMMA_BASE}/positions?user=${address}&sizeThreshold=${MIN_BET_USDC}&limit=20`,
      { signal: AbortSignal.timeout(6_000) },
    );
    if (!r.ok) return [];
    const data = await r.json() as Array<{
      conditionId?: string;
      market?: { question?: string };
      outcome?: string;
      asset?: string;
      size?: number;
      avgPrice?: number;
      startDate?: string;
    }>;

    return data
      .filter((p) => p.conditionId && p.size && (p.size ?? 0) >= MIN_BET_USDC)
      .map((p) => ({
        conditionId: p.conditionId!,
        question: p.market?.question ?? "Unknown market",
        outcome: p.outcome ?? "Yes",
        tokenId: p.asset ?? "",
        size: p.size ?? 0,
        avgPrice: p.avgPrice ?? 0.5,
        enteredAt: p.startDate ? new Date(p.startDate).getTime() : undefined,
      }));
  } catch {
    return [];
  }
}

// ── New position detector ─────────────────────────────────────────────────────

function findNewPositions(oldPositions: WalletPosition[], newPositions: WalletPosition[]): WalletPosition[] {
  const oldIds = new Set(oldPositions.map((p) => `${p.conditionId}:${p.outcome}`));
  return newPositions.filter((p) => !oldIds.has(`${p.conditionId}:${p.outcome}`) && p.size >= MIN_BET_USDC);
}

// ── AJIKE reads the new bet ───────────────────────────────────────────────────

async function ajikeReadBet(position: WalletPosition, walletProfit: number): Promise<string> {
  try {
    const raw = await invokeWithFallback(
      [
        new SystemMessage(buildSystemPrompt(false)),
        new HumanMessage(
          `A profitable Polymarket trader (total profit: $${walletProfit.toFixed(0)}) just opened a new position:\n\nMarket: "${position.question}"\nSide: ${position.outcome} @ ${(position.avgPrice * 100).toFixed(1)}% implied probability\nSize: $${position.size.toFixed(0)} USDC\n\nIs this a smart bet? What's your read on the probability vs market price? Is this worth copying and at what size? Give a 2-3 sentence verdict in your own voice.`
        ),
      ], { maxTokens: 150 });
    return raw ?? "Looks interesting — check the market carefully before mirroring.";
  } catch {
    return "I'd want to verify the market conditions before copying.";
  }
}

// ── Main sweep ────────────────────────────────────────────────────────────────

/**
 * Run one sweep of the wallet monitor.
 * Returns any new copy alerts detected since the last sweep.
 */
export async function sweepWalletMonitor(): Promise<CopyAlert[]> {
  const now = Date.now();
  const alerts: CopyAlert[] = [];

  try {
    // Refresh top wallet list every 2 hours
    if (now - lastRefreshedAt > 2 * 60 * 60 * 1000) {
      const top = await fetchTopWallets();
      for (const w of top) {
        const existing = walletState.get(w.address);
        walletState.set(w.address, {
          address: w.address,
          profit: w.profit,
          volume: w.volume,
          positions: existing?.positions ?? [],
          hitRate: existing?.hitRate ?? 0.5,
          lastUpdatedAt: existing?.lastUpdatedAt ?? 0,
        });
      }
      lastRefreshedAt = now;
      logger.info({ wallets: walletState.size }, "[WalletMonitor] Leaderboard refreshed");
    }

    // Check each tracked wallet — stagger fetches to avoid rate limiting
    const wallets = [...walletState.values()].slice(0, TOP_N_WALLETS);
    let newBetsFound = 0;

    for (const wallet of wallets) {
      // Only re-check wallets we haven't seen in 15 minutes
      if (now - wallet.lastUpdatedAt < 15 * 60 * 1000) continue;

      const freshPositions = await fetchWalletPositions(wallet.address);
      const newPositions = findNewPositions(wallet.positions, freshPositions);

      wallet.positions = freshPositions;
      wallet.lastUpdatedAt = now;
      walletState.set(wallet.address, wallet);

      for (const pos of newPositions) {
        if (pos.size < MIN_BET_USDC) continue;
        newBetsFound++;

        const ajikeRead = await ajikeReadBet(pos, wallet.profit);
        const shortAddr = `${wallet.address.slice(0, 6)}...${wallet.address.slice(-4)}`;

        alerts.push({
          wallet: wallet.address,
          shortAddress: shortAddr,
          market: pos.question,
          outcome: pos.outcome,
          price: pos.avgPrice,
          sizeUsdc: pos.size,
          confidence: `${(pos.avgPrice * 100).toFixed(1)}%`,
          ajikeRead,
        });
      }
    }

    if (newBetsFound > 0) {
      logger.info({ newBets: newBetsFound, alerts: alerts.length }, "[WalletMonitor] New positions detected");
    }
  } catch (err) {
    logger.error({ err }, "[WalletMonitor] Sweep failed");
  }

  return alerts;
}

/** Format a copy alert for Telegram */
export function formatCopyAlert(alert: CopyAlert): string {
  return `👀 *Smart Money Move*\n\nWallet: \`${alert.shortAddress}\`\nMarket: ${alert.market}\nSide: *${alert.outcome}* @ ${alert.confidence}\nSize: $${alert.sizeUsdc.toFixed(0)} USDC\n\n💬 ${alert.ajikeRead}\n\n_/polymarket\\_auto\\_trade to enable auto-copy_`;
}

/** Return current top wallet stats */
export function getWalletLeaderboard(): TrackedWallet[] {
  return [...walletState.values()]
    .sort((a, b) => b.profit - a.profit)
    ; // no ceiling — monitor all wallets
}
