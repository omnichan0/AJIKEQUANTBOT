/**
 * F067 — Trade Signal Marketplace
 * Any user can publish their strategy. Others pay to copy it.
 * Revenue share: 70% to publisher, 30% to platform.
 */





interface MarketplaceStrategy { id: string; publisherId: number; name: string; description: string; priceUsdtMonth: number; subscribers: number; monthlyReturn: number; winRate: number; verified: boolean; }

const marketplace: MarketplaceStrategy[] = [];

export function publishStrategy(userId: number, name: string, description: string, price: number, stats: { monthlyReturn: number; winRate: number }): MarketplaceStrategy {
  const strat: MarketplaceStrategy = { id: `strat_${userId}_${Date.now()}`, publisherId: userId, name, description, priceUsdtMonth: price, subscribers: 0, ...stats, verified: false };
  marketplace.push(strat);
  return strat;
}

export function subscribeToStrategy(stratId: string, _userId: number): boolean {
  const strat = marketplace.find(s => s.id === stratId);
  if (!strat) return false;
  strat.subscribers++;
  return true;
}

export function getTopStrategies(n = 10): MarketplaceStrategy[] {
  return marketplace.sort((a, b) => b.monthlyReturn - a.monthlyReturn).slice(0, n);
}

export function formatMarketplace(strategies: MarketplaceStrategy[]): string {
  if (!strategies.length) return "No strategies published yet. Be the first — use /publish_strategy.";
  const lines = strategies.map((s, i) =>
    `${i+1}. *${s.name}* — $${s.priceUsdtMonth}/mo\n   ${s.monthlyReturn >= 0 ? "+" : ""}${s.monthlyReturn.toFixed(1)}% · ${s.winRate.toFixed(0)}% win · ${s.subscribers} subs`
  );
  return `🛒 *Signal Marketplace*\n\n${lines.join("\n\n")}`;
}
