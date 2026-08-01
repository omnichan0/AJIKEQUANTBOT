import { pgTable, serial, integer, text, timestamp, boolean, jsonb } from "drizzle-orm/pg-core";
import { usersTable } from "./users";

// Project workspace — AJIKE generates full projects (code, essays, screenplays, etc.)
// Users can browse, read, edit, and download. AJIKE can edit her own work.
export const projectsTable = pgTable("ajike_projects", {
  id: serial("id").primaryKey(),
  userId: integer("user_id")
    .notNull()
    .references(() => usersTable.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  // "essay" | "screenplay" | "textbook" | "novel" | "coding" | "business" | "syllabus" | "research" | "custom"
  category: text("category").notNull().default("custom"),
  // "text" = single document | "zip" = multi-file project
  type: text("type").notNull().default("text"),
  // For text projects: the full content
  content: text("content"),
  // For zip/code projects: JSON array of { path, content, language }
  files: jsonb("files"),
  // Tags for search
  tags: text("tags"),
  // Whether this project is starred/favorited
  starred: boolean("starred").notNull().default(false),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

// Project edit history — tracks every edit AJIKE or user makes
export const projectEditsTable = pgTable("ajike_project_edits", {
  id: serial("id").primaryKey(),
  projectId: integer("project_id")
    .notNull()
    .references(() => projectsTable.id, { onDelete: "cascade" }),
  // "ajike" | "user" — who made the edit
  editedBy: text("edited_by").notNull().default("ajike"),
  // Natural language instruction that caused the edit
  instruction: text("instruction"),
  // For file projects: which file was edited
  filePath: text("file_path"),
  // What changed (summary)
  changeSummary: text("change_summary"),
  // Snapshot of content before edit
  beforeContent: text("before_content"),
  // Snapshot of content after edit
  afterContent: text("after_content"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});
