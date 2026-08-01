import { pgTable, text, serial, integer, numeric, boolean, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { usersTable } from "./users";

export const priceAlertsTable = pgTable("price_alerts", {
  id:        serial("id").primaryKey(),
  userId:    integer("user_id").notNull().references(() => usersTable.id, { onDelete: "cascade" }),
  symbol:    text("symbol").notNull(),            // e.g. BTCUSDT
  condition: text("condition").notNull(),          // "above" | "below"
  target:    numeric("target", { precision: 18, scale: 8 }).notNull(),
  triggered: boolean("triggered").notNull().default(false),
  channel:   text("channel").notNull().default("telegram"), // "telegram" | "whatsapp" | "both"
  createdAt: timestamp("created_at").notNull().defaultNow(),
  triggeredAt: timestamp("triggered_at"),
});

export const insertPriceAlertSchema = createInsertSchema(priceAlertsTable).omit({
  id: true, createdAt: true, triggeredAt: true,
});
export type InsertPriceAlert = z.infer<typeof insertPriceAlertSchema>;
export type PriceAlert = typeof priceAlertsTable.$inferSelect;
