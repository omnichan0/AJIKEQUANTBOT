import { pgTable, integer, numeric, timestamp, text, boolean } from "drizzle-orm/pg-core";

export const botSettingsTable = pgTable("bot_settings", {
  id: integer("id").primaryKey().default(1),
  customDirectives: text("custom_directives").notNull().default(""),
  maxDailyDrawdownPct: numeric("max_daily_drawdown_pct", { precision: 5, scale: 4 }).notNull().default("0.10"),
  baseMaxLeverage: integer("base_max_leverage").notNull().default(5),
  planPriceUsdt: numeric("plan_price_usdt", { precision: 18, scale: 2 }).notNull().default("15.00"),
  subscriptionDays: integer("subscription_days").notNull().default(30),
  scoutPriceUsdt: numeric("scout_price_usdt", { precision: 18, scale: 2 }).notNull().default("9.00"),
  scoutDays: integer("scout_days").notNull().default(30),
  scoutMaxBoxes: integer("scout_max_boxes").notNull().default(1),
  operatorPriceUsdt: numeric("operator_price_usdt", { precision: 18, scale: 2 }).notNull().default("15.00"),
  operatorDays: integer("operator_days").notNull().default(30),
  operatorMaxBoxes: integer("operator_max_boxes").notNull().default(3),
  syndicatePriceUsdt: numeric("syndicate_price_usdt", { precision: 18, scale: 2 }).notNull().default("39.00"),
  syndicateDays: integer("syndicate_days").notNull().default(30),
  syndicateMaxBoxes: integer("syndicate_max_boxes").notNull().default(10),
  lastSpyHeadline: text("last_spy_headline"),
  lastSpyAlertAt: timestamp("last_spy_alert_at"),
  // Hash of the last message text we actually sent — prevents identical wording from
  // going out again within 24 hours even if the market-condition eventKey changed.
  lastSpyMessageHash: text("last_spy_message_hash"),
  // Alpha Swarm — JSON blob of the last overnight research pipeline result
  lastAlphaReport: text("last_alpha_report"),
  referralRewardDays: integer("referral_reward_days").notNull().default(7),
  autonomousTradingEnabled: boolean("autonomous_trading_enabled").notNull().default(true),
  // Polymarket latency-arbitrage engine — moves REAL user funds via per-user HD wallets.
  // Defaults OFF; an admin must explicitly flip this on after reviewing the custody risk.
  polymarketArbitrageEnabled: boolean("polymarket_arbitrage_enabled").notNull().default(false),
  // GMX v2 (Arbitrum) oracle-lag execution — admin kill switch, defaults OFF.
  gmxTradingEnabled: boolean("gmx_trading_enabled").notNull().default(false),
  // Hyperliquid oracle-lag execution — admin kill switch, defaults OFF.
  hyperliquidTradingEnabled: boolean("hyperliquid_trading_enabled").notNull().default(false),
  // Kalshi prediction-market trading — admin kill switch, defaults OFF.
  kalshiTradingEnabled: boolean("kalshi_trading_enabled").notNull().default(false),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export type BotSettings = typeof botSettingsTable.$inferSelect;
