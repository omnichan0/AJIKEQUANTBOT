/**
 * F002 — Geomagnetic Storm Trading Signal
 * Solar activity KP-index above 5 correlates with increased market volatility.
 * Data: NOAA Space Weather API (free).
 */


interface KPReading { kp: number; severity: string; timestamp: Date; tradingSignal: string; }
let kpCache: KPReading | null = null;

export async function fetchKPIndex(): Promise<KPReading> {
  try {
    const r = await fetch("https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json", { signal: AbortSignal.timeout(5000) });
    const d = await r.json() as any[];
    const latest = d[d.length - 1];
    const kp = Number(latest?.[1] ?? 0);
    const severity = kp >= 7 ? "severe" : kp >= 5 ? "moderate" : kp >= 3 ? "minor" : "quiet";
    const tradingSignal = kp >= 5 ? "HIGH VOLATILITY EXPECTED — reduce position size, widen stops" : kp >= 3 ? "Elevated volatility possible — monitor closely" : "Geomagnetic conditions calm";
    kpCache = { kp, severity, timestamp: new Date(), tradingSignal };
  // ── Wire KP reading into consciousness neural field ──────────────────────────
  try {
    const { ingestSignal } = await import("./consciousnessEngine");
    const normalizedKp = Math.min(1, kp / 9); // KP goes 0-9
    ingestSignal("geomagnetic:kp_index", normalizedKp, "geomagnetic", 0.002); // slow decay
  } catch { /* best-effort */ }
  return kpCache;
  } catch {
    return { kp: 0, severity: "unknown", timestamp: new Date(), tradingSignal: "NOAA data unavailable" };
  }
}

export function getKPCache(): KPReading | null { return kpCache; }

export function formatKPAlert(r: KPReading): string {
  const icon = r.kp >= 7 ? "🌩️🌩️" : r.kp >= 5 ? "⚡" : r.kp >= 3 ? "🌤️" : "☀️";
  return `${icon} *Geomagnetic Storm Signal*\n\nKP-Index: *${r.kp}* (${r.severity})\n\n${r.tradingSignal}`;
}
