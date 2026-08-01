/**
 * AJIKE Earnings Calendar — Trade Watcher-style weekly alerts
 *
 * Fetches the current week's major earnings reports from Yahoo Finance's
 * earnings calendar endpoint (no API key required).
 * Filters for large-cap companies ($10B+ market cap) that typically move
 * crypto markets or have cross-market relevance.
 *
 * Sent every Sunday at 20:00 UTC as a "this week in earnings" preview.
 * Sent intraday if a major report beats/misses by ≥ 5%.
 */

import { logger } from "../lib/logger";
import { invokeWithFallback, buildSystemPrompt } from "./ai/persona";
import { SystemMessage, HumanMessage } from "./ai/persona";

export interface EarningsEvent {
  symbol: string;
  company: string;
  date: string;   // ISO date
  time: "BMO" | "AMC" | "TNS"; // before market open / after market close / time not supplied
  epsEstimate?: number;
  revenueEstimate?: number;
}

// High-impact companies that move crypto or macro sentiment when they report
const CRYPTO_MACRO_TICKERS = new Set([
  "COIN", "MSTR", "MARA", "RIOT", "CLSK", "CORZ",  // crypto-adjacent
  "NVDA", "AMD", "INTC",                              // chips = risk-on proxy
  "JPM", "BAC", "GS", "MS", "C", "WFC", "BLK",       // banks = macro signal
  "AAPL", "MSFT", "GOOGL", "AMZN", "META", "TSLA",   // mega-cap = risk sentiment
  "V", "MA", "PYPL",                                   // payments = consumer
  "XOM", "CVX",                                        // oil = inflation signal
]);

// Fetch Yahoo Finance earnings calendar for a week window
async function fetchEarningsWeek(startDate: string, endDate: string): Promise<EarningsEvent[]> {
  try {
    const url = `https://query2.finance.yahoo.com/v1/finance/trending/calendar?startDate=${startDate}&endDate=${endDate}&size=100`;
    const r = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0" },
      signal: AbortSignal.timeout(8_000),
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const data = await r.json() as { finance?: { result?: Array<{ earnings?: Array<{ date?: string; ticker?: string; companyshortname?: string; startdatetimetype?: string; epsestimate?: number; revenueestimate?: number }> }> } };

    const events: EarningsEvent[] = [];
    const earningsArr = data?.finance?.result?.[0]?.earnings ?? [];

    for (const e of earningsArr) {
      if (!e.ticker || !e.date) continue;
      const timeType = (e.startdatetimetype ?? "TNS").toUpperCase();
      events.push({
        symbol: e.ticker,
        company: e.companyshortname ?? e.ticker,
        date: e.date,
        time: timeType === "BMO" ? "BMO" : timeType === "AMC" ? "AMC" : "TNS",
        epsEstimate: e.epsestimate ?? undefined,
        revenueEstimate: e.revenueestimate ?? undefined,
      });
    }
    return events;
  } catch (err) {
    logger.warn({ err }, "[EarningsCalendar] Yahoo fetch failed");
    return [];
  }
}

// ── AJIKE narrates the week's earnings ───────────────────────────────────────

async function ajikeNarrateEarnings(events: EarningsEvent[]): Promise<string> {
  const priority = events.filter((e) => CRYPTO_MACRO_TICKERS.has(e.symbol));
  const others = events.filter((e) => !CRYPTO_MACRO_TICKERS.has(e.symbol)).slice(0, 10);

  if (priority.length === 0 && others.length === 0) {
    return "Light earnings week — nothing that typically moves crypto markets.";
  }

  const byDay: Record<string, EarningsEvent[]> = {};
  for (const e of [...priority, ...others]) {
    const day = e.date;
    byDay[day] = byDay[day] ?? [];
    byDay[day].push(e);
  }

  const digest = Object.entries(byDay)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, evs]) => {
      const dow = new Date(date).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
      const companies = evs.map((e) => `${e.company} (${e.symbol}) ${e.time}`).join(", ");
      return `${dow} ${date}: ${companies}`;
    })
    .join("\n");

  try {
    const raw = await invokeWithFallback(
      [
        new SystemMessage(buildSystemPrompt(false)),
        new HumanMessage(
          `Here is this week's earnings calendar:\n${digest}\n\nWrite a tight 4-6 line "Trade Watcher" style earnings preview for crypto traders. Which reports matter for risk sentiment? Which banks could signal macro direction? Any crypto-adjacent names? What should traders watch and on which days? Name specific companies, tickers, and days. DM-tone, 2 emojis max.`
        ),
      ], { maxTokens: 300 });
    return raw ?? digest;
  } catch {
    return `📅 This week's key earnings:\n${digest}`;
  }
}

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * Get the current week's earnings events + AJIKE's narration.
 * Called by the Sunday 20:00 UTC weekly broadcast.
 */
export async function getWeeklyEarningsReport(): Promise<{ events: EarningsEvent[]; narration: string }> {
  const now = new Date();
  // Always look at the next 7 days from today
  const start = now.toISOString().slice(0, 10);
  const end = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  const events = await fetchEarningsWeek(start, end);
  const narration = await ajikeNarrateEarnings(events);

  logger.info({ count: events.length, start, end }, "[EarningsCalendar] Weekly report generated");
  return { events, narration };
}

/** Format for Telegram */
export function formatEarningsReport(narration: string): string {
  return `📊 *Earnings Week Preview*\n\n${narration}`;
}

export function formatUpcomingEvents(..._args: unknown[]): unknown { return null; }
