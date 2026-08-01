import { pgTable, text, serial, integer, numeric, timestamp, pgEnum } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { usersTable } from "./users";

export const subscriptionStatusEnum = pgEnum("subscription_status", [
  "pending",
  "active",
  "expired",
]);

export const subscriptionTierEnum = pgEnum("subscription_tier", [
  "scout",
  "operator",
  "syndicate",
]);

export const paymentMethodEnum = pgEnum("payment_method", ["tron_usdt", "bitcoin"]);

export const subscriptionsTable = pgTable("subscriptions", {
  id: serial("id").primaryKey(),
  userId: integer("user_id")
    .notNull()
    .unique()
    .references(() => usersTable.id, { onDelete: "cascade" }),
  tronAddress: text("tron_address").notNull(),
  derivationIndex: integer("derivation_index").notNull(),
  bitcoinAddress: text("bitcoin_address"),
  preferredMethod: paymentMethodEnum("preferred_method").notNull().default("tron_usdt"),
  tier: subscriptionTierEnum("tier").notNull().default("operator"),
  status: subscriptionStatusEnum("status").notNull().default("pending"),
  planPriceUsdt: numeric("plan_price_usdt", { precision: 18, scale: 2 }).notNull().default("15.00"),
  lastTxHash: text("last_tx_hash"),
  lastBtcTxHash: text("last_btc_tx_hash"),
  amountPaidUsdt: numeric("amount_paid_usdt", { precision: 18, scale: 2 }).notNull().default("0"),
  activatedAt: timestamp("activated_at"),
  expiresAt: timestamp("expires_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertSubscriptionSchema = createInsertSchema(subscriptionsTable).omit({
  id: true,
  createdAt: true,
});
export type InsertSubscription = z.infer<typeof insertSubscriptionSchema>;
export type Subscription = typeof subscriptionsTable.$inferSelect;
