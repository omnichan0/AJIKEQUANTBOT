/**
 * Wires the Bybit fast feed to the correlation engine and, ultimately, to real Polymarket
 * orders. This is Ajike's live "lag matrix": she sees every live tick (not just spikes
 * above some threshold — that changed at the user's request), the correlation engine
 * checks it against real Polymarket odds, and if there's a real lag, she decides what to
 * do with it herself.
 *
 * Hard safety gates, checked fresh on every signal (never cached):
 *  1. `bot_settings.polymarketArbitrageEnabled` — admin-level kill switch, defaults OFF.
 *  2. Each user must have `user.polymarketAutoTrade` opted in for REAL ORDERS specifically —
 *     opting in only unlocks the alert broadcast, not automated spending of their funds.
 * The private key is derived fresh for each order and never persisted or logged.
 */
import type { Bot } from "grammy";
import {
  getBotSettings,
  getAllUsersWithSubscriptions,
  getOrCreatePolymarketWallet,
  storeAutonomousDecision,
} from "../repo";
import { deriveUserPolygonWallet, getUsdcBalance } from "../wallet/evm";
import { startBybitFastFeed } from "./bybitFastFeed";
import { recordPrice, evaluateLagSignal, type LagSignal } from "./correlationEngine";
import { placeSweepOrder } from "./client";
import { logger } from "../../lib/logger";

// Not locked to one asset — watches every major pair Bybit lists that Polymarket also
// runs crypto-price markets against, so she can react to whichever one is actually moving.
const WATCH_SYMBOLS = ["BTCUSDT", "ETHUSDT", "SOLUSDT", "XRPUSDT", "DOGEUSDT"];
// Every tick feeds the correlation window (see correlationEngine.ts), but broadcasting to
// users on every tick would spam Telegram and hit its rate limits — signals are batched
// and sent out on this interval instead. Ajike still *sees* the data continuously either way.
const BROADCAST_INTERVAL_MS = 60_000;
const MAX_ORDER_SIZE_USDC = parseInt(process.env['POLY_MAX_ORDER_USDC'] ?? '10000'); // env-configurable, no hardcoded ceiling

let feedHandle: { stop: () => void } | null = null;
let broadcastTimer: NodeJS.Timeout | null = null;
const latestSignalPerSymbol = new Map<string, LagSignal>();

export function startPolymarketSweepEngine(bot: Bot): void {
  if (feedHandle) return; // idempotent
  // No spike threshold gate on the feed itself anymore — every live tick is recorded.
  feedHandle = startBybitFastFeed(WATCH_SYMBOLS, 0, (tick) => {
    recordPrice(tick.symbol, tick.lastPrice, Date.now());
    void refreshSignal(tick.symbol);
  });
  broadcastTimer = setInterval(() => void broadcastAndAct(bot), BROADCAST_INTERVAL_MS);
  logger.info({ symbols: WATCH_SYMBOLS }, "Polymarket sweep engine armed — continuous live-data correlation active");
}

export function stopPolymarketSweepEngine(): void {
  feedHandle?.stop();
  feedHandle = null;
  if (broadcastTimer) clearInterval(broadcastTimer);
  broadcastTimer = null;
  latestSignalPerSymbol.clear();
}

async function refreshSignal(symbol: string): Promise<void> {
  try {
    const signal = await evaluateLagSignal(symbol);
    if (signal) latestSignalPerSymbol.set(symbol, signal);
  } catch (err) {
    logger.warn({ err, symbol }, "Correlation signal evaluation failed");
  }
}

async function broadcastAndAct(bot: Bot): Promise<void> {
  if (latestSignalPerSymbol.size === 0) return;
  const settings = await getBotSettings();
  if (!settings.polymarketArbitrageEnabled) {
    latestSignalPerSymbol.clear();
    return; // admin kill switch off — drop everything queued, don't act on stale signals later
  }

  const signals = [...latestSignalPerSymbol.values()];
  latestSignalPerSymbol.clear();
  const users = await getAllUsersWithSubscriptions();
  const activeUsers = users.filter((u) => u.subscription?.status === "active");

  for (const signal of signals) {
    const pct = (signal.momentumPct * 100).toFixed(2);
    const text =
      `🎯 *Lag signal — ${signal.symbol}*\n` +
      `Bybit moved ${signal.direction === "up" ? "+" : ""}${pct}% in the last minute. ` +
      `"${signal.market.question}" hasn't caught up yet (current: ${(signal.laggingOutcomePrice * 100).toFixed(0)}%).\n` +
      `Confidence: ${(signal.confidence * 100).toFixed(0)}%`;

    for (const user of activeUsers) {
      try {
        await bot.api.sendMessage(user.telegramId, text, { parse_mode: "Markdown" });
      } catch (err) {
        logger.warn({ err, userId: user.id }, "Failed to send Polymarket signal alert");
      }
      if (user.polymarketAutoTrade) {
        void executeAutoTrade(user.id, signal);
      }
    }
    logger.info({ signal }, "[LAG MATRIX] Signal broadcast");
  }
}

async function executeAutoTrade(userId: number, signal: LagSignal): Promise<void> {
  try {
    const wallet = await getOrCreatePolymarketWallet(userId, (idx) => deriveUserPolygonWallet(idx).address);
    const balance = await getUsdcBalance(wallet.address);
    if (balance < 1) return; // no funds to work with — silently skip, no point alerting on every tick

    const sizeUsdc = Math.min(MAX_ORDER_SIZE_USDC, balance * 0.1); // never risk more than 10% of balance per trade
    const { privateKey } = deriveUserPolygonWallet(wallet.derivationIndex);
    const result = await placeSweepOrder({
      privateKey,
      tokenId: signal.laggingTokenId,
      side: "BUY",
      price: signal.laggingOutcomePrice,
      sizeUsdc,
    });
    await storeAutonomousDecision({
      userId,
      targetBoxId: null,
      symbol: signal.symbol,
      action: "polymarket_auto_trade",
      reason: `lag signal, ${(signal.momentumPct * 100).toFixed(2)}% move, confidence ${(signal.confidence * 100).toFixed(0)}%`,
      price: String(signal.laggingOutcomePrice),
      qty: String(sizeUsdc),
      outcome: result.status,
    });
  } catch (err) {
    logger.error({ err, userId, signal }, "Auto-trade execution failed");
  }
}
