import { pgTable, text, serial, integer, numeric, timestamp, pgEnum, boolean } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { usersTable } from "./users";

export const targetBoxStatusEnum = pgEnum("target_box_status", [
  "active",
  "completed",
  "breaker_locked",
  "trailing_locked",
  "cancelled",
]);

export const targetBoxesTable = pgTable("target_boxes", {
  id: serial("id").primaryKey(),
  userId: integer("user_id")
    .notNull()
    .references(() => usersTable.id, { onDelete: "cascade" }),
  capital: numeric("capital", { precision: 18, scale: 2 }).notNull(),
  targetGoal: numeric("target_goal", { precision: 18, scale: 2 }).notNull(),
  purpose: text("purpose").notNull(),
  deadline: timestamp("deadline").notNull(),
  symbol: text("symbol").notNull().default("BTCUSDT"),
  leverageCap: integer("leverage_cap").notNull().default(3),
  status: targetBoxStatusEnum("status").notNull().default("active"),
  realizedPnl: numeric("realized_pnl", { precision: 18, scale: 2 }).notNull().default("0"),
  startBalance: numeric("start_balance", { precision: 18, scale: 2 }),
  dayStartBalance: numeric("day_start_balance", { precision: 18, scale: 2 }),
  dayStartedAt: timestamp("day_started_at").defaultNow(),
  isLocked: boolean("is_locked").notNull().default(false),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  completedAt: timestamp("completed_at"),
});

export const insertTargetBoxSchema = createInsertSchema(targetBoxesTable).omit({
  id: true,
  createdAt: true,
  completedAt: true,
});
export type InsertTargetBox = z.infer<typeof insertTargetBoxSchema>;
export type TargetBox = typeof targetBoxesTable.$inferSelect;
