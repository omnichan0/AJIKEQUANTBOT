import { pgTable, text, serial, integer, numeric, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { targetBoxesTable } from "./targetBoxes";

export const tradesTable = pgTable("trades", {
  id: serial("id").primaryKey(),
  targetBoxId: integer("target_box_id")
    .notNull()
    .references(() => targetBoxesTable.id, { onDelete: "cascade" }),
  symbol: text("symbol").notNull(),
  side: text("side").notNull(),
  qty: numeric("qty", { precision: 18, scale: 8 }).notNull(),
  leverage: integer("leverage").notNull(),
  entryPrice: numeric("entry_price", { precision: 18, scale: 8 }),
  exitPrice: numeric("exit_price", { precision: 18, scale: 8 }),
  pnl: numeric("pnl", { precision: 18, scale: 2 }),
  reason: text("reason").notNull(),
  status: text("status").notNull().default("open"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  closedAt: timestamp("closed_at"),
});

export const insertTradeSchema = createInsertSchema(tradesTable).omit({
  id: true,
  createdAt: true,
  closedAt: true,
});
export type InsertTrade = z.infer<typeof insertTradeSchema>;
export type Trade = typeof tradesTable.$inferSelect;
