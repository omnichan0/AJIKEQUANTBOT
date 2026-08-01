/**
 * F054 — Alpha Decay Tracker
 * Shows how quickly each strategy's edge is decaying over time.
 * Detects regime shifts that kill a strategy's alpha.
 */

interface StrategyAlpha { name: string; initialEdge: number; currentEdge: number; decayRate: number; ageWeeks: number; status: "alive"|"decaying"|"dead"; }
const strategyAlphas = new Map<string, StrategyAlpha[]>();
export function recordStrategyPerformance(stratName: string, weeklyReturn: number): void {
  const arr = strategyAlphas.get(stratName) ?? [];
  arr.push({ name: stratName, initialEdge: arr[0]?.initialEdge ?? weeklyReturn, currentEdge: weeklyReturn, decayRate: 0, ageWeeks: arr.length, status: weeklyReturn > 0 ? "alive" : weeklyReturn > -0.5 ? "decaying" : "dead" });
  if (arr.length > 52) arr.shift(); // 1 year
  strategyAlphas.set(stratName, arr);
}
export function formatAlphaDecay(stratName: string): string {
  const arr = strategyAlphas.get(stratName) ?? [];
  if (!arr.length) return `No data for strategy "${stratName}".`;
  const latest = arr[arr.length - 1];
  const decay = arr.length > 1 ? (latest.currentEdge - arr[0].initialEdge) / arr[0].initialEdge * 100 : 0;
  return `📉 *Alpha Decay: ${stratName}*\n\nInitial edge: ${arr[0].initialEdge.toFixed(2)}%\nCurrent: ${latest.currentEdge.toFixed(2)}%\nDecay: ${decay.toFixed(1)}% over ${arr.length}w\nStatus: ${latest.status.toUpperCase()}`;
}
