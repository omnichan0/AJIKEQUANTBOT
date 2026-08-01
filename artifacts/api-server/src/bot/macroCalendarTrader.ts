/**
 * F006 — Macro Calendar Auto-Trader
 * Fed meetings, CPI, jobs data. Pre-positions 30min before, exits after spike.
 * Covers: FOMC, CPI, NFP, PPI, GDP, PCE for USD markets.
 * All assets react — not just BTC.
 */
import { groqChat } from "./groqQueue";


interface MacroEvent { name: string; date: Date; impact: "high" | "medium" | "low"; expectedMove: number; prePositionMinutes: number; assets: string[]; }

let macroCalendar: MacroEvent[] = [];

export async function fetchMacroCalendar(): Promise<MacroEvent[]> {
  try {
    // ForexFactory-style free RSS (tradingeconomics alternative)
    const r = await fetch("https://nfs.faireconomy.media/ff_calendar_thisweek.json", { signal: AbortSignal.timeout(6000) });
    const d = await r.json() as any[];
    macroCalendar = (d ?? []).filter((e: any) => e.impact === "High").map((e: any): MacroEvent => ({
      name: e.title ?? e.name ?? "Economic Event",
      date: new Date(e.date ?? Date.now()),
      impact: e.impact?.toLowerCase() as MacroEvent["impact"] ?? "medium",
      expectedMove: 1.5,
      prePositionMinutes: 30,
      assets: ["BTCUSDT","ETHUSDT","XRPUSDT","BNBUSDT","SOLUSDT"],
    }));
    return macroCalendar;
  } catch { return []; }
}

export function getUpcomingEvents(withinMinutes: number): MacroEvent[] {
  const now = Date.now();
  return macroCalendar.filter(e => {
    const diff = e.date.getTime() - now;
    return diff > 0 && diff <= withinMinutes * 60000;
  });
}

export async function buildMacroTradeSignal(event: MacroEvent): Promise<string> {
  const raw = await groqChat([
    { role: "system", content: "You are a macro trader. Give pre-event positioning strategy for crypto." },
    { role: "user", content: `Event in 30min: ${event.name}. High impact. What's the optimal crypto positioning? Give specific entry, target, stop for BTC and ETH.` }
  ], { maxTokens: 800, priority: 1 });
  return `📅 *Macro Event Alert: ${event.name}*\n\nIn 30 minutes — ${event.impact.toUpperCase()} IMPACT\n\n${raw}`;
}
