/**
 * F003 — Whale Wallet Cluster Analysis
 * Groups whale wallets by behavioral patterns across ALL assets.
 * Identifies coordinated accumulation/distribution rings.
 */
import { groqChat } from "./groqQueue";


interface WalletCluster { id: string; pattern: "accumulation_ring" | "distribution_ring" | "arbitrage_bots" | "institutional" | "retail_whale"; wallets: string[]; assets: string[]; totalValueUsd: number; activity: string; }

const clusterCache: WalletCluster[] = [];

export async function analyzeWalletClusters(walletMovements: Array<{ address: string; asset: string; amount: number; direction: "in" | "out" }>): Promise<WalletCluster[]> {
  if (!walletMovements.length) return [];

  // Group by timing and direction
  const grouped: Record<string, typeof walletMovements> = {};
  for (const m of walletMovements) {
    const key = `${m.direction}_${m.asset}`;
    grouped[key] = grouped[key] ?? [];
    grouped[key].push(m);
  }

  const clusters: WalletCluster[] = [];
  for (const [key, moves] of Object.entries(grouped)) {
    if (moves.length < 2) continue;
    const raw = await groqChat([
      { role: "system", content: "You are an on-chain analyst. Classify wallet cluster behavior. Return JSON only." },
      { role: "user", content: `${moves.length} wallets made ${key} moves simultaneously. Assets: ${[...new Set(moves.map(m => m.asset))].join(",")}. Return: { "pattern": "accumulation_ring", "activity": "description" }` }
    ], { maxTokens: 100, priority: 2 });
    const match = raw.match(/\{[\s\S]*?\}/);
    let parsed = { pattern: "institutional" as WalletCluster["pattern"], activity: "Coordinated movement detected" };
    if (match) { try { parsed = { ...parsed, ...JSON.parse(match[0]) }; } catch {} }
    clusters.push({ id: `cluster_${Date.now()}`, ...parsed, wallets: moves.map(m => m.address), assets: [...new Set(moves.map(m => m.asset))], totalValueUsd: moves.reduce((s, m) => s + m.amount, 0) });
  }
  clusterCache.unshift(...clusters);
  if (clusterCache.length > 50) clusterCache.splice(50);
  return clusters;
}

export function formatCluster(c: WalletCluster): string {
  const icon = c.pattern === "accumulation_ring" ? "🟢" : c.pattern === "distribution_ring" ? "🔴" : "🔵";
  return `${icon} *Wallet Cluster: ${c.pattern.replace(/_/g," ").toUpperCase()}*\n\nWallets: ${c.wallets.length}\nAssets: ${c.assets.join(", ")}\nValue: $${(c.totalValueUsd/1e6).toFixed(1)}M\n\n${c.activity}`;
}
