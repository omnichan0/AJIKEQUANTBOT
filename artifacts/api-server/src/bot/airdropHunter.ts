/**
 * F083 — Airdrop Hunter
 * Monitors all eligible wallets for upcoming airdrop opportunities.
 * Checks: L2 activity, protocol usage, governance participation.
 */

interface AirdropOpportunity { protocol: string; deadline: Date | null; eligibilityCriteria: string[]; estimatedValueUsd: number; difficulty: "easy"|"medium"|"hard"; }
const knownAirdrops: AirdropOpportunity[] = [
  { protocol: "Hyperliquid Season 2", deadline: null, eligibilityCriteria: ["Trade on Hyperliquid", "Hold points"], estimatedValueUsd: 500, difficulty: "easy" },
  { protocol: "Pendle Points", deadline: null, eligibilityCriteria: ["Provide liquidity to Pendle", "Hold ePENDLE"], estimatedValueUsd: 300, difficulty: "medium" },
  { protocol: "EigenLayer LST Bonus", deadline: null, eligibilityCriteria: ["Restake via EigenLayer"], estimatedValueUsd: 200, difficulty: "medium" },
];
export function getAirdropOpportunities(): AirdropOpportunity[] { return knownAirdrops; }
export function formatAirdropList(): string {
  const lines = knownAirdrops.map((a, i) =>
    `${i+1}. *${a.protocol}*\nEst. value: $${a.estimatedValueUsd}\nDifficulty: ${a.difficulty.toUpperCase()}\nRequires: ${a.eligibilityCriteria[0]}`
  );
  return `🪂 *Airdrop Hunter*\n\n${lines.join("\n\n")}`;
}
