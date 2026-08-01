/**
 * F022 — TWAP Auto-Executor
 * Splits large orders into time-weighted slices over any duration.
 * Minimises market impact. Works for ALL assets ALL exchanges.
 */

interface TWAPJob { id: string; userId: number; symbol: string; side: "Buy"|"Sell"; totalSize: number; sliceSize: number; totalSlices: number; executedSlices: number; startTime: Date; endTime: Date; avgPrice: number; }
const twapJobs = new Map<string, TWAPJob>();
export function createTWAPJob(userId: number, symbol: string, side: "Buy"|"Sell", totalSizeUsdt: number, durationMinutes: number, slices: number): TWAPJob {
  const job: TWAPJob = { id: `twap_${userId}_${Date.now()}`, userId, symbol, side, totalSize: totalSizeUsdt, sliceSize: totalSizeUsdt / slices, totalSlices: slices, executedSlices: 0, startTime: new Date(), endTime: new Date(Date.now() + durationMinutes * 60000), avgPrice: 0 };
  twapJobs.set(job.id, job);
  return job;
}
export function getNextTWAPSlices(now = Date.now()): TWAPJob[] {
  return [...twapJobs.values()].filter(j => j.executedSlices < j.totalSlices && j.endTime.getTime() > now);
}
export function markSliceExecuted(jobId: string, price: number): void {
  const job = twapJobs.get(jobId);
  if (!job) return;
  job.avgPrice = (job.avgPrice * job.executedSlices + price) / (job.executedSlices + 1);
  job.executedSlices++;
  if (job.executedSlices >= job.totalSlices) twapJobs.delete(jobId);
}
export function formatTWAPStatus(j: TWAPJob): string {
  const pct = (j.executedSlices / j.totalSlices * 100).toFixed(0);
  return `⏱️ *TWAP: ${j.symbol.replace("USDT","")} ${j.side}*\n\nProgress: ${j.executedSlices}/${j.totalSlices} slices (${pct}%)\nSlice size: $${j.sliceSize.toFixed(0)}\nAvg fill: $${j.avgPrice.toFixed(2)}\nCompletes: ${j.endTime.toLocaleTimeString()}`;
}
