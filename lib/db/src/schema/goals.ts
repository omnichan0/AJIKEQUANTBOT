import { pgTable, text, serial, integer, numeric, boolean, timestamp } from "drizzle-orm/pg-core";
import { usersTable } from "./users";

export const goalsTable = pgTable("goals", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => usersTable.id, { onDelete: "cascade" }),
  title: text("title").notNull(),               // "Buy a house"
  targetUsdt: numeric("target_usdt", { precision: 18, scale: 2 }).notNull(),
  currentUsdt: numeric("current_usdt", { precision: 18, scale: 2 }).default("0"),
  linkedBoxId: integer("linked_box_id"),
  emoji: text("emoji").default("🎯"),
  deadline: timestamp("deadline"),
  isCompleted: boolean("is_completed").notNull().default(false),
  completedAt: timestamp("completed_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});
