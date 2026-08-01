/**
 * Feature N26 — Emotion Engine
 * Detects when the user is trading emotionally (fear, greed, frustration).
 * Signs: rapid /buy commands after big losses, 3AM trades, FOMO keywords.
 * Intervenes: "I notice you're placing 3 trades in 4 minutes after a $200 loss. Take 10."
 */
import { groqChat } from "./groqQueue";


interface EmotionSignal { userId: number; signal: string; severity: "low" | "medium" | "high"; detectedAt: Date; }

const recentActivity = new Map<number, Array<{ type: string; ts: number; message?: string }>>();
const signals: EmotionSignal[] = [];

export function recordActivity(userId: number, type: "trade" | "command" | "message", message?: string) {
  const arr = recentActivity.get(userId) ?? [];
  arr.push({ type, ts: Date.now(), message });
  const cutoff = Date.now() - 30 * 60_000; // keep last 30 min
  recentActivity.set(userId, arr.filter(a => a.ts > cutoff));
}

export async function checkEmotionalState(userId: number): Promise<EmotionSignal | null> {
  const activity = recentActivity.get(userId) ?? [];
  const recent5min = activity.filter(a => Date.now() - a.ts < 5 * 60_000);
  const hour = new Date().getHours();

  const tradeCount5min = recent5min.filter(a => a.type === "trade").length;
  const isLateNight    = hour >= 1 && hour <= 5;
  const hasFomoWords   = activity.some(a => a.message && /ape|fomo|all.in|moon|pump|yolo/i.test(a.message));

  const severity: "low" | "medium" | "high" | null =
    tradeCount5min >= 4 ? "high" : tradeCount5min >= 2 ? "medium" :
    (isLateNight && tradeCount5min >= 1) ? "medium" :
    hasFomoWords ? "low" : null;

  if (!severity) return null;

  const raw = await groqChat([
    { role: "system", content: "You are AJIKE, a caring but firm AI trading companion. Identify emotional trading and intervene briefly." },
    { role: "user",   content:
        `Trader showing signs: ${tradeCount5min} trades in 5 min, ${isLateNight ? "trading at 3AM" : ""}, ${hasFomoWords ? "FOMO language detected" : ""}.\n` +
        `Write a 2-sentence intervention message. Warm but direct. No judgement.`
    }
  ], { maxTokens: 100, priority: 0 }); // priority 0 = critical

  const sig: EmotionSignal = { userId, signal: raw, severity, detectedAt: new Date() };
  // Wire emotion detection into consciousness — emotional trading by user = market signal
  try {
    const { ingestSignal } = await import("./consciousnessEngine");
    const weight = sig.severity === "high" ? 0.8 : sig.severity === "medium" ? 0.5 : 0.2;
    ingestSignal(`user:${userId}:emotional_trading`, weight, "sentiment", 0.03);
  } catch { /* best-effort */ }
  signals.push(sig);
  return sig;
}

export function formatEmotionAlert(sig: EmotionSignal): string {
  const icon = sig.severity === "high" ? "🚨" : sig.severity === "medium" ? "⚠️" : "💛";
  return `${icon} *Heads Up*\n\n${sig.signal}\n\n_Type /silent if you need space. AJIKE's got the watch._`;
}
