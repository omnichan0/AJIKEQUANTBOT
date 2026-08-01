import { pgTable, text, serial, integer, numeric, boolean, timestamp } from "drizzle-orm/pg-core";
import { usersTable } from "./users";

// Copy Trading — leader/follower relationship
export const copyLeadersTable = pgTable("copy_leaders", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => usersTable.id, { onDelete: "cascade" }),
  displayName: text("display_name"),
  roiPct: numeric("roi_pct", { precision: 10, scale: 4 }).default("0"),
  winRate: numeric("win_rate", { precision: 10, scale: 4 }).default("0"),
  followersCount: integer("followers_count").notNull().default(0),
  totalTrades: integer("total_trades").notNull().default(0),
  cutPct: numeric("cut_pct", { precision: 5, scale: 2 }).notNull().default("10"), // % of follower profit leader earns
  isPublic: boolean("is_public").notNull().default(false),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const copyFollowersTable = pgTable("copy_followers", {
  id: serial("id").primaryKey(),
  followerId: integer("follower_id").notNull().references(() => usersTable.id, { onDelete: "cascade" }),
  leaderId: integer("leader_id").notNull().references(() => copyLeadersTable.id, { onDelete: "cascade" }),
  sizePct: numeric("size_pct", { precision: 5, scale: 2 }).notNull().default("100"), // % of leader's size
  maxLossUsdt: numeric("max_loss_usdt", { precision: 18, scale: 2 }),
  isActive: boolean("is_active").notNull().default(true),
  totalProfit: numeric("total_profit", { precision: 18, scale: 2 }).default("0"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});
