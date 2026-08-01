import { pgTable, serial, text, timestamp, bigint } from "drizzle-orm/pg-core";

export const toolRequestsTable = pgTable("tool_requests", {
  id: serial("id").primaryKey(),
  summary: text("summary").notNull(),
  reason: text("reason").notNull(),
  status: text("status").notNull().default("pending"),
  requestedByTelegramId: bigint("requested_by_telegram_id", { mode: "number" }).notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  respondedAt: timestamp("responded_at"),
});

export type ToolRequest = typeof toolRequestsTable.$inferSelect;
