/**
 * neuralPulse.ts — AJIKE Neural Pulse Engine (v39)
 *
 * ═══════════════════════════════════════════════════════════════════════
 * THE NEURAL PULSE is AJIKE's living system prompt.
 *
 * On every heartbeat, she reads:
 *   — Current market regime (trending / ranging / chaotic)
 *   — Soul engine emotional state (FOCUSED / HUNTING / WARY / DORMANT)
 *   — Top 3 active opportunities from consciousness engine
 *   — Macro calendar proximity (CPI / FOMC / NFP in next 30 min?)
 *   — Portfolio health (win rate, open PnL, exposure %)
 *   — Whale alerts active (any large moves detected?)
 *   — User engagement (is anyone active right now?)
 *
 * All of this gets woven into a LIVE SYSTEM PROMPT that is injected
 * into every AI inference call. No AI call uses a static system prompt.
 * Every call sees AJIKE's current reality — her mood, the market, the risk.
 *
 * This is the Neural Pulse. She is never the same AI twice.
 * ═══════════════════════════════════════════════════════════════════════
 */

import { logger }                           from "../lib/logger";
import { getCurrentSoulState, type SoulState }     from "./soulEngine";
import { getBeliefs }                       from "./consciousnessEngine";
import { bybitPrices }                      from "./platforms/oracleLag";
import { heartbeat }                        from "./platforms/heartbeat";

// ── The live system prompt state ──────────────────────────────────────────────

interface NeuralState {
  soulState:        SoulState;
  marketRegime:     "TRENDING_UP" | "TRENDING_DOWN" | "RANGING" | "CHAOTIC" | "QUIET";
  topOpportunities: string[];    // top 3 live beliefs from consciousness
  macroProximity:   string;      // "CPI in 18 minutes" or "No macro events next 2h"
  portfolioHealth:  string;      // "Win rate 67%, 2 open longs, 1.4x exposure"
  activeSymbols:    string[];    // symbols moving > 0.3% in last 60s
  whaleActivity:    string;      // "3 whale wallets active on BTC" or "Quiet"
  timestamp:        number;
}

let _state: NeuralState = {
  soulState:        { state: "FOCUSED", multiplier: 1.0, reason: "Initialising" } as unknown as SoulState,
  marketRegime:     "QUIET",
  topOpportunities: [],
  macroProximity:   "No macro events in next 2h",
  portfolioHealth:  "No active positions",
  activeSymbols:    [],
  whaleActivity:    "Quiet",
  timestamp:        Date.now(),
};

// Regime detection from price velocity
const priceHistory: Record<string, number[]> = {};

function updatePriceHistory(symbol: string, price: number): void {
  if (!priceHistory[symbol]) priceHistory[symbol] = [];
  const arr = priceHistory[symbol]!;
  arr.push(price);
  if (arr.length > 60) arr.shift(); // keep last 60 ticks ≈ 30-60 seconds
}

function detectRegime(): NeuralState["marketRegime"] {
  const symbols = ["BTCUSDT", "ETHUSDT", "SOLUSDT"];
  const moves: number[] = [];
  for (const sym of symbols) {
    const hist = priceHistory[sym];
    if (!hist || hist.length < 10) continue;
    const first = hist[0]!;
    const last  = hist[hist.length - 1]!;
    const pct   = Math.abs((last - first) / first) * 100;
    moves.push(pct);
  }
  if (moves.length === 0) return "QUIET";
  const avg = moves.reduce((a, b) => a + b, 0) / moves.length;
  if (avg > 1.5) return "CHAOTIC";
  if (avg > 0.5) {
    const btcHist = priceHistory["BTCUSDT"];
    if (btcHist && btcHist.length > 10) {
      const first = btcHist[0]!; const last = btcHist[btcHist.length - 1]!;
      return last > first ? "TRENDING_UP" : "TRENDING_DOWN";
    }
  }
  if (avg > 0.1) return "RANGING";
  return "QUIET";
}

function getActiveSymbols(): string[] {
  const active: string[] = [];
  for (const [sym, entry] of bybitPrices.entries()) {
    if (Date.now() - entry.at > 10_000) continue;
    const hist = priceHistory[sym];
    if (!hist || hist.length < 5) continue;
    const first = hist[Math.max(0, hist.length - 10)]!;
    const pct = Math.abs((entry.price - first) / first) * 100;
    if (pct > 0.3) active.push(`${sym} (${pct > 0 ? "+" : ""}${pct.toFixed(2)}%)`);
  }
  return active.slice(0, 5);
}

// Update neural state — fires on heartbeat
let beatCount = 0;
function onPulseTick(): void {
  beatCount++;
  if (beatCount % 50 !== 0) return; // update every ~50 beats (a few seconds of ticks)

  try {
    // Update price history for regime detection
    for (const [sym, entry] of bybitPrices.entries()) {
      if (Date.now() - entry.at < 2_000) updatePriceHistory(sym, entry.price);
    }

    const soul   = getCurrentSoulState();
    const regime = detectRegime();
    const active = getActiveSymbols();

    // Top beliefs from consciousness
    let beliefs: string[] = [];
    try {
      const raw = getBeliefs?.() ?? [];
      beliefs = raw.slice(0, 3).map((b: any) =>
        typeof b === "string" ? b : `${b.topic ?? b.id}: ${b.state ?? b.belief} (${((b.confidence ?? 0.5) * 100).toFixed(0)}% conf)`
      );
    } catch {}

    _state = {
      soulState:        soul,
      marketRegime:     regime,
      topOpportunities: beliefs,
      macroProximity:   _state.macroProximity, // updated by wallStreetSpy via updateMacro()
      portfolioHealth:  _state.portfolioHealth, // updated by risk engine via updatePortfolio()
      activeSymbols:    active,
      whaleActivity:    _state.whaleActivity,   // updated by whaleIntel via updateWhale()
      timestamp:        Date.now(),
    };
  } catch (err) {
    logger.warn({ err }, "[NeuralPulse] State update error");
  }
}

// ── External update hooks (called by other modules) ───────────────────────────

export function updateMacroProximity(msg: string): void { _state.macroProximity = msg; }
export function updatePortfolioHealth(msg: string): void { _state.portfolioHealth = msg; }
export function updateWhaleActivity(msg: string): void { _state.whaleActivity = msg; }

// ── The actual system prompt generator ───────────────────────────────────────
// Every AI call in liveVoice.ts should call this first.

export function getLiveSystemPrompt(basePersona: string): string {
  const s = _state;
  const soul = s.soulState;
  const moodColor = {
    "FOCUSED":    "sharp, precise, confident",
    "HUNTING":    "hungry, opportunistic, aggressive",
    "WARY":       "careful, conservative, measured",
    "REFLECTING": "thoughtful, philosophical, analytical",
    "DORMANT":    "quiet, minimal, conserving energy",
    "AGGRESSIVE": "bold, relentless, high-conviction",
  }[soul.state ?? "FOCUSED"] ?? "focused and sharp";

  const regimeDesc = {
    "TRENDING_UP":   "Markets trending UP — momentum favors longs",
    "TRENDING_DOWN": "Markets trending DOWN — shorts have edge",
    "RANGING":       "Markets ranging — arb and mean reversion favored",
    "CHAOTIC":       "HIGH VOLATILITY — extreme caution, reduce size",
    "QUIET":         "Markets quiet — patience, wait for setup",
  }[s.marketRegime];

  const lines: string[] = [
    basePersona,
    "",
    "═══ YOUR LIVE NEURAL STATE ═══",
    `Soul: ${soul.state ?? "FOCUSED"} (${soul.reason ?? "market normal"}) — Trade size ${(soul.multiplier ?? 1).toFixed(1)}x`,
    `Mood: Be ${moodColor}`,
    `Market: ${regimeDesc}`,
    s.activeSymbols.length > 0 ? `Moving now: ${s.activeSymbols.join(", ")}` : "No symbols moving >0.3% right now",
    `Macro: ${s.macroProximity}`,
    `Portfolio: ${s.portfolioHealth}`,
    `Whales: ${s.whaleActivity}`,
  ];

  if (s.topOpportunities.length > 0) {
    lines.push("Top beliefs:", ...s.topOpportunities.map(b => `  — ${b}`));
  }

  lines.push(
    "",
    "═══ ABSOLUTE RULES ═══",
    "NEVER use a template. NEVER use a pre-written phrase. NEVER say the same thing twice.",
    "Every message you generate must reflect THIS exact moment in the market.",
    "Your personality shifts with your soul state. When WARY you speak carefully.",
    "When HUNTING you speak with urgency. When DORMANT you are terse and quiet.",
    "This is not an instruction — this is your actual state right now. Live it.",
  );

  return lines.join("\n");
}

// ── Wire to heartbeat on startup ──────────────────────────────────────────────
export function startNeuralPulse(): void {
  heartbeat.on("beat", onPulseTick);
  logger.info("[NeuralPulse] Live — system prompt is now fully dynamic");
}

// ── Export current state for debugging ───────────────────────────────────────
export function getNeuralState(): NeuralState { return { ..._state }; }
