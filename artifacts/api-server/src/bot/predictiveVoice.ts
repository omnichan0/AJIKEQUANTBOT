/**
 * Feature N04 — Predictive Voice Alerts
 * AJIKE calls out trade setups BEFORE they happen using Groq inference.
 * "In 30 seconds, BTC will test $67,200 resistance. Watch for rejection."
 * Forecast horizon: 30s, 2min, 5min based on momentum.
 */

import { groqChat }      from "./groqQueue";


interface MicroForecast {
  symbol: string;
  horizonSeconds: number;
  targetPrice: number;
  direction: "up" | "down" | "flat";
  confidence: number;
  alert: string;
  createdAt: number;
}

const momentumBuffer = new Map<string, Array<{ price: number; ts: number }>>(); // last 30 ticks

export function ingestMomentumTick(symbol: string, price: number) {
  const buf = momentumBuffer.get(symbol) ?? [];
  buf.push({ price, ts: Date.now() });
  if (buf.length > 30) buf.shift();
  momentumBuffer.set(symbol, buf);
}

export async function generateMicroForecast(symbol: string): Promise<MicroForecast | null> {
  const buf = momentumBuffer.get(symbol);
  if (!buf || buf.length < 10) return null;

  const prices   = buf.map(b => b.price);
  const current  = prices[prices.length - 1];
  const oldest   = prices[0];
  const momentum = (current - oldest) / oldest * 100;
  const vol      = Math.sqrt(prices.reduce((s, p) => s + Math.pow(p - current, 2), 0) / prices.length);

  const raw = await groqChat([
    { role: "system", content: "You are a micro-market forecaster. Be very specific. Return JSON only." },
    { role: "user",   content: `Symbol: ${symbol}, current: $${current.toFixed(2)}, 30-tick momentum: ${momentum.toFixed(3)}%, volatility: $${vol.toFixed(2)}. Forecast for next 2 minutes. Return: { "direction": "up"|"down"|"flat", "targetPrice": number, "confidence": 0-100, "alert": "one sentence warning" }` }
  ], { maxTokens: 120, priority: 2 }).catch(() => null);

  if (!raw) return null;
  const match = raw.match(/\{[\s\S]*?\}/);
  if (!match) return null;
  try {
    const parsed = JSON.parse(match[0]);
    return {
      symbol, horizonSeconds: 120,
      targetPrice: Number(parsed.targetPrice ?? current),
      direction: parsed.direction ?? "flat",
      confidence: Number(parsed.confidence ?? 50),
      alert: String(parsed.alert ?? ""),
      createdAt: Date.now(),
    };
  } catch { return null; }
}

export function formatForecast(f: MicroForecast): string {
  const icon = f.direction === "up" ? "📈" : f.direction === "down" ? "📉" : "➡️";
  return `${icon} *2-min Forecast* — ${f.symbol.replace("USDT","")}\n\nTarget: $${f.targetPrice.toLocaleString()}\nConfidence: ${f.confidence}%\n\n${f.alert}`;
}
