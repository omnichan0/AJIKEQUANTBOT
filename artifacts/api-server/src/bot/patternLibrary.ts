/**
 * Feature 13 — Pattern Library
 * AJIKE builds a personal library of market patterns she's observed.
 * When she detects a repeat, cross-references last 5 occurrences and shows expected outcome.
 */


import { invokeWithFallback } from "./ai/persona";
import { SystemMessage, HumanMessage } from "./ai/persona";


const patternCache = new Map<string, Array<{ description: string; outcome: "profit" | "loss"; pnl: number; date: Date }>>();

export async function classifyPattern(priceAction: { symbol: string; rsi: number; trend: string; volumeSpike: boolean; nearLevel: string }): Promise<string> {
  const prompt = `Name this price action pattern in 3-5 words. Symbol: ${priceAction.symbol}, RSI: ${priceAction.rsi}, Trend: ${priceAction.trend}, Volume spike: ${priceAction.volumeSpike}, Near: ${priceAction.nearLevel}. Return ONLY the pattern name.`;
  try {
    return await invokeWithFallback([
      new SystemMessage("You are a technical analyst naming price patterns."),
      new HumanMessage(prompt),
    ], { model: "llama-3.3-70b-versatile", maxTokens: 30 });
  } catch { return "unknown_pattern"; }
}

export function recordPatternOutcome(patternName: string, pnl: number) {
  const arr = patternCache.get(patternName) ?? [];
  arr.push({ description: patternName, outcome: pnl > 0 ? "profit" : "loss", pnl, date: new Date() });
  patternCache.set(patternName, arr); // no ceiling — unlimited pattern history
}

export function lookupPattern(patternName: string): string {
  const history = patternCache.get(patternName);
  if (!history || history.length < 3) return "Not enough history for this pattern yet.";
  const wins = history.filter(h => h.outcome === "profit").length;
  const avgPnl = history.reduce((s, h) => s + h.pnl, 0) / history.length;
  return `📚 Pattern: *${patternName}*\nSeen ${history.length}x · Win: ${((wins/history.length)*100).toFixed(0)}% · Avg P&L: ${avgPnl > 0 ? "+" : ""}${avgPnl.toFixed(2)}%\nLast: ${history[history.length-1].date.toDateString()}`;
}

export function getAllPatterns(): string[] { return [...patternCache.keys()]; }
