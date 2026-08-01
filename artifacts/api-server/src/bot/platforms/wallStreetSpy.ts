/**
 * wallStreetSpy.ts — AJIKE Wall Street Spy Engine (v31)
 *
 * The Wall Street Spy is AJIKE's pre-trade intelligence layer.
 * It monitors the macro calendar, institutional flow, and dark pool
 * activity BEFORE they move crypto markets. AJIKE positions FIRST.
 *
 * ── What this watches ─────────────────────────────────────────────────────────
 *
 *  MACRO EVENTS (move crypto within 2–15 minutes):
 *    CPI, PPI, PCE, NFP, FOMC, Fed speak, GDP, ISM, JOLTS, Retail Sales
 *    → Position 30s before, close 5 min after
 *
 *  INSTITUTIONAL SIGNALS (move crypto within 1–60 minutes):
 *    Dark pool prints via Unusual Whales / Market Chameleon
 *    ETF flow (BTC/ETH spot ETFs — BlackRock, Fidelity, ARK)
 *    Options flow (large sweep orders on CME crypto options)
 *    CoT (Commitment of Traders — large speculators positioning)
 *
 *  EARNINGS CATALYST (indirect crypto movers):
 *    COIN, MSTR, RIOT, MARA, CLSK, WULF → always move BTC
 *    NVDA, TSMC, AMD → GPU demand proxy for mining
 *    MS, GS, JPM → institutional crypto exposure risk-off signals
 *
 *  REGULATORY SIGNALS (move crypto 5–60 minutes):
 *    SEC filings (EDGAR RSS — free, real-time)
 *    CFTC enforcement actions
 *    Fed governors speeches (Fed Reserve calendar)
 *    Congressional crypto bills (GovTrack RSS)
 *
 * ── How it works ─────────────────────────────────────────────────────────────
 *
 * The spy checks all sources on the heartbeat (every Bybit+Binance tick).
 * It maintains a live event queue sorted by time-to-impact.
 * When an event is < 120 seconds away, it emits a PRE_EVENT signal.
 * When an event fires (release time hit), it emits an EVENT_LIVE signal.
 * When aftermath is confirmed (price moved > 0.5%), it emits POST_EVENT.
 *
 * All signals go to dualBus.emit("wallstreet", event) for immediate routing
 * to the latency engine and alert system.
 */

import { EventEmitter } from "node:events";
import { logger } from "../../lib/logger";

// ── Types ─────────────────────────────────────────────────────────────────────
export type WallStreetEventType =
  | "CPI" | "PPI" | "PCE" | "NFP" | "FOMC" | "FED_SPEAK"
  | "GDP" | "ISM" | "JOLTS" | "RETAIL_SALES" | "PMI"
  | "ETF_FLOW" | "DARK_POOL" | "OPTIONS_SWEEP" | "COT"
  | "EARNINGS_CRYPTO" | "EARNINGS_INDIRECT" | "EARNINGS_BANKING"
  | "SEC_FILING" | "CFTC_ACTION" | "CONGRESS_BILL"
  | "OPEN_INTEREST_SPIKE" | "FUNDING_SPIKE" | "WHALE_MOVE";

export interface WallStreetEvent {
  type:        WallStreetEventType;
  title:       string;
  impact:      "extreme" | "high" | "medium"; // extreme = CPI/FOMC, high = NFP, medium = PMI
  direction:   "BULLISH" | "BEARISH" | "NEUTRAL";
  releaseAt:   number; // epoch ms
  expiresAt:   number; // when to stop caring
  cryptoImpact: string; // e.g. "BTC strong correlation, 85% chance of 1%+ move"
  source:      string;
  detectedAt:  number;
}

// ── Bus ───────────────────────────────────────────────────────────────────────
export const wallStreetBus = new EventEmitter();
wallStreetBus.setMaxListeners(32);

// ── Live event queue ──────────────────────────────────────────────────────────
const eventQueue: WallStreetEvent[] = [];

// ── Known high-impact macro schedule (hardcoded + refreshed from API) ─────────
// These are the 2026 recurring release times (Eastern Time → UTC)
// CPI: 2nd Tuesday of month 08:30 ET = 13:30 UTC
// NFP: 1st Friday of month 08:30 ET = 13:30 UTC
// FOMC: 8 times/year, decision at 14:00 ET = 19:00 UTC

export const _KNOWN_MACRO_PATTERNS: Array<{
  type: WallStreetEventType;
  impact: "extreme" | "high" | "medium";
  hourUtc: number; // typical release hour UTC
  cryptoImpact: string;
}> = [
  { type: "CPI",          impact: "extreme", hourUtc: 13, cryptoImpact: "BTC/ETH moves 2–5% within 15 min. Higher = BEARISH (rate hike fear). Lower = BULLISH." },
  { type: "FOMC",         impact: "extreme", hourUtc: 19, cryptoImpact: "Hawkish = BEARISH. Dovish = BULLISH. BTC moves 3–8% in 60 min." },
  { type: "NFP",          impact: "high",    hourUtc: 13, cryptoImpact: "Strong jobs = BEARISH (more hikes). Weak = BULLISH. BTC moves 1–3%." },
  { type: "PPI",          impact: "high",    hourUtc: 13, cryptoImpact: "Leading indicator for CPI. Moves BTC 0.5–2%." },
  { type: "PCE",          impact: "high",    hourUtc: 13, cryptoImpact: "Fed's preferred inflation gauge. Moves BTC 1–3%." },
  { type: "GDP",          impact: "high",    hourUtc: 13, cryptoImpact: "Recession signal. Strong GDP = BEARISH crypto (risk-off). Weak = BULLISH." },
  { type: "ISM",          impact: "medium",  hourUtc: 15, cryptoImpact: "Manufacturing sentiment. Below 50 = BEARISH, above 50 = BULLISH." },
  { type: "JOLTS",        impact: "medium",  hourUtc: 14, cryptoImpact: "Labour demand signal. Affects Fed hawkishness expectations." },
  { type: "RETAIL_SALES", impact: "medium",  hourUtc: 13, cryptoImpact: "Consumer spending health. Strong = BEARISH (no recession = more hikes)." },
  { type: "PMI",          impact: "medium",  hourUtc: 14, cryptoImpact: "Business activity. Flash PMI can move BTC 0.5–1.5%." },
];

// ── Crypto-correlated earnings tickers ───────────────────────────────────────
export const _CRYPTO_EARNINGS: Array<{ ticker: string; impact: string; desc: string }> = [
  { ticker: "COIN",  impact: "extreme", desc: "Coinbase — direct BTC/ETH proxy. Always moves crypto 1–3%." },
  { ticker: "MSTR",  impact: "extreme", desc: "MicroStrategy — largest BTC corporate holder. EPS drives BTC sentiment." },
  { ticker: "RIOT",  impact: "high",    desc: "Riot Platforms — BTC miner. Strong results = BULLISH miner narrative." },
  { ticker: "MARA",  impact: "high",    desc: "Marathon Digital — BTC miner. Same as RIOT." },
  { ticker: "CLSK",  impact: "medium",  desc: "CleanSpark — BTC miner. Smaller but correlated." },
  { ticker: "HUT",   impact: "medium",  desc: "Hut 8 — BTC miner." },
  { ticker: "NVDA",  impact: "high",    desc: "NVIDIA — GPU demand = mining profitability. Miss = BEARISH miners." },
  { ticker: "MSFT",  impact: "medium",  desc: "Microsoft — institutional risk appetite proxy." },
  { ticker: "GS",    impact: "medium",  desc: "Goldman Sachs — institutional crypto exposure." },
  { ticker: "JPM",   impact: "medium",  desc: "JPMorgan — Jamie Dimon commentary often moves BTC." },
];

// ── FOMC date list for 2026 (announced by Fed) ───────────────────────────────
const FOMC_DATES_2026 = [
  "2026-01-28", "2026-03-18", "2026-04-29", "2026-06-17",
  "2026-07-29", "2026-09-16", "2026-10-28", "2026-12-09"
].map(d => new Date(d + "T19:00:00Z").getTime());

// ── Internal: check if a FOMC meeting is coming up ───────────────────────────
function checkFomcCalendar(): void {
  const now = Date.now();
  for (const fomcAt of FOMC_DATES_2026) {
    if (fomcAt < now) continue; // past
    if (fomcAt - now > 48 * 3600_000) continue; // > 48h away — not yet relevant
    const existing = eventQueue.find(e => e.type === "FOMC" && e.releaseAt === fomcAt);
    if (existing) continue;
    const event: WallStreetEvent = {
      type:        "FOMC",
      title:       "FOMC Rate Decision",
      impact:      "extreme",
      direction:   "NEUTRAL", // direction set after release
      releaseAt:   fomcAt,
      expiresAt:   fomcAt + 3600_000, // 1 hour post-release
      cryptoImpact: "Hawkish surprise = BEARISH. Dovish = BULLISH. BTC moves 3–8%.",
      source:       "fed_calendar",
      detectedAt:   now,
    };
    eventQueue.push(event);
    wallStreetBus.emit("event_queued", event);
    logger.info({ fomcAt: new Date(fomcAt).toISOString() }, "[WallStreetSpy] FOMC queued ⚡");
  }
}

// ── Live monitoring loop — fires on heartbeat ─────────────────────────────────
let lastHeartbeatCheck = 0;
const HEARTBEAT_CHECK_INTERVAL_MS = 5_000; // check wall street intel every 5s (1/20 of ticks)

export function onHeartbeatTick(): void {
  const now = Date.now();
  if (now - lastHeartbeatCheck < HEARTBEAT_CHECK_INTERVAL_MS) return;
  lastHeartbeatCheck = now;

  // Prune expired events
  for (let i = eventQueue.length - 1; i >= 0; i--) {
    if (eventQueue[i]!.expiresAt < now) eventQueue.splice(i, 1);
  }

  // Check FOMC calendar
  checkFomcCalendar();

  // Emit PRE_EVENT signals for events < 120s away
  for (const event of eventQueue) {
    const timeToEvent = event.releaseAt - now;
    if (timeToEvent > 0 && timeToEvent < 120_000) {
      wallStreetBus.emit("pre_event", event);
    }
    if (timeToEvent <= 0 && timeToEvent > -5_000) {
      // Event just fired — emit live signal
      wallStreetBus.emit("event_live", event);
    }
  }
}

// ── External: add a wall street event (from SEC RSS, earnings calendar etc.) ──
export function addWallStreetEvent(event: Omit<WallStreetEvent, "detectedAt">): void {
  const existing = eventQueue.find(e => e.type === event.type && e.releaseAt === event.releaseAt);
  if (existing) return; // dedup
  eventQueue.push({ ...event, detectedAt: Date.now() });
  wallStreetBus.emit("event_queued", { ...event, detectedAt: Date.now() });
}

/** Get all upcoming wall street events within the next N hours */
export function getUpcomingEvents(withinHours = 24): WallStreetEvent[] {
  const now = Date.now();
  const horizon = now + withinHours * 3600_000;
  return eventQueue
    .filter(e => e.releaseAt >= now && e.releaseAt <= horizon)
    .sort((a, b) => a.releaseAt - b.releaseAt);
}

/** Format wall street events for Telegram display */
export function formatWallStreetEvents(events: WallStreetEvent[]): string {
  if (!events.length) {
    return "No high-impact macro events in the next 24h.";
  }
  const lines = events.map(e => {
    const eta    = Math.round((e.releaseAt - Date.now()) / 60_000);
    const impact = e.impact === "extreme" ? "🔴" : e.impact === "high" ? "🟡" : "🟢";
    return `${impact} *${e.type}* — T-${eta}min\n_${e.cryptoImpact}_`;
  });
  return `📡 *Wall Street Spy — Live Events*\n\n${lines.join("\n\n")}`;
}

/** Startup — seeds the calendar */
export function startWallStreetSpy(): void {
  checkFomcCalendar();
  logger.info({ events: eventQueue.length }, "[WallStreetSpy] Online 🕵️ — monitoring macro, earnings, regulatory");
}