import { pgTable, text, serial, integer, timestamp, jsonb } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { targetBoxesTable } from "./targetBoxes";

export const riskEventsTable = pgTable("risk_events", {
  id: serial("id").primaryKey(),
  targetBoxId: integer("target_box_id")
    .notNull()
    .references(() => targetBoxesTable.id, { onDelete: "cascade" }),
  eventType: text("event_type").notNull(),
  details: jsonb("details"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertRiskEventSchema = createInsertSchema(riskEventsTable).omit({
  id: true,
  createdAt: true,
});
export type InsertRiskEvent = z.infer<typeof insertRiskEventSchema>;
export type RiskEvent = typeof riskEventsTable.$inferSelect;
