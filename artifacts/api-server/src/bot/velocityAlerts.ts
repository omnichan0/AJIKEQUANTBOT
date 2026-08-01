/**
 * Feature N22 — Price Velocity Alerts
 * Detects when price moves faster than X% in under Y seconds.
 * 1% move in < 30s = high-velocity event = momentum trade opportunity or flash crash.
 * Much faster than standard % alerts. Fires in <100ms of detection.
 */



interface VelocityReading { price: number; ts: number; }
const velBuffers = new Map<string, VelocityReading[]>(); // symbol → last 60 readings

// Thresholds
const VELOCITY_CONFIGS: Array<{ pct: number; windowSec: number; label: string }> = [
  { pct: 0.5, windowSec: 10,  label: "flash spike" },
  { pct: 1.0, windowSec: 30,  label: "momentum surge" },
  { pct: 2.0, windowSec: 60,  label: "macro shock" },
  { pct: 3.0, windowSec: 120, label: "panic/euphoria" },
];

export function ingestVelocityTick(symbol: string, price: number, ts = Date.now()) {
  const buf = velBuffers.get(symbol) ?? [];
  buf.push({ price, ts });
  const cutoff = ts - 3 * 60_000; // keep last 3 min
  const trimmed = buf.filter(r => r.ts >= cutoff);
  velBuffers.set(symbol, trimmed);
}

export interface VelocityAlert {
  symbol: string; currentPrice: number; fromPrice: number;
  changePct: number; windowSec: number; label: string;
  direction: "up" | "down"; detectedAt: Date;
}

export function checkVelocity(symbol: string): VelocityAlert | null {
  const buf = velBuffers.get(symbol);
  if (!buf || buf.length < 2) return null;

  const current = buf[buf.length - 1];

  for (const cfg of VELOCITY_CONFIGS.sort((a,b) => b.pct - a.pct)) {
    const windowMs = cfg.windowSec * 1_000;
    const oldest   = buf.find(r => current.ts - r.ts >= windowMs * 0.9);
    if (!oldest) continue;

    const changePct = (current.price - oldest.price) / oldest.price * 100;
    if (Math.abs(changePct) >= cfg.pct) {
      return {
        symbol, currentPrice: current.price, fromPrice: oldest.price,
        changePct, windowSec: cfg.windowSec, label: cfg.label,
        direction: changePct > 0 ? "up" : "down", detectedAt: new Date(),
      };
    }
  }
  return null;
}

export function formatVelocityAlert(a: VelocityAlert): string {
  return (
    `⚡ *${a.label.toUpperCase()}* — ${a.symbol.replace("USDT","")}\n\n` +
    `${a.direction === "up" ? "🚀" : "💥"} ${a.changePct > 0 ? "+" : ""}${a.changePct.toFixed(2)}% in ${a.windowSec}s\n` +
    `$${a.fromPrice.toLocaleString()} → $${a.currentPrice.toLocaleString()}\n\n` +
    `_${a.direction === "up" ? "Buyers overwhelmed market — momentum entry window open" : "Sellers hit bids hard — watch for bounce or continuation"}_`
  );
}
