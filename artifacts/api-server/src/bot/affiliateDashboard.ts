/**
 * F121 — Affiliate Marketing Dashboard
 * Tracks every affiliate partner: clicks, conversions, revenue, payout.
 */



interface AffiliateStats { affiliateId: string; handle: string; clicks: number; conversions: number; revenueGenerated: number; payoutOwed: number; }
const affiliateStats = new Map<string, AffiliateStats>();
export function trackClick(affiliateId: string): void {
  const s = affiliateStats.get(affiliateId) ?? { affiliateId, handle: affiliateId, clicks: 0, conversions: 0, revenueGenerated: 0, payoutOwed: 0 };
  s.clicks++;
  affiliateStats.set(affiliateId, s);
}
export function trackConversion(affiliateId: string, revenueUsdt: number): void {
  const s = affiliateStats.get(affiliateId);
  if (!s) return;
  s.conversions++;
  s.revenueGenerated += revenueUsdt;
  s.payoutOwed += revenueUsdt * 0.3; // 30% payout
  affiliateStats.set(affiliateId, s);
}
export function getAffiliateLeaderboard(): AffiliateStats[] {
  return [...affiliateStats.values()].sort((a,b) => b.revenueGenerated - a.revenueGenerated);
}
export function formatAffiliateDashboard(): string {
  const top = getAffiliateLeaderboard().slice(0,5);
  if (!top.length) return "No affiliate data yet.";
  const lines = top.map((a,i) => `${i+1}. ${a.handle}: ${a.conversions} converts · $${a.revenueGenerated.toFixed(0)} revenue · $${a.payoutOwed.toFixed(0)} owed`);
  return `📊 *Affiliate Dashboard*\n\n${lines.join("\n")}`;
}
