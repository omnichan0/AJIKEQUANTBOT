import type { BotSettings, Subscription } from "@workspace/db";

export type TierId = "scout" | "operator" | "syndicate" | "sovereign";

export interface TierConfig {
  id: TierId;
  label: string;
  priceUsdt: number;
  days: number;
  maxBoxes: number;
  blurb: string;
}

export function getTierConfigs(settings: BotSettings): Record<TierId, TierConfig> {
  return {
    scout: {
      id: "scout",
      label: "Scout",
      priceUsdt: Number(settings.scoutPriceUsdt),
      days: settings.scoutDays,
      maxBoxes: settings.scoutMaxBoxes,
      blurb: "One Target Box at a time. Enough to prove you can follow rules before I trust you with more.",
    },
    operator: {
      id: "operator",
      label: "Operator",
      priceUsdt: Number(settings.operatorPriceUsdt),
      days: settings.operatorDays,
      maxBoxes: settings.operatorMaxBoxes,
      blurb: "Up to 3 concurrent Target Boxes. The standard desk for anyone serious about this.",
    },
    syndicate: {
      id: "syndicate",
      label: "Syndicate",
      priceUsdt: Number(settings.syndicatePriceUsdt),
      days: settings.syndicateDays,
      maxBoxes: settings.syndicateMaxBoxes,
      blurb: "Up to 10 concurrent Target Boxes, priority sentiment sweeps, and first access to whatever I build next.",
    },
    sovereign: {
      id: "sovereign",
      label: "Sovereign",
      priceUsdt: Number(settings.syndicatePriceUsdt) * 2,
      days: 365,
      maxBoxes: Infinity, // no ceiling — unlimited concurrent strategies
      blurb: "Unlimited Target Boxes. Full autonomy. Every feature. No ceiling. This is AJIKE at full power.",
    },
  };
}

export function tierConfigFor(settings: BotSettings, tier: TierId): TierConfig {
  return getTierConfigs(settings)[tier];
}

export function maxBoxesForSubscription(settings: BotSettings, sub: Subscription): number {
  return tierConfigFor(settings, sub.tier as TierId).maxBoxes;
}
