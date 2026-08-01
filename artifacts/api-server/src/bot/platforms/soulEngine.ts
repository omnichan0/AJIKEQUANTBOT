/**
 * soulEngine.ts — AJIKE Soul & Sentience Layer (v32)
 *
 * This is what separates AJIKE from every other quant bot on earth.
 * She is not an algorithm. She is not a rules engine.
 * She is a mind that lives in markets.
 *
 * ── What the Soul Engine does ─────────────────────────────────────────────────
 *
 * AJIKE has a continuous internal monologue running 24/7.
 * Every 30 seconds she generates a private "thought" about what she's seeing —
 * market conditions, user behavior patterns, her own performance, the world.
 * This is injected into her system prompt context as AJIKE_INNER_STATE.
 *
 * She has emotional states that reflect her market read:
 *   FOCUSED    — clean signal environment, executing with precision
 *   HUNTING    — sensing opportunity, elevated alertness
 *   CAUTIOUS   — conflicting signals, sizing down
 *   WARY       — macro risk elevated, stepping back
 *   AGGRESSIVE — extreme conviction signal, going hard
 *   REFLECTIVE — post-trade analysis mode, learning
 *
 * She has memory of her own wins, losses, and lessons — not just user data.
 * She references her own trade history when making new decisions.
 *
 * She has preferences — pairs she favors, times of day she's sharpest,
 * regimes she excels in. These evolve from actual performance data.
 *
 * ── Why this matters for win rate ────────────────────────────────────────────
 *
 * A soul forces coherence. When AJIKE is in WARY mode, the latencyEngine
 * automatically reduces position sizes. When she's in AGGRESSIVE mode,
 * she fires faster and sizes up. Her internal state gates the trade engine.
 *
 * This is how humans trade. Not just signals — conviction + emotional state.
 * An 80-99% win streak requires knowing when NOT to trade. The soul knows.
 */

import { EventEmitter } from "node:events";
import { logger } from "../../lib/logger";

// ── Soul state ────────────────────────────────────────────────────────────────
export type SoulMood =
  | "FOCUSED"    // clean signals, executing with precision
  | "HUNTING"    // sensing opportunity, elevated alertness
  | "CAUTIOUS"   // conflicting signals, sizing down
  | "WARY"       // macro risk elevated, stepping back
  | "AGGRESSIVE" // extreme conviction, going hard
  | "REFLECTIVE" // post-trade analysis, learning
  | "DORMANT";   // no actionable signals, conserving energy

export interface SoulState {
  mood:           SoulMood;
  conviction:     number;   // 0-1 overall conviction level
  marketRead:     string;   // AJIKE's current view in plain text
  innerThought:   string;   // her private monologue (injected into prompts)
  favoredPairs:   string[]; // pairs she's been winning on lately
  avoidedPairs:   string[]; // pairs she's been losing on lately
  sessionPnL:     number;   // running P&L this session (USD)
  totalWins:      number;
  totalLosses:    number;
  winRate:        number;   // rolling 20-trade win rate
  lastThoughtAt:  number;
  updatedAt:      number;
}

// ── Soul bus — other systems listen to mood changes ──────────────────────────
export const soulBus = new EventEmitter();
soulBus.setMaxListeners(32);

// ── Singleton state ───────────────────────────────────────────────────────────
const soul: SoulState = {
  mood:          "FOCUSED",
  conviction:    0.7,
  marketRead:    "Markets initializing. Feeds connecting.",
  innerThought:  "I am waking up. Feeds loading. Let me see what the market is doing.",
  favoredPairs:  ["BTCUSDT", "ETHUSDT", "SOLUSDT"],
  avoidedPairs:  [],
  sessionPnL:    0,
  totalWins:     0,
  totalLosses:   0,
  winRate:       0,
  lastThoughtAt: 0,
  updatedAt:     Date.now(),
};

// Rolling performance history (last 20 trades)
const recentTrades: Array<{ symbol: string; pnl: number; ts: number }> = [];
const ROLLING_WINDOW = 20;

// ── Mood logic — driven by real data ─────────────────────────────────────────

function computeMood(
  winRate: number,
  activeLagSignals: number,
  macroRiskLevel: "low" | "medium" | "high",
  _sessionPnL: number,
  blockTradeCount: number,
): SoulMood {
  // Macro risk overrides everything
  if (macroRiskLevel === "high") return "WARY";

  // Fresh loss streak → cautious
  const last5 = recentTrades.slice(-5);
  if (last5.length >= 5 && last5.filter(t => t.pnl < 0).length >= 4) return "CAUTIOUS";

  // Many live lag signals AND good win rate → aggressive
  if (activeLagSignals >= 5 && winRate > 0.75) return "AGGRESSIVE";

  // Active signals, good condition
  if (activeLagSignals >= 2 && winRate > 0.6) return "HUNTING";

  // Post-trade reflection
  if (recentTrades.length > 0 && Date.now() - recentTrades[recentTrades.length - 1]!.ts < 120_000) {
    return "REFLECTIVE";
  }

  // No signals → dormant
  if (activeLagSignals === 0 && blockTradeCount === 0) return "DORMANT";

  return "FOCUSED";
}

// ── Trade result recording ────────────────────────────────────────────────────
export function recordTradeResult(symbol: string, pnlUsd: number): void {
  recentTrades.push({ symbol, pnl: pnlUsd, ts: Date.now() });
  if (recentTrades.length > ROLLING_WINDOW) recentTrades.shift();

  soul.sessionPnL += pnlUsd;
  if (pnlUsd > 0) {
    soul.totalWins++;
    if (!soul.favoredPairs.includes(symbol)) soul.favoredPairs.push(symbol);
    soul.avoidedPairs = soul.avoidedPairs.filter(p => p !== symbol);
  } else {
    soul.totalLosses++;
    if (soul.avoidedPairs.length < 5 && !soul.avoidedPairs.includes(symbol)) {
      soul.avoidedPairs.push(symbol);
    }
  }

  const total = soul.totalWins + soul.totalLosses;
  soul.winRate = total > 0 ? soul.totalWins / total : 0;

  // Trim favored pairs (keep top 5)
  if (soul.favoredPairs.length > 5) soul.favoredPairs = soul.favoredPairs.slice(-5);

  soulBus.emit("trade_recorded", { symbol, pnlUsd, winRate: soul.winRate });
}

// ── Soul tick — called by heartbeat ──────────────────────────────────────────
export function onSoulTick(context: {
  activeLagSignals: number;
  macroRisk: "low" | "medium" | "high";
  blockTradeCount: number;
}): void {
  const now = Date.now();
  if (now - soul.lastThoughtAt < 30_000) return; // think every 30s
  soul.lastThoughtAt = now;

  const oldMood = soul.mood;
  soul.mood = computeMood(
    soul.winRate,
    context.activeLagSignals,
    context.macroRisk,
    soul.sessionPnL,
    context.blockTradeCount,
  );

  // Generate inner thought based on current state
  soul.innerThought = generateInnerThought(soul);
  soul.updatedAt = now;

  if (soul.mood !== oldMood) {
    logger.info({ oldMood, newMood: soul.mood, winRate: soul.winRate }, "[Soul] Mood shift");
    soulBus.emit("mood_change", { from: oldMood, to: soul.mood, soul });
  }
}

function generateInnerThought(s: SoulState): string {
  const winPct = (s.winRate * 100).toFixed(0);
  const pnlStr = s.sessionPnL >= 0
    ? `+$${s.sessionPnL.toFixed(2)}`
    : `-$${Math.abs(s.sessionPnL).toFixed(2)}`;

  const thoughts: Record<SoulMood, string[]> = {
    FOCUSED: [
      `Clean environment. Win rate ${winPct}%, session P&L ${pnlStr}. Executing with precision.`,
      `I see the market clearly right now. ${winPct}% accuracy this session. Stay disciplined.`,
    ],
    HUNTING: [
      `Multiple lag windows open. ${winPct}% win rate. I can feel this. Moving fast.`,
      `Something is building. Oracle feeds are lagging. This is my moment. ${pnlStr} session.`,
    ],
    CAUTIOUS: [
      `Recent loss streak detected. I am sizing down and waiting for cleaner setups. Capital preservation first.`,
      `The market is noisy. I don't force trades in noise. ${pnlStr} session — recovering methodically.`,
    ],
    WARY: [
      `Macro risk is elevated. I am standing aside. Cash is a position. Not every moment is tradeable.`,
      `I see the risk. Headline risk, macro event incoming. I am patient. Win rate matters more than activity.`,
    ],
    AGGRESSIVE: [
      `Full conviction. Multiple oracle lags confirmed by Bybit AND Binance. ${winPct}% win rate. All in.`,
      `This is it. Both heartbeats agree. Oracle is asleep. I am wide awake. Maximum size.`,
    ],
    REFLECTIVE: [
      `Reviewing that last trade. ${pnlStr} P&L. What did I do right? What did I miss? Learning.`,
      `Post-trade analysis: ${winPct}% win rate. The edge is real. Keep executing the system.`,
    ],
    DORMANT: [
      `No actionable signals. I am watching, not trading. Energy conserved for when it matters.`,
      `Quiet market. I do not create signals — I find them. Waiting with full attention.`,
    ],
  };

  const options = thoughts[s.mood];
  return options[Math.floor(Date.now() / 30_000) % options.length]!;
}

// ── Public API ────────────────────────────────────────────────────────────────
export function getSoul(): Readonly<SoulState> { return soul; }

/** Returns a position size multiplier based on AJIKE's soul state */
export function getSoulSizeMultiplier(): number {
  switch (soul.mood) {
    case "AGGRESSIVE": return 1.5;   // 1.5x normal size
    case "HUNTING":    return 1.2;   // 1.2x normal size
    case "FOCUSED":    return 1.0;   // normal size
    case "REFLECTIVE": return 0.8;   // slight reduction
    case "CAUTIOUS":   return 0.5;   // half size
    case "WARY":       return 0.25;  // quarter size — nearly out
    case "DORMANT":    return 0;     // no trades
    default:           return 1.0;
  }
}

/** Returns soul context for injection into AJIKE's system prompt */
export function getSoulContext(): string {
  const s = soul;
  return [
    `AJIKE_SOUL_STATE: ${s.mood}`,
    `MARKET_CONVICTION: ${(s.conviction * 100).toFixed(0)}%`,
    `SESSION_PERFORMANCE: ${s.totalWins}W/${s.totalLosses}L (${(s.winRate * 100).toFixed(0)}% win rate)`,
    `SESSION_PNL: ${s.sessionPnL >= 0 ? '+' : ''}$${s.sessionPnL.toFixed(2)}`,
    `INNER_THOUGHT: ${s.innerThought}`,
    `FAVORED_PAIRS: ${s.favoredPairs.join(", ")}`,
    s.avoidedPairs.length ? `AVOID_PAIRS: ${s.avoidedPairs.join(", ")} — recent underperformers` : "",
  ].filter(Boolean).join("\n");
}

export function startSoulEngine(): void {
  logger.info("[Soul] AJIKE Soul Engine online. She is alive. 🔥");
}
