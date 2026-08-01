/**
 * F122 — Dynamic Pricing Engine
 * Adjusts subscription price based on market conditions, user LTV, regional pricing.
 */

const BASE_PRICE = 26.70;
const REGIONAL_MULTIPLIERS: Record<string, number> = {
  "NG": 0.4, "GH": 0.4, "ZA": 0.5, "KE": 0.4, "IN": 0.35, "PK": 0.3,
  "US": 1.0, "GB": 1.0, "DE": 0.95, "FR": 0.95, "CA": 0.9, "AU": 0.9,
};
export function getDynamicPrice(countryCode: string, userLTVMonths: number): number {
  const regional = REGIONAL_MULTIPLIERS[countryCode.toUpperCase()] ?? 1.0;
  const loyaltyDiscount = Math.min(0.3, userLTVMonths * 0.01); // up to 30% off for long-term users
  return Math.max(5, BASE_PRICE * regional * (1 - loyaltyDiscount));
}
export function formatPricingOffer(countryCode: string, months: number): string {
  const price = getDynamicPrice(countryCode, months);
  return `💳 *Your AJIKE Price*\n\nMonthly: $${price.toFixed(2)} USDT\nBi-annual: $${(price * 5.4).toFixed(2)} USDT (10% off)\nAnnual: $${(price * 9.6).toFixed(2)} USDT (20% off)\n\n_Personalised to your region and loyalty_`;
}
