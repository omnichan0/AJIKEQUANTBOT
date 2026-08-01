/**
 * Feature 5 — Self-Profiling Scheduler
 * Measures every bot function's execution time.
 * Anything >200ms gets flagged and AJIKE rewrites it leaner.
 */
import { invokeWithFallback } from "./ai/persona";
import { SystemMessage, HumanMessage } from "./ai/persona";
import { logger } from "../lib/logger";


const timings = new Map<string, number[]>();

export function profileStart(label: string): () => void {
  const start = performance.now();
  return () => {
    const ms = performance.now() - start;
    const arr = timings.get(label) ?? [];
    arr.push(ms);
    if (arr.length > 100) arr.shift();
    timings.set(label, arr);
    if (ms > 200) logger.warn({ label, ms: ms.toFixed(0) }, "[profiler] Slow function detected");
  };
}

export async function analyzeSlowFunctions(notifyAdmin: (msg: string) => Promise<void>): Promise<void> {
  const slow: Array<{ label: string; avgMs: number }> = [];
  for (const [label, times] of timings.entries()) {
    const avg = times.reduce((a, b) => a + b, 0) / times.length;
    if (avg > 200) slow.push({ label, avgMs: avg });
  }
  if (!slow.length) return;

  const report = slow.sort((a, b) => b.avgMs - a.avgMs).slice(0, 5)
    .map(s => `${s.label}: ${s.avgMs.toFixed(0)}ms avg`).join("\n");

  const fix = await invokeWithFallback([
    new SystemMessage("You are a performance engineer optimising an AI trading bot."),
    new HumanMessage(`These functions are too slow (>200ms average):\n${report}\nSuggest specific optimisations for each. Be concrete — caching, lazy loading, parallelism, early returns.`),
  ], { model: "llama-3.3-70b-versatile", maxTokens: 500 });

  await notifyAdmin(`⚡ *Self-Profiling Report*\n\n*Slow functions:*\n${report}\n\n*AJIKE's Fix Plan:*\n${fix}`);
}

export function getTimings(): Map<string, number[]> { return timings; }
