import { pgTable, serial, integer, text, timestamp, boolean } from "drizzle-orm/pg-core";

/**
 * iMessageLinks — maps a user's iPhone number to their AJIKE account.
 * Activation flow identical to WhatsApp: user gets a code → texts it to
 * the AJIKE iMessage number → webhook confirms → account linked.
 */
export const iMessageLinksTable = pgTable("imessage_links", {
  id:           serial("id").primaryKey(),
  userId:       integer("user_id").notNull().unique(),   // FK → users.id
  phone:        text("phone"),                           // E.164 e.g. +12025551234
  linkCode:     text("link_code").unique(),              // e.g. AJK-IM-000042
  linkedAt:     timestamp("linked_at"),
  isActive:     boolean("is_active").notNull().default(false),
  createdAt:    timestamp("created_at").notNull().defaultNow(),
});
