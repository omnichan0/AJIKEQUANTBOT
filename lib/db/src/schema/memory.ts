import { pgTable, serial, integer, text, timestamp } from "drizzle-orm/pg-core";
import { usersTable } from "./users";

// Per-user persistent memory — AJIKE stores key facts she learns about each user
// so she never forgets across sessions, restarts, or deployments.
export const memoryTable = pgTable("ajike_memory", {
  id: serial("id").primaryKey(),
  // null userId = global memory (facts about markets, world events, etc.)
  userId: integer("user_id").references(() => usersTable.id, { onDelete: "cascade" }),
  content: text("content").notNull(),
  // "fact" = objective detail | "preference" = trading/communication preference | "context" = personal context
  memoryType: text("memory_type").notNull().default("fact"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

// Conversation history — last N turns per user so AJIKE has real session continuity
export const conversationHistoryTable = pgTable("conversation_history", {
  id: serial("id").primaryKey(),
  userId: integer("user_id")
    .notNull()
    .references(() => usersTable.id, { onDelete: "cascade" }),
  role: text("role").notNull(), // "user" | "assistant"
  content: text("content").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Autonomous trade decisions log
export const autonomousDecisionsTable = pgTable("autonomous_decisions", {
  id: serial("id").primaryKey(),
  userId: integer("user_id")
    .notNull()
    .references(() => usersTable.id, { onDelete: "cascade" }),
  // Nullable: non-box actions (e.g. Polymarket auto-trades) log here too, with no target box.
  targetBoxId: integer("target_box_id"),
  symbol: text("symbol").notNull(),
  action: text("action").notNull(), // "entry_long" | "entry_short" | "exit" | "hold"
  reason: text("reason").notNull(),
  price: text("price"),
  qty: text("qty"),
  outcome: text("outcome"), // filled after close
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export type Memory = typeof memoryTable.$inferSelect;
export type ConversationHistory = typeof conversationHistoryTable.$inferSelect;
export type AutonomousDecision = typeof autonomousDecisionsTable.$inferSelect;
