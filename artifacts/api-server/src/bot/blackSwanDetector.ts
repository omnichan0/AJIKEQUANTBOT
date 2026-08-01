/**
 * F004 — AI Black Swan Detector
 * Flags 5-sigma events in real time: flash crashes, protocol hacks, depegs.
 * Sources: Rekt News RSS, AJIKE native feeds, price velocity, on-chain alerts.
 */




interface BlackSwanEvent { type: "flash_crash" | "protocol_hack" | "depeg" | "macro_shock" | "regulatory"; asset: string; severity: 1 | 2 | 3 | 4 | 5; description: string; detectedAt: Date; source: string; }

const priceLast5min = new Map<string, number[]>(); // symbol → last 300 prices (1/s)
const recentEvents: BlackSwanEvent[] = [];

export function ingestPriceTick(symbol: string, price: number): void {
  const arr = priceLast5min.get(symbol) ?? [];
  arr.push(price);
  if (arr.length > 300) arr.shift();
  priceLast5min.set(symbol, arr);
}

export function detectPriceBlackSwan(symbol: string): BlackSwanEvent | null {
  const prices = priceLast5min.get(symbol);
  if (!prices || prices.length < 60) return null;
  const mean  = prices.reduce((s, v) => s + v, 0) / prices.length;
  const std   = Math.sqrt(prices.reduce((s, v) => s + Math.pow(v - mean, 2), 0) / prices.length);
  const latest = prices[prices.length - 1];
  const zScore = std > 0 ? Math.abs(latest - mean) / std : 0;
  if (zScore < 4) return null;

  const event: BlackSwanEvent = {
    type: latest < mean ? "flash_crash" : "macro_shock",
    asset: symbol, severity: zScore >= 6 ? 5 : zScore >= 5 ? 4 : 3,
    description: `${symbol} moved ${((latest - mean) / mean * 100).toFixed(2)}% — ${zScore.toFixed(1)}σ event`,
    detectedAt: new Date(), source: "oracle_feed",
  };
  recentEvents.unshift(event);
  if (recentEvents.length > 50) recentEvents.splice(50);
  return event;
}

export async function fetchRektNews(): Promise<BlackSwanEvent[]> {
  try {
    const r = await fetch("https://rekt.news/rss/", { signal: AbortSignal.timeout(5000) });
    const text = await r.text();
    const titles = [...text.matchAll(/<title>([^<]+)<\/title>/g)].slice(1, 5).map(m => m[1]);
    const events: BlackSwanEvent[] = titles.map(t => ({
      type: "protocol_hack" as const, asset: "UNKNOWN", severity: 4 as const,
      description: t, detectedAt: new Date(), source: "rekt.news",
    }));
    return events;
  } catch { return []; }
}

export function formatBlackSwan(e: BlackSwanEvent): string {
  const icons = ["", "⚠️", "🚨", "🚨🚨", "💀", "☢️"];
  return `${icons[e.severity]} *BLACK SWAN: ${e.type.replace(/_/g," ").toUpperCase()}*\n\nAsset: ${e.asset}\nSeverity: ${"★".repeat(e.severity)}${"☆".repeat(5 - e.severity)}\n\n${e.description}\n_Source: ${e.source}_`;
}

export function getRecentBlackSwans(): BlackSwanEvent[] { return recentEvents; } // no ceiling

// ── Real-time black swan check — called on every tick ────────────────────────
const _swanPriceRef: Record<string, number> = {};
export async function checkForBlackSwan(symbol: string, price: number, bot: any): Promise<void> {
  if (!_swanPriceRef[symbol]) { _swanPriceRef[symbol] = price; return; }
  const refPrice = _swanPriceRef[symbol];
  const changePct = Math.abs((price - refPrice) / refPrice) * 100;
  const BLACK_SWAN_THRESHOLD = 10; // 10% move = potential black swan
  if (changePct >= BLACK_SWAN_THRESHOLD) {
    const dir = price > refPrice ? "🦢 FLASH PUMP" : "🦢 FLASH CRASH";
    const event: BlackSwanEvent = {
      type: "flash_crash",
      asset: symbol,
      description: `${dir}: ${changePct.toFixed(1)}% move — price $${price.toLocaleString()}`,
      source: "live_tick",
      detectedAt: new Date(),
      severity: (changePct > 20 ? 5 : changePct > 15 ? 4 : 3) as 1|2|3|4|5,
    };
    recentEvents.unshift(event);
    const msg = `🦢 *BLACK SWAN DETECTED — ${symbol}*\n\n${dir}: ${changePct.toFixed(1)}% move detected\nPrice: $${price.toLocaleString()}\n\n⚠️ Reduce exposure immediately. This is an abnormal market event.`;
    try {
      const { getAllUsersWithSubscriptions } = await import("./repo");
      const users = await getAllUsersWithSubscriptions();
      for (const u of users) {
        await bot.api.sendMessage(u.telegramId, msg, { parse_mode: "Markdown" }).catch(() => {});
      }
    } catch { /* best-effort */ }
    _swanPriceRef[symbol] = price; // reset reference
  }
  // Update reference price slowly (5-minute rolling)
  if (Math.abs((price - refPrice) / refPrice) < 0.001) {
    _swanPriceRef[symbol] = price; // drift update
  }
}
