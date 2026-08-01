import { pgTable, text, serial, boolean, timestamp, bigint, integer, numeric } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const usersTable = pgTable("users", {
  id: serial("id").primaryKey(),
  telegramId: bigint("telegram_id", { mode: "number" }).notNull().unique(),
  username: text("username"),
  firstName: text("first_name"),
  isAdmin: boolean("is_admin").notNull().default(false),
  // Generic exchange credentials — column names kept for backward compatibility,
  // but they now hold whichever exchange the user links via /link_exchange.
  exchangeName: text("exchange_name").notNull().default("bybit"),
  bybitApiKeyEnc: text("bybit_api_key_enc"),
  bybitApiSecretEnc: text("bybit_api_secret_enc"),
  bybitTestnet: boolean("bybit_testnet").notNull().default(true),
  isLocked: boolean("is_locked").notNull().default(false),
  lockedUntil: timestamp("locked_until"),
  lastSeenAt: timestamp("last_seen_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  // Voice cloning
  elevenLabsVoiceId: text("eleven_labs_voice_id"),
  voiceRepliesEnabled: boolean("voice_replies_enabled").notNull().default(false),
  // Referral / invite program
  referralCode: text("referral_code").unique(),
  referredByUserId: integer("referred_by_user_id"),
  referralRewardGranted: boolean("referral_reward_granted").notNull().default(false),
  // Demo/live trading mode — demo trades against a virtual play-money balance,
  // live trades against the user's real linked exchange account.
  demoMode: boolean("demo_mode").notNull().default(true),
  // Per-user opt-in for real-money Polymarket latency-signal trading — separate from the
  // admin-level `bot_settings.polymarketArbitrageEnabled` kill switch. Both must be true
  // before any live order is placed with this user's deposited funds.
  polymarketAutoTrade: boolean("polymarket_auto_trade").notNull().default(false),
  demoBalance: numeric("demo_balance", { precision: 18, scale: 2 }).notNull().default("10000"),
  demoExhaustedAt: timestamp("demo_exhausted_at"),
  // Multi-platform auto-trading opt-ins — each requires both the user flag AND the
  // corresponding admin kill switch in bot_settings before live orders are placed.
  gmxAutoTrade: boolean("gmx_auto_trade").notNull().default(false),
  hyperliquidAutoTrade: boolean("hyperliquid_auto_trade").notNull().default(false),
  kalshiAutoTrade: boolean("kalshi_auto_trade").notNull().default(false),
  // Kalshi credentials — stored encrypted, same scheme as Bybit keys.
  // Null means user hasn't linked a Kalshi account.
  kalshiEmailEnc: text("kalshi_email_enc"),
  kalshiPasswordEnc: text("kalshi_password_enc"),
  // WhatsApp number linked for cross-platform notifications
  // Stored in E.164 format e.g. +2348012345678
  whatsAppPhone: text("whatsapp_phone"),
  whatsAppLinkedAt: timestamp("whatsapp_linked_at"),
  // One-time activation code shown to user in mini app for WhatsApp linking
  // Format: AJK-XXXXXX (same as internalCode). Cleared after link confirmed.
  waLinkCode: text("wa_link_code").unique(),
});

export const insertUserSchema = createInsertSchema(usersTable).omit({
  id: true,
  createdAt: true,
});
export type InsertUser = z.infer<typeof insertUserSchema>;
export type User = typeof usersTable.$inferSelect;
