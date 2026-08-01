/**
 * AI Code Proposals — AJIKE's self-modification queue.
 *
 * AJIKE can propose new capabilities as TypeScript files. Each proposal sits in
 * this table as "pending" until Omni-SAMA reviews, optionally edits the content,
 * and approves or rejects it in the admin console.
 *
 * On approval the API server writes the proposed files to disk. This way AJIKE
 * can propose her own expansions — new tools, skills, integrations — without
 * ever touching the codebase without human sign-off.
 */
import { pgTable, serial, text, jsonb, timestamp } from "drizzle-orm/pg-core";

export interface ProposedFile {
  path: string;        // relative to workspace root, e.g. "artifacts/api-server/src/bot/tools/crypto-news.ts"
  content: string;     // full file content (TypeScript source)
  isNew: boolean;      // true = new file, false = editing existing
}

export const aiCodeProposals = pgTable("ai_code_proposals", {
  id: serial("id").primaryKey(),

  /** Short, human-readable title of what this proposal adds or changes. */
  title: text("title").notNull(),

  /** Longer description — what it does, why, how to wire it up after applying. */
  description: text("description").notNull(),

  /** JSON array of {path, content, isNew} — the actual file payloads. */
  proposedFiles: jsonb("proposed_files").notNull().$type<ProposedFile[]>(),

  /**
   * Lifecycle status:
   *   pending  → just generated, awaiting admin review
   *   approved → admin approved; files have been written to disk
   *   rejected → admin rejected; no files written
   */
  status: text("status").notNull().default("pending"),

  /** Admin can leave notes before approving or rejecting. */
  adminNotes: text("admin_notes"),

  /** Who triggered this proposal — Telegram user ID (string) or "system". */
  requestedBy: text("requested_by"),

  createdAt: timestamp("created_at").defaultNow().notNull(),
  reviewedAt: timestamp("reviewed_at"),
  appliedAt: timestamp("applied_at"),
});
