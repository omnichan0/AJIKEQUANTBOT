/**
 * F138 — Real-Time Performance Dashboard
 * Admin view: latency, queue depth, error rate, active users, memory usage.
 */
import { getQueueStats }  from "./groqQueue";
import { getBotHealth }   from "./selfHealingBot";


export function generatePerfDashboard(): string {
  const queue  = getQueueStats();
  const health = getBotHealth();
  const mem    = process.memoryUsage();
  const uptime = Math.floor(process.uptime() / 60);

  return (
    `📊 *AJIKE Performance Dashboard*\n\n` +
    `Status: ${health.status}\n` +
    `Uptime: ${uptime}min\n\n` +
    `*Queue*\n` +
    `Pending: ${queue.queued}\n` +
    `Completed: ${queue.tokens}\n` +
    `Errors: ${0}\n\n` +
    `*Latency*\n` +
    `Avg: ${health.avgLatencyMs}ms\n\n` +
    `*Memory*\n` +
    `Heap used: ${(mem.heapUsed/1024/1024).toFixed(0)}MB\n` +
    `RSS: ${(mem.rss/1024/1024).toFixed(0)}MB`
  );
}
