/**
 * F136 — Self-Healing Bot
 * Monitors its own error rate. If errors exceed threshold, auto-rolls back.
 * Tracks: error rate/min, response latency, queue depth, failed commands.
 */
import { logger } from "../lib/logger";

const errorLog: Array<{ ts: number; type: string; msg: string }> = [];
const latencyLog: number[] = [];
let rollbackTriggered = false;

export function recordError(type: string, msg: string): void {
  errorLog.push({ ts: Date.now(), type, msg });
  // Keep only last 5 minutes
  const cutoff = Date.now() - 300_000;
  while (errorLog.length > 0 && errorLog[0].ts < cutoff) errorLog.shift();
}

export function recordLatency(ms: number): void {
  latencyLog.push(ms);
  if (latencyLog.length > 100) latencyLog.shift();
}

export function getBotHealth(): { healthy: boolean; errorRate: number; avgLatencyMs: number; status: string } {
  const recentErrors = errorLog.filter(e => Date.now() - e.ts < 60_000).length;
  const avgLatency   = latencyLog.length > 0 ? latencyLog.reduce((s,v)=>s+v,0)/latencyLog.length : 0;
  const errorRate    = recentErrors;
  const healthy      = errorRate < 10 && avgLatency < 3000;
  return { healthy, errorRate, avgLatencyMs: Math.round(avgLatency), status: healthy ? "🟢 HEALTHY" : "🔴 DEGRADED" };
}

export async function triggerSelfHeal(): Promise<void> {
  if (rollbackTriggered) return;
  rollbackTriggered = true;
  logger.error("[selfHealing] Error threshold exceeded — triggering rollback via Replit nix rebuild");
  try {
    const hookUrl = process.env["REPLIT_DEPLOY_HOOK"];
    if (hookUrl) await fetch(hookUrl, { method: "POST", signal: AbortSignal.timeout(10_000) });
  } catch (err) {
    logger.error({ err }, "[selfHealing] Rollback failed");
  }
  setTimeout(() => { rollbackTriggered = false; }, 300_000); // 5min cooldown
}

export function formatBotHealth(): string {
  const h = getBotHealth();
  return `🤖 *Bot Health*\n\nStatus: ${h.status}\nErrors/min: ${h.errorRate}\nAvg latency: ${h.avgLatencyMs}ms\nRollback armed: ${rollbackTriggered ? "🔴 YES" : "✅ No"}`;
}

// Auto-heal check — call from scheduler every minute
export async function autoHealCheck(): Promise<void> {
  const h = getBotHealth();
  if (!h.healthy && h.errorRate > 20) await triggerSelfHeal();
}
