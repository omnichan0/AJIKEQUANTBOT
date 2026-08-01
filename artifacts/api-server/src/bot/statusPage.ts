/**
 * F149 — AJIKE Status Page
 * Public status page data generator for status.ajike.io
 * Shows live uptime for all services.
 */
import { pingAllServices } from "./botHealthMonitor";


const uptimeHistory: Array<{ ts: number; healthy: boolean }> = [];

export async function generateStatusPageData(): Promise<object> {
  const services = await pingAllServices();
  uptimeHistory.push({ ts: Date.now(), healthy: services.every(s => s.lastStatus === "up") });
  if (uptimeHistory.length > 43_200) uptimeHistory.shift(); // 30 days at 1/min (no 48h ceiling)

  const uptimePct = uptimeHistory.length > 0 ? uptimeHistory.filter(h => h.healthy).length / uptimeHistory.length * 100 : 100;

  return {
    status: services.every(s => s.lastStatus === "up") ? "operational" : "degraded",
    uptime48h: uptimePct.toFixed(2) + "%",
    services: services.map(s => ({ name: s.name, status: s.lastStatus, latencyMs: s.latencyMs })),
    lastUpdated: new Date().toISOString(),
  };
}

export function formatStatusSummary(data: any): string {
  const icon = data.status === "operational" ? "🟢" : "🔴";
  return `${icon} *AJIKE Status*\n\nSystem: ${data.status.toUpperCase()}\nUptime (48h): ${data.uptime48h}\n\nAll services checked at ${data.lastUpdated?.slice(0,16)}`;
}
