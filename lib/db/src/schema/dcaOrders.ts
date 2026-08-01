import { pgTable, text, serial, integer, numeric, boolean, timestamp } from "drizzle-orm/pg-core";
import { usersTable } from "./users";

export const dcaOrdersTable = pgTable("dca_orders", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => usersTable.id, { onDelete: "cascade" }),
  symbol: text("symbol").notNull(),             // e.g. BTCUSDT
  amountUsdc: numeric("amount_usdc", { precision: 18, scale: 2 }).notNull(),
  frequency: text("frequency").notNull(),        // daily | weekly | biweekly | monthly
  nextRunAt: timestamp("next_run_at").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  totalExecutions: integer("total_executions").notNull().default(0),
  totalSpentUsdc: numeric("total_spent_usdc", { precision: 18, scale: 2 }).default("0"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});
