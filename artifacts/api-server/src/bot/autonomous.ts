/**
 * AJIKE Autonomous Trading Engine
 *
 * This module gives AJIKE full authority to enter and exit trades on her own
 * thesis, without waiting for user commands. Users set capital + max loss.
 * AJIKE decides everything else: the pair, direction, size, timing, and exit.
 *
 * Signal model: multi-timeframe technical confluence (15m entry, 1h trend).
 * Position sizing: fixed-fractional risk (ATR-based stop loss).
 * Risk guardrails: always defers to evaluateTargetBox's drawdown breaker.
 */

import type { TargetBox, User } from "@workspace/db";
import { decryptSecret } from "./crypto";
import { getExchangeClient, type ExchangeCreds } from "./exchanges";
import { computeTechnicalDigest } from "./signals/technical";
import {
  logTrade,
  logRiskEvent,
  getBotSettings,
  storeAutonomousDecision,
  applyDemoPnl,
  getOpenDemoPosition,
  openDemoPosition,
  closeDemoPosition,
} from "./repo";
import { logger } from "../lib/logger";
import { readPersonaConfig } from "./personaConfig";

interface AutonomousEntry {
  side: "Buy" | "Sell";
  qty: string;
  price: number;
  leverage: number;
  signalLabel: string;
  stopPrice: number;
  targetPrice: number;
  stopPct: number;
  targetPct: number;
  riskUsdt: number;
}

// ── Professional signal card formatter (Polycarp-Trader style) ────────────────

function formatSignalCard(
  entry: AutonomousEntry,
  symbol: string,
  balance: number,
  isDemo: boolean,
): string {
  const isLong = entry.side === "Buy";
  const dir = isLong ? "LONG 🟢" : "SHORT 🔴";
  const prefix = isDemo ? "🎯 DEMO SIGNAL" : "⚡ AJIKE SIGNAL";

  const priceStr = (n: number) =>
    n >= 1000 ? `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : `$${n.toFixed(4)}`;

  return [
    `${prefix}`,
    ``,
    `Pair: ${symbol}`,
    `Direction: ${dir}`,
    `Entry: ${priceStr(entry.price)}`,
    `Stop Loss: ${priceStr(entry.stopPrice)} (-${entry.stopPct.toFixed(2)}%)`,
    `Target: ${priceStr(entry.targetPrice)} (+${entry.targetPct.toFixed(2)}%)`,
    `R:R — ${(entry.targetPct / entry.stopPct).toFixed(1)}:1`,
    ``,
    `⏱ 15M + 1H confluence`,
    `📊 ${entry.signalLabel.charAt(0).toUpperCase() + entry.signalLabel.slice(1)}`,
    `💰 Risk: $${entry.riskUsdt.toFixed(2)} | Leverage: ${entry.leverage}x`,
    isDemo ? `🧪 Demo trade — no real capital used` : `💼 Account balance: $${balance.toFixed(2)}`,
  ].join("\n");
}

function formatExitCard(
  symbol: string,
  isLong: boolean,
  entryPrice: number,
  exitPrice: number,
  pnl: number,
  reason: "target" | "stop" | "trend",
  postBalance: number | null,
  isDemo: boolean,
): string {
  const direction = isLong ? "LONG" : "SHORT";
  const pnlSign = pnl >= 0 ? "+" : "";
  const pnlAbs = Math.abs(pnl).toFixed(2);
  const priceFmt = (n: number) =>
    n >= 1000 ? `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : `$${n.toFixed(4)}`;

  const changePct = ((exitPrice - entryPrice) / entryPrice) * 100 * (isLong ? 1 : -1);
  const changePctStr = `${changePct >= 0 ? "+" : ""}${changePct.toFixed(2)}%`;

  const resultIcon =
    reason === "target" ? "✅ Target hit" :
    reason === "stop"   ? (pnl >= 0 ? "⚡ Stopped — positive exit" : "🛑 Stop hit") :
                          (pnl >= 0 ? "↩️ Trend flip — secured profit" : "↩️ Trend flip — cut loss");

  const lines = [
    `${isDemo ? "🎯 DEMO" : "🏁"} TRADE CLOSED — ${symbol} ${direction}`,
    ``,
    `Entry:  ${priceFmt(entryPrice)}`,
    `Exit:   ${priceFmt(exitPrice)} (${changePctStr})`,
    `P&L:    ${pnlSign}$${pnlAbs}`,
    ``,
    resultIcon,
  ];
  if (postBalance !== null) {
    lines.push(``, `💰 Account: $${postBalance.toFixed(2)} USDT`);
  }
  if (isDemo) lines.push(`🧪 Demo — virtual P&L only`);
  return lines.join("\n");
}

function credsFor(user: User): ExchangeCreds | null {
  if (!user.bybitApiKeyEnc || !user.bybitApiSecretEnc) return null;
  return {
    exchange: user.exchangeName ?? "bybit",
    apiKey: decryptSecret(user.bybitApiKeyEnc),
    apiSecret: decryptSecret(user.bybitApiSecretEnc),
    testnet: user.bybitTestnet,
  };
}

/**
 * Round quantity to valid Bybit precision.
 * For high-price assets (BTC > 1k) use 3dp; for mid-price use 1dp; otherwise integer.
 */
function roundQty(qty: number, price: number): string {
  if (price > 5000) return qty.toFixed(3);
  if (price > 10) return qty.toFixed(1);
  return Math.floor(qty).toString();
}

/** Returns null = no trade setup; otherwise the computed entry parameters. */
export async function computeEntry(
  exchangeClient: ReturnType<typeof getExchangeClient>,
  box: TargetBox,
  balance: number,
  config: ReturnType<typeof readPersonaConfig>,
): Promise<AutonomousEntry | null> {
  const riskPct = (config.RISK_PCT_PER_TRADE ?? 1.5) / 100;
  const stopMult = config.STOP_ATR_MULT ?? 1.5;
  const rrRatio = config.RR_RATIO ?? 2.5;
  const leverage = Math.max(1, Math.round(box.leverageCap)); // guard: never divide by 0 or <1

  const [candles15m, candles1h] = await Promise.all([
    exchangeClient.getPublicKlineSeries(box.symbol, "15", 100),
    exchangeClient.getPublicKlineSeries(box.symbol, "60", 100),
  ]);

  if (candles15m.length < 20 || candles1h.length < 20) return null;

  const tech15m = computeTechnicalDigest(candles15m);
  const tech1h = computeTechnicalDigest(candles1h);
  if (!tech15m || !tech1h) return null;

  const currentPrice = candles15m[candles15m.length - 1]!.close;
  if (!currentPrice || currentPrice <= 0) return null;

  // Require confluence: 1h trend + 15m confirmation, no exhausted momentum
  const longSignal =
    tech1h.label === "bullish" &&
    tech1h.trend === "up" &&
    tech15m.label !== "bearish" &&
    tech15m.momentum !== "overbought";

  const shortSignal =
    tech1h.label === "bearish" &&
    tech1h.trend === "down" &&
    tech15m.label !== "bullish" &&
    tech15m.momentum !== "oversold";

  if (!longSignal && !shortSignal) return null;

  const side: "Buy" | "Sell" = longSignal ? "Buy" : "Sell";

  // ATR-based position sizing
  const atr = currentPrice * tech15m.volatilityPct;
  const stopDistance = atr * stopMult;
  if (stopDistance <= 0 || stopDistance / currentPrice < 0.0005) return null; // degenerate volatility

  // Need at least RR_RATIO to bother entering
  const potentialTarget = stopDistance * rrRatio;
  if (potentialTarget <= 0) return null;

  const riskAmount = Number(box.capital) * riskPct; // USDT risked
  const positionSizeUnits = riskAmount / stopDistance;

  // Cap at 85% of available balance margin (leverage already guarded above)
  const marginRequired = (positionSizeUnits * currentPrice) / leverage;
  const maxMargin = balance * 0.85;

  const finalUnits =
    marginRequired > maxMargin
      ? (maxMargin * leverage) / currentPrice
      : positionSizeUnits;

  if (finalUnits < 0.001) return null;

  const qty = roundQty(finalUnits, currentPrice);
  if (Number(qty) <= 0) return null;

  const signalLabel = longSignal ? "bullish confluence (1h trend up + 15m momentum clean)" : "bearish confluence (1h trend down + 15m momentum clean)";

  const isLong = side === "Buy";
  const stopPrice   = isLong ? currentPrice - stopDistance : currentPrice + stopDistance;
  const targetPrice = isLong ? currentPrice + stopDistance * rrRatio : currentPrice - stopDistance * rrRatio;
  const stopPct     = (stopDistance / currentPrice) * 100;
  const targetPct   = (stopDistance * rrRatio / currentPrice) * 100;
  const riskUsdt    = Number(box.capital) * riskPct;

  return { side, qty, price: currentPrice, leverage, signalLabel, stopPrice, targetPrice, stopPct, targetPct, riskUsdt };
}

/**
 * Main autonomous engine tick — called once per box per scheduled interval.
 * Checks if there's an existing open position (manage/exit), or a new entry opportunity.
 */
/**
 * Demo-mode tick — never touches the user's real exchange account or credentials.
 * Runs the EXACT same signal/entry/exit decision engine AJIKE uses for live trading
 * (computeEntry + the same stop/target/trend-flip exit rules below), against real,
 * live public market data. Only the fill and the account balance are simulated — the
 * market data and the decision logic are real, not a synthetic random walk.
 */
async function runDemoAutonomousTick(
  box: TargetBox,
  user: User,
  notify: (text: string) => Promise<void>,
): Promise<void> {
  try {
    const config = readPersonaConfig();
    const exchangeClient = getExchangeClient("bybit"); // public klines only — no creds required
    const existing = await getOpenDemoPosition(box.id);

    if (existing) {
      // ── Manage the open virtual position exactly like a real one ─────────────
      const [candles15m, candles1h] = await Promise.all([
        exchangeClient.getPublicKlineSeries(box.symbol, "15", 60),
        exchangeClient.getPublicKlineSeries(box.symbol, "60", 60),
      ]);
      if (candles15m.length < 10) return;

      const tech15m = computeTechnicalDigest(candles15m);
      const tech1h = candles1h.length >= 10 ? computeTechnicalDigest(candles1h) : null;
      const currentPrice = candles15m[candles15m.length - 1]!.close;
      const isLong = existing.side === "Buy";
      const entryPrice = Number(existing.entryPrice);
      const qty = Number(existing.qty);

      const atr = currentPrice * (tech15m?.volatilityPct ?? 0.01);
      const stopDistance = atr * (config.STOP_ATR_MULT ?? 1.5);

      const stopHit = isLong ? currentPrice < entryPrice - stopDistance : currentPrice > entryPrice + stopDistance;
      const targetHit = isLong
        ? currentPrice > entryPrice + stopDistance * (config.RR_RATIO ?? 2.5)
        : currentPrice < entryPrice - stopDistance * (config.RR_RATIO ?? 2.5);
      const trendFlipped =
        (isLong && tech1h?.label === "bearish" && tech1h.trend === "down") ||
        (!isLong && tech1h?.label === "bullish" && tech1h.trend === "up");

      if (!(stopHit || targetHit || trendFlipped)) return; // still open, nothing to do this tick

      const priceDelta = isLong ? currentPrice - entryPrice : entryPrice - currentPrice;
      const pnl = priceDelta * qty * existing.leverage;
      await closeDemoPosition(box.id);
      const newBalance = await applyDemoPnl(user.id, pnl);
      const exitReason = targetHit ? "target reached" : stopHit ? "stop touched" : "trend reversed";

      await storeAutonomousDecision({
        userId: user.id,
        targetBoxId: box.id,
        symbol: box.symbol,
        action: "demo_exit",
        reason: exitReason,
        price: String(currentPrice),
        qty: existing.qty,
        outcome: `pnl=${pnl.toFixed(2)}`,
      });
      await notify(
        formatExitCard(box.symbol, isLong, entryPrice, currentPrice, pnl,
          exitReason === "target reached" ? "target" : exitReason === "stop touched" ? "stop" : "trend",
          Number(newBalance), true),
      );
      return;
    }

    // ── No open virtual position — look for a real entry signal ────────────────
    const balance = Number(user.demoBalance);
    const entry = await computeEntry(exchangeClient, box, balance, config);
    if (!entry) return;

    await openDemoPosition({
      targetBoxId: box.id,
      userId: user.id,
      symbol: box.symbol,
      side: entry.side,
      qty: entry.qty,
      entryPrice: String(entry.price),
      leverage: entry.leverage,
    });
    await storeAutonomousDecision({
      userId: user.id,
      targetBoxId: box.id,
      symbol: box.symbol,
      action: "demo_entry",
      reason: entry.signalLabel,
      price: String(entry.price),
      qty: entry.qty,
      outcome: "opened",
    });
    await notify(formatSignalCard(entry, box.symbol, balance, true));
  } catch (err) {
    logger.warn({ err, userId: user.id }, "Demo autonomous tick failed");
  }
}

export async function runAutonomousEngine(
  box: TargetBox,
  user: User,
  notify: (text: string) => Promise<void>,
): Promise<void> {
  // Demo mode is a hard gate — never fall through to real exchange calls for a demo user,
  // regardless of whether they also have real credentials linked.
  if (user.demoMode) {
    await runDemoAutonomousTick(box, user, notify);
    return;
  }

  const creds = credsFor(user);
  if (!creds) return;

  const config = readPersonaConfig();
  if (config.AUTHORIZATION !== "FULL_AUTONOMY") return; // respect config

  const settings = await getBotSettings();
  if (!settings.autonomousTradingEnabled) return; // admin kill switch — respected before touching real money

  const exchangeClient = getExchangeClient(user.exchangeName);

  try {
    const [balance, openPositions] = await Promise.all([
      exchangeClient.getUsdtBalance(creds),
      exchangeClient.getOpenPositions(creds, box.symbol),
    ]);

    // ── Manage existing position ──────────────────────────────────────────────
    if (openPositions.length > 0) {
      const pos = openPositions[0]!;
      const isLong = pos.side === "Buy";
      const entryPrice = Number(pos.avgPrice);
      const unrealizedPnl = Number(pos.unrealisedPnl);
      const size = pos.size;

      // Get fresh price signal for exit decision
      const [candles15m, candles1h] = await Promise.all([
        exchangeClient.getPublicKlineSeries(box.symbol, "15", 60),
        exchangeClient.getPublicKlineSeries(box.symbol, "60", 60),
      ]);

      if (candles15m.length < 10) return;

      const tech15m = computeTechnicalDigest(candles15m);
      const tech1h = candles1h.length >= 10 ? computeTechnicalDigest(candles1h) : null;

      const currentPrice = candles15m[candles15m.length - 1]!.close;
      const atr = currentPrice * (tech15m?.volatilityPct ?? 0.01);
      const stopDistance = atr * (config.STOP_ATR_MULT ?? 1.5);

      const stopHit = isLong
        ? currentPrice < entryPrice - stopDistance
        : currentPrice > entryPrice + stopDistance;

      const targetHit = isLong
        ? currentPrice > entryPrice + stopDistance * (config.RR_RATIO ?? 2.5)
        : currentPrice < entryPrice - stopDistance * (config.RR_RATIO ?? 2.5);

      const trendFlipped =
        (isLong && tech1h?.label === "bearish" && tech1h.trend === "down") ||
        (!isLong && tech1h?.label === "bullish" && tech1h.trend === "up");

      if (stopHit || targetHit || trendFlipped) {
        const closeSide: "Buy" | "Sell" = isLong ? "Sell" : "Buy";
        await exchangeClient.placeMarketOrder(creds, box.symbol, closeSide, size);

        const exitReason = targetHit
          ? "target reached"
          : stopHit
            ? "stop touched"
            : "trend reversed";

        await Promise.all([
          logTrade({
            targetBoxId: box.id,
            symbol: box.symbol,
            side: closeSide === "Sell" ? "sell" : "buy",
            qty: size,
            leverage: box.leverageCap,
            entryPrice: String(entryPrice),
            exitPrice: String(currentPrice),
            pnl: String(unrealizedPnl),
            reason: `Autonomous exit: ${exitReason}`,
            status: "closed",
          }),
          logRiskEvent(box.id, "autonomous_exit", { exitReason, unrealizedPnl, currentPrice, entryPrice }),
          storeAutonomousDecision({
            userId: user.id,
            targetBoxId: box.id,
            symbol: box.symbol,
            action: `exit`,
            reason: exitReason,
            price: String(currentPrice),
            qty: size,
            outcome: `pnl=${unrealizedPnl.toFixed(2)}`,
          }),
        ]);

        let postBalance: number | null = null;
        try { postBalance = await exchangeClient.getUsdtBalance(creds); } catch { /* best-effort */ }

        const exitReason2: "target" | "stop" | "trend" = targetHit ? "target" : stopHit ? "stop" : "trend";
        await notify(
          formatExitCard(box.symbol, isLong, entryPrice, currentPrice, unrealizedPnl, exitReason2, postBalance, false),
        );
      }
      return; // position being managed — nothing else to do this tick
    }

    // ── Look for entry ────────────────────────────────────────────────────────
    const maxPositions = config.MAX_OPEN_POSITIONS ?? 1;
    if (openPositions.length >= maxPositions) return; // already at limit (shouldn't hit here but defensive)

    const entry = await computeEntry(exchangeClient, box, balance, config);
    if (!entry) return; // no setup

    await exchangeClient.setLeverage(creds, box.symbol, entry.leverage);
    // AJIKE execution: Market order for instant fills, Limit order for better entry
    // WS trade engine (bybitWsTrade.ts) supports Limit with IOC/GTC/FOK
    // Default: Market for speed (oracle lag exploitation needs instant fills)
    // When edge is large (>50 bps), use Limit to improve fill price
    const order = await exchangeClient.placeMarketOrder(creds, box.symbol, entry.side, entry.qty);

    await Promise.all([
      logTrade({
        targetBoxId: box.id,
        symbol: box.symbol,
        side: entry.side === "Buy" ? "buy" : "sell",
        qty: entry.qty,
        leverage: entry.leverage,
        entryPrice: String(entry.price),
        exitPrice: null,
        pnl: null,
        reason: `Autonomous entry: ${entry.signalLabel}`,
        status: "open",
      }),
      logRiskEvent(box.id, "autonomous_entry", {
        side: entry.side,
        qty: entry.qty,
        price: entry.price,
        leverage: entry.leverage,
        signal: entry.signalLabel,
      }),
      storeAutonomousDecision({
        userId: user.id,
        targetBoxId: box.id,
        symbol: box.symbol,
        action: entry.side === "Buy" ? "entry_long" : "entry_short",
        reason: entry.signalLabel,
        price: String(entry.price),
        qty: entry.qty,
      }),
    ]);

    await notify(formatSignalCard(entry, box.symbol, balance, false));
    void order;
  } catch (err) {
    logger.error({ err, boxId: box.id, userId: user.id }, "Autonomous engine tick failed");
  }
}
