/**
 * Proposal repository — CRUD for AJIKE's self-modification proposals.
 *
 * All DB operations for ai_code_proposals go here. The apply step (writing
 * files to disk) runs server-side when the admin approves a proposal.
 */
import { db } from "@workspace/db";
import { aiCodeProposals, type ProposedFile } from "@workspace/db/schema";
import { eq, desc, and } from "drizzle-orm";
import { logger } from "../lib/logger";
import fs from "node:fs/promises";
import path from "node:path";
import { execSync } from "node:child_process";

// Workspace root — 4 levels above this file's compiled output directory
// dist/ → api-server/ → artifacts/ → workspace/
const WORKSPACE_ROOT = path.resolve(__dirname, "../../../../");

// ── Create ───────────────────────────────────────────────────────────────────

export async function createProposal(params: {
  title: string;
  description: string;
  proposedFiles: ProposedFile[];
  requestedBy?: string;
}): Promise<number> {
  const [row] = await db
    .insert(aiCodeProposals)
    .values({
      title: params.title,
      description: params.description,
      proposedFiles: params.proposedFiles,
      requestedBy: params.requestedBy ?? "system",
      status: "pending",
    })
    .returning({ id: aiCodeProposals.id });
  if (!row) throw new Error("Failed to insert proposal");
  logger.info({ id: row.id, title: params.title }, "[Proposals] New proposal created");
  return row.id;
}

// ── Read ─────────────────────────────────────────────────────────────────────

export async function listProposals(status?: string) {
  const where = status ? eq(aiCodeProposals.status, status) : undefined;
  return db
    .select({
      id: aiCodeProposals.id,
      title: aiCodeProposals.title,
      description: aiCodeProposals.description,
      status: aiCodeProposals.status,
      requestedBy: aiCodeProposals.requestedBy,
      createdAt: aiCodeProposals.createdAt,
      reviewedAt: aiCodeProposals.reviewedAt,
      appliedAt: aiCodeProposals.appliedAt,
    })
    .from(aiCodeProposals)
    .where(where)
    .orderBy(desc(aiCodeProposals.createdAt));
}

export async function getProposal(id: number) {
  const [row] = await db
    .select()
    .from(aiCodeProposals)
    .where(eq(aiCodeProposals.id, id));
  return row ?? null;
}

// ── Update ───────────────────────────────────────────────────────────────────

export async function updateProposal(
  id: number,
  patch: { adminNotes?: string; proposedFiles?: ProposedFile[] },
) {
  const updates: Partial<typeof aiCodeProposals.$inferInsert> = {};
  if (patch.adminNotes !== undefined) updates.adminNotes = patch.adminNotes;
  if (patch.proposedFiles !== undefined) updates.proposedFiles = patch.proposedFiles;
  await db.update(aiCodeProposals).set(updates).where(
    and(eq(aiCodeProposals.id, id), eq(aiCodeProposals.status, "pending")),
  );
}

// ── Approve (apply to disk) ───────────────────────────────────────────────────

export async function approveProposal(id: number): Promise<{ filesWritten: string[] }> {
  const proposal = await getProposal(id);
  if (!proposal) throw new Error(`Proposal ${id} not found`);
  if (proposal.status !== "pending") {
    throw new Error(`Proposal ${id} is already ${proposal.status}`);
  }

  const files = proposal.proposedFiles as ProposedFile[];
  const written: string[] = [];

  for (const file of files) {
    // Sanitise the path — no traversal outside workspace root
    const abs = path.resolve(WORKSPACE_ROOT, file.path);
    if (!abs.startsWith(WORKSPACE_ROOT)) {
      throw new Error(`Rejected: path ${file.path} escapes workspace root`);
    }
    await fs.mkdir(path.dirname(abs), { recursive: true });
    await fs.writeFile(abs, file.content, "utf8");
    written.push(file.path);
    logger.info({ path: file.path }, "[Proposals] File written");
  }

  await db
    .update(aiCodeProposals)
    .set({ status: "approved", reviewedAt: new Date(), appliedAt: new Date() })
    .where(eq(aiCodeProposals.id, id));

  // Git-commit the written files so every AJIKE self-modification is version-controlled.
  // Failures are non-fatal — the files are already on disk even if git isn't available.
  try {
    const filePaths = written.join(" ");
    execSync(`git -C "${WORKSPACE_ROOT}" add ${filePaths}`, { stdio: "pipe" });
    execSync(
      `git -C "${WORKSPACE_ROOT}" commit -m "AJIKE proposal #${id}: ${proposal.title.slice(0, 72)}"`,
      { stdio: "pipe", env: { ...process.env, GIT_AUTHOR_NAME: "AJIKE", GIT_AUTHOR_EMAIL: "ajike@ajike.app", GIT_COMMITTER_NAME: "AJIKE", GIT_COMMITTER_EMAIL: "ajike@ajike.app" } },
    );
    logger.info({ id, filesWritten: written }, "[Proposals] Git commit created");
  } catch (gitErr) {
    logger.warn({ gitErr }, "[Proposals] Git commit skipped (not a git repo or no changes)");
  }

  logger.info({ id, filesWritten: written }, "[Proposals] Proposal approved and applied");
  return { filesWritten: written };
}

// ── Reject ────────────────────────────────────────────────────────────────────

export async function rejectProposal(id: number, adminNotes?: string) {
  await db
    .update(aiCodeProposals)
    .set({
      status: "rejected",
      reviewedAt: new Date(),
      ...(adminNotes ? { adminNotes } : {}),
    })
    .where(and(eq(aiCodeProposals.id, id), eq(aiCodeProposals.status, "pending")));
  logger.info({ id }, "[Proposals] Proposal rejected");
}
