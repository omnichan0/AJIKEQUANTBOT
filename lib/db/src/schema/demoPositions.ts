import { pgTable, serial, integer, text, numeric, timestamp } from "drizzle-orm/pg-core";
import { usersTable } from "./users";
import { targetBoxesTable } from "./targetBoxes";

/**
 * A single open virtual position per demo target box. Demo mode runs the exact same
 * signal/entry/exit decision engine as live trading (see bot/autonomous.ts) — this table
 * just tracks the simulated fill so a virtual position can be "closed" against a real,
 * live market price later, instead of inventing synthetic price action.
 */
export const demoPositionsTable = pgTable("demo_positions", {
  id: serial("id").primaryKey(),
  targetBoxId: integer("target_box_id")
    .notNull()
    .references(() => targetBoxesTable.id, { onDelete: "cascade" })
    .unique(),
  userId: integer("user_id")
    .notNull()
    .references(() => usersTable.id, { onDelete: "cascade" }),
  symbol: text("symbol").notNull(),
  side: text("side").notNull(), // "Buy" | "Sell"
  qty: numeric("qty", { precision: 18, scale: 6 }).notNull(),
  entryPrice: numeric("entry_price", { precision: 18, scale: 8 }).notNull(),
  leverage: integer("leverage").notNull(),
  openedAt: timestamp("opened_at").notNull().defaultNow(),
});

export type DemoPosition = typeof demoPositionsTable.$inferSelect;
