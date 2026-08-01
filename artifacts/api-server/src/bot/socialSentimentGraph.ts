/**
 * Feature N05 — Social Sentiment Graph
 * Tracks sentiment trajectory over time, not just current score.
 * If sentiment went from -0.3 → +0.6 in 2 hours = explosive reversal forming.
 * Sends alert when trajectory delta exceeds ±0.4 in under 90 minutes.
 */


interface SentimentPoint { score: number; ts: number; sources: number; }

const sentimentHistory = new Map<string, SentimentPoint[]>(); // asset → history

export function recordSentimentPoint(asset: string, score: number, sources: number) {
  const arr = sentimentHistory.get(asset) ?? [];
  arr.push({ score, ts: Date.now(), sources });
  // Keep last 24 hours
  const cutoff = Date.now() - 24 * 3_600_000;
  const trimmed = arr.filter(p => p.ts > cutoff);
  sentimentHistory.set(asset, trimmed);
}

export interface SentimentShift {
  asset: string; fromScore: number; toScore: number;
  delta: number; windowMinutes: number; type: "bullish_reversal" | "bearish_reversal" | "spike" | "crash";
}

export function detectSentimentShifts(windowMinutes = 90): SentimentShift[] {
  const shifts: SentimentShift[] = [];
  const windowMs = windowMinutes * 60_000;

  for (const [asset, history] of sentimentHistory.entries()) {
    if (history.length < 3) continue;
    const now    = Date.now();
    const recent = history.filter(p => p.ts > now - windowMs);
    const older  = history.filter(p => p.ts <= now - windowMs && p.ts > now - windowMs * 2);
    if (!recent.length || !older.length) continue;

    const recentAvg = recent.reduce((s, p) => s + p.score, 0) / recent.length;
    const olderAvg  = older.reduce((s, p)  => s + p.score, 0) / older.length;
    const delta     = recentAvg - olderAvg;

    if (Math.abs(delta) < 0.4) continue;

    shifts.push({
      asset, fromScore: olderAvg, toScore: recentAvg, delta, windowMinutes,
      type: delta > 0.6 ? "bullish_reversal" : delta > 0.4 ? "spike" : delta < -0.6 ? "bearish_reversal" : "crash",
    });
  }
  return shifts.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
}

export function formatSentimentShift(s: SentimentShift): string {
  const icon = s.delta > 0 ? "🟢🚀" : "🔴💥";
  const type = s.type.replace("_", " ").toUpperCase();
  return (
    `${icon} *Sentiment ${type}* — ${s.asset}\n\n` +
    `${s.windowMinutes}min shift: ${s.fromScore.toFixed(2)} → ${s.toScore.toFixed(2)}\n` +
    `Delta: ${s.delta > 0 ? "+" : ""}${s.delta.toFixed(2)}\n\n` +
    `_${Math.abs(s.delta) > 0.6 ? "Extreme shift — high reversal probability" : "Significant shift — watch closely"}_`
  );
}
