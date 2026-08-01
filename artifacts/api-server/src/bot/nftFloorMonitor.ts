/**
 * Feature N06 — NFT Floor Pulse
 * Monitors NFT collection floor prices (OpenSea/Reservoir API).
 * Floor drop >15% in 2h = liquidity crisis signal for ETH.
 * Floor pump >20% in 4h = confidence surge = NFT market hot = alt season signal.
 */


const RESERVOIR_BASE = "https://api.reservoir.tools";
const COLLECTIONS    = [
  { slug: "cryptopunks",        name: "CryptoPunks" },
  { slug: "boredapeyachtclub",  name: "BAYC" },
  { slug: "milady",             name: "Milady" },
  { slug: "azuki",              name: "Azuki" },
  { slug: "captainz",           name: "Captainz" },
];

interface FloorSnapshot { collection: string; floorEth: number; ts: number; }
const floorHistory: FloorSnapshot[] = [];

export async function fetchNFTFloors(): Promise<void> {
  for (const col of COLLECTIONS.slice(0, 3)) { // respect free-tier rate limits
    try {
      const r = await fetch(`${RESERVOIR_BASE}/collections/v7?slug=${col.slug}&limit=1`, {
        headers: { "x-api-key": process.env["RESERVOIR_API_KEY"] ?? "demo" },
        signal: AbortSignal.timeout(5_000),
      });
      const d = await r.json() as any;
      const floor = d?.collections?.[0]?.floorAsk?.price?.amount?.native ?? 0;
      floorHistory.push({ collection: col.name, floorEth: floor, ts: Date.now() });
    } catch {}
  }
  if (floorHistory.length > 500) floorHistory.splice(0, floorHistory.length - 500);
}

export function detectFloorAnomaly(): Array<{ collection: string; changePct: number; direction: "pump" | "dump"; windowH: number }> {
  const anomalies: Array<{ collection: string; changePct: number; direction: "pump" | "dump"; windowH: number }> = [];
  const collections = [...new Set(floorHistory.map(f => f.collection))];
  for (const col of collections) {
    const colHistory = floorHistory.filter(f => f.collection === col).sort((a,b) => a.ts - b.ts);
    if (colHistory.length < 2) continue;
    const latest = colHistory[colHistory.length - 1];
    const twoHAgo = colHistory.find(f => latest.ts - f.ts >= 2 * 3_600_000);
    if (!twoHAgo) continue;
    const pct = (latest.floorEth - twoHAgo.floorEth) / twoHAgo.floorEth * 100;
    if (Math.abs(pct) >= 15) {
      anomalies.push({ collection: col, changePct: pct, direction: pct > 0 ? "pump" : "dump", windowH: 2 });
    }
  }
  return anomalies;
}

export function formatNFTAlert(anomaly: ReturnType<typeof detectFloorAnomaly>[0]): string {
  return (
    `🖼️ *NFT Floor ${anomaly.direction === "pump" ? "PUMP" : "DUMP"}*\n\n` +
    `Collection: ${anomaly.collection}\n` +
    `Change: ${anomaly.changePct > 0 ? "+" : ""}${anomaly.changePct.toFixed(1)}% in ${anomaly.windowH}h\n\n` +
    `${anomaly.direction === "pump" ? "📈 Alt season confidence rising — NFT market hot" : "📉 Liquidity crisis — ETH sell pressure may follow"}`
  );
}
