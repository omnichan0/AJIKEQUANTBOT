/**
 * F139 — Automated Load Testing
 * Every Sunday 3AM: simulates 500 concurrent users.
 * Fires alert if latency > 2s or error rate > 5%.
 */
import { logger } from "../lib/logger";

interface LoadTestResult { concurrentUsers: number; totalRequests: number; avgLatencyMs: number; errorRate: number; passed: boolean; runAt: Date; }
const loadTestHistory: LoadTestResult[] = [];

export async function runLoadTest(users = 100): Promise<LoadTestResult> {
  logger.info({ users }, "[loadTest] Starting load test");
  const results: number[] = [];
  let errors = 0;

  const promises = Array.from({ length: users }, async () => {
    const t = Date.now();
    try {
      const r = await fetch(`${process.env["REPLIT_DEV_URL"] ?? "http://localhost:3000"}/health`, { signal: AbortSignal.timeout(5000) });
      if (!r.ok) errors++;
      results.push(Date.now() - t);
    } catch { errors++; results.push(5000); }
  });

  await Promise.all(promises);
  const avg = results.length > 0 ? results.reduce((s,v)=>s+v,0)/results.length : 0;
  const errorRate = errors / users;
  const passed = avg < 2000 && errorRate < 0.05;

  const result: LoadTestResult = { concurrentUsers: users, totalRequests: users, avgLatencyMs: Math.round(avg), errorRate, passed, runAt: new Date() };
  loadTestHistory.push(result);
  logger.info({ ...result }, "[loadTest] Complete");
  return result;
}

export function formatLoadTestResult(r: LoadTestResult): string {
  return `⚡ *Load Test Result*\n\n${r.passed ? "✅ PASSED" : "❌ FAILED"}\n\nUsers: ${r.concurrentUsers}\nAvg latency: ${r.avgLatencyMs}ms\nError rate: ${(r.errorRate*100).toFixed(1)}%\nRan: ${r.runAt.toISOString()}`;
}
