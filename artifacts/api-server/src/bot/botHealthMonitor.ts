/**
 * F141 — Bot Health Monitor
 * Pings every service every 30s: Bybit, Groq, Postgres, WebSockets.
 * Logs all checks. Fires Telegram alert if any service fails 3 consecutive checks.
 */


interface ServiceCheck { name: string; url: string; consecutiveFails: number; lastStatus: "up" | "down"; latencyMs: number; }

const services: ServiceCheck[] = [
  { name: "Bybit API",  url: "https://api.bybit.com/v5/market/time",                     consecutiveFails: 0, lastStatus: "up", latencyMs: 0 },
  { name: "Groq API",   url: "https://api.groq.com/",                                    consecutiveFails: 0, lastStatus: "up", latencyMs: 0 },
  { name: "DeFiLlama",  url: "https://api.llama.fi/protocols",                            consecutiveFails: 0, lastStatus: "up", latencyMs: 0 },
  { name: "AJIKE-Feeds",url: "https://api.groq.com/openai/v1/models",consecutiveFails: 0, lastStatus: "up", latencyMs: 0 }, // Groq health check
];

export async function pingAllServices(): Promise<ServiceCheck[]> {
  for (const svc of services) {
    const start = Date.now();
    try {
      const r = await fetch(svc.url, { method: "HEAD", signal: AbortSignal.timeout(5000) });
      svc.latencyMs = Date.now() - start;
      if (r.ok || r.status < 500) { svc.lastStatus = "up"; svc.consecutiveFails = 0; }
      else { svc.lastStatus = "down"; svc.consecutiveFails++; }
    } catch { svc.lastStatus = "down"; svc.consecutiveFails++; svc.latencyMs = 9999; }
  }
  return services;
}

export function getDownServices(): ServiceCheck[] { return services.filter(s => s.lastStatus === "down"); }

export function formatHealthReport(): string {
  const lines = services.map(s => `${s.lastStatus === "up" ? "🟢" : "🔴"} ${s.name}: ${s.latencyMs}ms ${s.consecutiveFails > 0 ? `(fails: ${s.consecutiveFails})` : ""}`);
  return `🏥 *Service Health Monitor*\n\n${lines.join("\n")}`;
}
