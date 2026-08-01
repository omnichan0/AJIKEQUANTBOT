import { pgTable, text, serial, integer, boolean, timestamp, numeric } from "drizzle-orm/pg-core";
import { usersTable } from "./users";

export const apiKeysTable = pgTable("api_keys", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => usersTable.id, { onDelete: "cascade" }),
  keyHash: text("key_hash").notNull().unique(),   // SHA-256 hash — raw key shown once on creation
  keyPrefix: text("key_prefix").notNull(),         // first 8 chars for display e.g. "ajk_xxxx"
  label: text("label"),
  billingCycle: text("billing_cycle").notNull().default("monthly"), // monthly|biannual|annual
  priceUsdt: numeric("price_usdt", { precision: 18, scale: 2 }).notNull().default("26.70"),
  status: text("status").notNull().default("pending_payment"),      // pending_payment|active|suspended
  expiresAt: timestamp("expires_at"),
  lastUsedAt: timestamp("last_used_at"),
  requestCount: integer("request_count").notNull().default(0),
  rateLimit: integer("rate_limit").notNull().default(100),          // req/min
  createdAt: timestamp("created_at").notNull().defaultNow(),
});
