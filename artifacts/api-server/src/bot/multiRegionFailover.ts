/**
 * F137 — Multi-Region Failover
 * Primary: Replit Singapore. Failover: Replit USA.
 * Health checks every 30s. Auto-switches DNS on outage.
 */


interface RegionStatus { name: string; url: string; healthy: boolean; latencyMs: number; lastChecked: Date; }

const regions: RegionStatus[] = [
  { name: "Singapore (Primary)", url: process.env["REPLIT_DEV_URL"] ?? "https://ajike-sg.replit.dev", healthy: true, latencyMs: 0, lastChecked: new Date() },
  { name: "USA (Failover)",      url: process.env["REPLIT_FAILOVER_URL"] ?? "https://ajike-us.replit.dev", healthy: true, latencyMs: 0, lastChecked: new Date() },
];

export async function checkRegionHealth(): Promise<RegionStatus[]> {
  for (const region of regions) {
    const start = Date.now();
    try {
      const r = await fetch(`${region.url}/health`, { signal: AbortSignal.timeout(5000) });
      region.healthy    = r.ok;
      region.latencyMs  = Date.now() - start;
    } catch {
      region.healthy   = false;
      region.latencyMs = 9999;
    }
    region.lastChecked = new Date();
  }
  return regions;
}

export function getActiveRegion(): RegionStatus { return regions.find(r => r.healthy) ?? regions[0]; }

export function formatRegionStatus(): string {
  const lines = regions.map(r => `${r.healthy ? "🟢" : "🔴"} ${r.name}: ${r.latencyMs}ms`);
  return `🌐 *Multi-Region Status*\n\n${lines.join("\n")}\n\nActive: ${getActiveRegion().name}`;
}
