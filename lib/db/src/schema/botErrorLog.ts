import { pgTable, text, serial, integer, timestamp } from "drizzle-orm/pg-core";
import { usersTable } from "./users";

export const botErrorLogTable = pgTable("bot_error_log", {
  id:         serial("id").primaryKey(),
  userId:     integer("user_id").references(() => usersTable.id, { onDelete: "set null" }),
  command:    text("command"),
  errorMsg:   text("error_msg").notNull(),
  category:   text("category"),   // unknown_command | execution_error | confidence_low
  resolved:   text("resolved").default("false"),
  createdAt:  timestamp("created_at").notNull().defaultNow(),
});
