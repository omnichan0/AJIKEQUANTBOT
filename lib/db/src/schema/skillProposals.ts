import { pgTable, text, serial, integer, timestamp } from "drizzle-orm/pg-core";

export const skillProposalsTable = pgTable("skill_proposals", {
  id:           serial("id").primaryKey(),
  proposalId:   text("proposal_id").notNull().unique(),
  name:         text("name").notNull(),
  command:      text("command").notNull(),
  domain:       text("domain").notNull(),          // trading | life | general | platform
  description:  text("description").notNull(),
  learnedFrom:  text("learned_from").notNull(),    // the gap that triggered this skill
  code:         text("code").notNull(),            // full TypeScript source
  status:       text("status").notNull().default("pending"), // pending | approved | rejected
  adminNote:    text("admin_note"),
  approvedAt:   timestamp("approved_at"),
  rejectedAt:   timestamp("rejected_at"),
  createdAt:    timestamp("created_at").notNull().defaultNow(),
});
