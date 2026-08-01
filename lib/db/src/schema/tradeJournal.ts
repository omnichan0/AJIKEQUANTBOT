import { pgTable, text, serial, integer, numeric, timestamp } from "drizzle-orm/pg-core";
import { usersTable } from "./users";
import { tradesTable } from "./trades";

export const tradeJournalTable = pgTable("trade_journal", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => usersTable.id, { onDelete: "cascade" }),
  tradeId: integer("trade_id").references(() => tradesTable.id, { onDelete: "set null" }),
  notes: text("notes"),
  emotionRating: integer("emotion_rating"),  // 1-5: 1=panic, 5=calm
  mistakeFlag: text("mistake_flag"),          // null | "fomo" | "revenge" | "overleverage" | "no_stop"
  lessonLearned: text("lesson_learned"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});
