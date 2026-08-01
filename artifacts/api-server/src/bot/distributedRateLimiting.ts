/**
 * F145 — Distributed Rate Limiting
 * Per-user, per-IP, per-endpoint rate limits to prevent abuse.
 * In-memory for free tier; Redis-ready for scale.
 */

const buckets = new Map<string, { count: number; resetAt: number }>();
export function checkRateLimit(key: string, maxPerMinute = 30): boolean {
  const now  = Date.now();
  const bucket = buckets.get(key) ?? { count: 0, resetAt: now + 60_000 };
  if (now > bucket.resetAt) { bucket.count = 0; bucket.resetAt = now + 60_000; }
  bucket.count++;
  buckets.set(key, bucket);
  return bucket.count <= maxPerMinute;
}
export function getRateLimitStatus(key: string): { count: number; remaining: number; resetIn: number } {
  const b = buckets.get(key) ?? { count: 0, resetAt: Date.now() + 60_000 };
  return { count: b.count, remaining: Math.max(0, 30 - b.count), resetIn: Math.max(0, b.resetAt - Date.now()) };
}
