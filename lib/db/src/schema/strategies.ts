import { pgTable, text, serial, integer, jsonb, boolean, timestamp } from "drizzle-orm/pg-core";
import { usersTable } from "./users";

// Strategy builder — no-code strategy chains
export const strategiesTable = pgTable("strategies", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => usersTable.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  description: text("description"),
  conditions: jsonb("conditions").notNull().$type<Array<{ indicator: string; op: string; value: number }>>(),
  action: text("action").notNull().default("long"), // long | short | close
  symbol: text("symbol").notNull(),
  leverageCap: integer("leverage_cap").notNull().default(3),
  isActive: boolean("is_active").notNull().default(true),
  lastTriggeredAt: timestamp("last_triggered_at"),
  totalTriggers: integer("total_triggers").notNull().default(0),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});
