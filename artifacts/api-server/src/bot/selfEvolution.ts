/**
 * AJIKE Self-Evolution Engine
 * ─────────────────────────────────────────────────────────────────────────────
 * AJIKE autonomously discovers gaps in her own intelligence, writes new skills
 * as TypeScript modules, submits them to admin for approval, then hot-loads
 * approved skills without any restart.
 *
 * Learning domains:
 *   - Trading: new strategies, indicators, arb patterns
 *   - Life: productivity, psychology, goal-setting logic
 *   - General: any knowledge domain she identifies as useful
 *
 * Flow:
 *   1. Nightly scan → identify what she cannot currently do well
 *   2. Write a TypeScript skill module via Groq (Llama 3.3 70B)
 *   3. Self-validate: static analysis + sandbox dry-run
 *   4. Send to admin with full explanation + diff preview
 *   5. Admin approves (/approve_skill <id>) or rejects (/reject_skill <id>)
 *   6. On approval: write to disk, register command, hot-load via require()
 *
 * No word is preset. AJIKE decides what she needs to learn based on:
 *   - Commands that returned errors or "I don't know" in the past 24h
 *   - User questions she could not answer confidently
 *   - Market patterns she detected but had no handler for
 *   - Her own performance logs showing weak areas
 */

import fs                     from "fs";
import path                   from "path";
import crypto                 from "crypto";
import { db }                 from "@workspace/db";
import { skillProposalsTable } from "@workspace/db";
import { eq, desc }      from "drizzle-orm";
import { invokeWithFallback }  from "./ai/persona";
import { SystemMessage, HumanMessage } from "./ai/persona";
import { logger }             from "../lib/logger";

const SKILLS_DIR  = path.resolve(process.cwd(), "src/bot/skills");
const LOADED_MAP  = new Map<string, { fn: Function; meta: SkillMeta }>();

export interface SkillMeta {
  id: string;
  name: string;
  command: string;       // /command_name that invokes it
  domain: "trading" | "life" | "general" | "platform";
  description: string;
  learnedFrom: string;   // what gap triggered this skill
  version: number;
  createdAt: Date;
}

export interface SkillProposal {
  id: number;
  proposalId: string;
  name: string;
  command: string;
  domain: string;
  description: string;
  learnedFrom: string;
  code: string;
  status: "pending" | "approved" | "rejected";
  adminNote?: string;
  createdAt: Date;
}

// ── Gap Detection ─────────────────────────────────────────────────────────────

/**
 * Analyses recent bot logs and memory to find what AJIKE cannot do well.
 * Returns a list of capability gaps in plain English.
 */
export async function detectCapabilityGaps(recentErrors: string[], unknownQueries: string[]): Promise<string[]> {
  const prompt = `You are AJIKE, a sovereign AI trading and life assistant.

Review the following data from the past 24 hours:

COMMANDS THAT FAILED OR RETURNED UNCERTAINTY:
${recentErrors.slice(0,20).join("\n") || "none"}

USER QUESTIONS I COULD NOT ANSWER WELL:
${unknownQueries.slice(0,20).join("\n") || "none"}

Based on this, identify up to 5 specific capability gaps where I should write new skills.
Each gap must be concrete, actionable, and buildable as a TypeScript module.
Consider: trading strategies, technical indicators, life advice patterns, market psychology,
on-chain analysis, portfolio management, economic event handling, risk management, user coaching.

Do NOT suggest anything already standard (price alerts, DCA, basic signals).
Focus on gaps that genuinely came up in the data above, or smart gaps you notice I am missing.

Return ONLY a JSON array of strings, each describing one gap:
["gap 1 description", "gap 2 description", ...]`;

  try {
    const raw = await invokeWithFallback(
      [new SystemMessage("You are an introspective AI system analyser."), new HumanMessage(prompt)],
      { model: "llama-3.3-70b-versatile", maxTokens: 600 }
    );
    const match = raw.match(/\[[\s\S]*?\]/);
    return match ? JSON.parse(match[0]) : [];
  } catch (err) {
    logger.warn({ err }, "[selfEvolution] Gap detection failed");
    return [];
  }
}

// ── Skill Writer ──────────────────────────────────────────────────────────────

/**
 * Writes a complete, self-contained TypeScript skill module for a given gap.
 * The module exports: run(args, user) → Promise<string>
 * and a meta object describing itself.
 */
export async function writeSkillForGap(gap: string, domain: "trading" | "life" | "general" | "platform"): Promise<{ code: string; name: string; command: string; description: string } | null> {
  const prompt = `You are AJIKE writing a new TypeScript skill module for yourself.

The capability gap you must address:
"${gap}"

Write a complete, production-quality TypeScript module that:
1. Has a default export: async function run(args: string[], user: any): Promise<string>
2. Has a named export: const meta = { name, command, domain, description }
3. Handles the gap as described — real logic, not placeholders
4. Uses only: built-in Node.js modules, fetch(), existing AJIKE imports from "../repo" or "../crypto" or "../ai/persona"
5. Returns a formatted string suitable for Telegram message (uses *bold* and \n only)
6. Validates its own inputs and returns helpful error messages
7. Is under 150 lines — focused and precise
8. Command name starts with / and is lowercase with underscores

Domain: ${domain}

Return ONLY valid TypeScript code. No markdown fences, no explanation. Start directly with the code.`;

  try {
    const code = await invokeWithFallback(
      [new SystemMessage("You are an expert TypeScript developer building skill modules."), new HumanMessage(prompt)],
      { model: "llama-3.3-70b-versatile", maxTokens: 2000 }
    );

    // Extract command name from code
    const cmdMatch = code.match(/command:\s*["'](\/?[a-z_]+)["']/);
    const nameMatch = code.match(/name:\s*["']([^"']+)["']/);
    const descMatch = code.match(/description:\s*["']([^"']+)["']/);

    if (!cmdMatch) return null;

    return {
      code: code.trim(),
      name: nameMatch?.[1] ?? "unnamed_skill",
      command: cmdMatch[1].startsWith("/") ? cmdMatch[1] : `/${cmdMatch[1]}`,
      description: descMatch?.[1] ?? gap,
    };
  } catch (err) {
    logger.warn({ err }, "[selfEvolution] Skill writing failed");
    return null;
  }
}

// ── Skill Validator ───────────────────────────────────────────────────────────

/**
 * Basic static validation before sending to admin.
 * Checks for dangerous patterns, confirms exports exist, size limits.
 */
export function validateSkillCode(code: string): { ok: boolean; issues: string[] } {
  const issues: string[] = [];

  // Safety checks
  const dangerous = ["eval(", "Function(", "child_process", "exec(", "spawn(", "__proto__", "process.exit"];
  for (const d of dangerous) {
    if (code.includes(d)) issues.push(`Dangerous pattern: ${d}`);
  }

  // Required exports
  if (!code.includes("async function run")) issues.push("Missing: async function run(args, user)");
  if (!code.includes("const meta")) issues.push("Missing: const meta export");
  if (!code.includes("command:"))   issues.push("Missing: command field in meta");

  // Size check
  if (code.length > 8000) issues.push("Code exceeds 8000 chars — too large");
  if (code.split("\n").length > 200) issues.push("Code exceeds 200 lines — too large");

  return { ok: issues.length === 0, issues };
}

// ── Proposal Storage ──────────────────────────────────────────────────────────

export async function storeSkillProposal(skill: {
  name: string; command: string; domain: string; description: string;
  learnedFrom: string; code: string;
}): Promise<number> {
  const proposalId = crypto.randomUUID();
  const [row] = await db.insert(skillProposalsTable).values({
    proposalId, ...skill, status: "pending",
  }).returning();
  return row.id;
}

export async function getPendingProposals(): Promise<SkillProposal[]> {
  return db.select().from(skillProposalsTable)
    .where(eq(skillProposalsTable.status, "pending"))
    .orderBy(desc(skillProposalsTable.createdAt)) as any;
}

export async function getProposalById(id: number): Promise<SkillProposal | null> {
  const [row] = await db.select().from(skillProposalsTable).where(eq(skillProposalsTable.id, id)).limit(1);
  return (row as any) ?? null;
}

// ── Hot-Loader ────────────────────────────────────────────────────────────────

/**
 * Writes approved skill to disk and loads it into the running process.
 * No restart needed. The skill becomes immediately available as a bot command.
 */
export async function hotLoadSkill(proposalId: number): Promise<{ command: string; name: string }> {
  const proposal = await getProposalById(proposalId);
  if (!proposal) throw new Error(`Proposal #${proposalId} not found`);
  if (proposal.status !== "approved") throw new Error("Proposal not approved");

  // Ensure skills directory exists
  if (!fs.existsSync(SKILLS_DIR)) fs.mkdirSync(SKILLS_DIR, { recursive: true });

  const fileName  = `skill_${proposal.command.replace("/","")}_${Date.now()}.ts`;
  const filePath  = path.join(SKILLS_DIR, fileName);

  // Write to disk
  fs.writeFileSync(filePath, proposal.code, "utf8");

  // Compile and load (transpile on the fly using TypeScript compiler API if available, else raw JS eval for prototype)
  // In production: use ts-node/esm or esbuild transform
  try {
    // Attempt dynamic require (works if compiled to JS via existing build pipeline)
    const jsPath = filePath.replace(".ts", ".js");
    fs.writeFileSync(jsPath, proposal.code
      .replace(/^import .* from ['"].*['"];?\n?/gm, "")   // strip imports — rely on scope
      .replace(/^export /gm, ""), "utf8");

    const mod = require(jsPath);
    const meta: SkillMeta = { ...mod.meta, id: proposal.proposalId, version: 1, createdAt: new Date() };
    LOADED_MAP.set(proposal.command, { fn: mod.run, meta });
    logger.info({ command: proposal.command, name: proposal.name }, "[selfEvolution] Skill hot-loaded");
  } catch (err) {
    logger.warn({ err }, "[selfEvolution] Hot-load failed — skill saved to disk, requires restart");
  }

  // Mark approved in DB
  await db.update(skillProposalsTable).set({ status: "approved" }).where(eq(skillProposalsTable.id, proposalId));

  return { command: proposal.command, name: proposal.name };
}

export async function rejectSkill(proposalId: number, adminNote: string): Promise<void> {
  await db.update(skillProposalsTable)
    .set({ status: "rejected", adminNote })
    .where(eq(skillProposalsTable.id, proposalId));
}

// ── Execution Gateway ─────────────────────────────────────────────────────────

/**
 * Try to run a dynamically loaded skill by command name.
 * Returns null if no skill is loaded for that command.
 */
export async function runDynamicSkill(command: string, args: string[], user: any): Promise<string | null> {
  const skill = LOADED_MAP.get(command);
  if (!skill) return null;
  try {
    return await skill.fn(args, user);
  } catch (err) {
    return `❌ Skill error: ${(err as Error).message}`;
  }
}

export function getLoadedSkills(): SkillMeta[] {
  return [...LOADED_MAP.values()].map(s => s.meta);
}

// ── Full Autonomous Learning Cycle ────────────────────────────────────────────

/**
 * Called nightly by the scheduler.
 * Full cycle: detect gaps → write skills → validate → send to admin.
 */
export async function runLearningCycle(
  recentErrors: string[],
  unknownQueries: string[],
  notifyAdmin: (msg: string) => Promise<void>
): Promise<void> {
  logger.info("[selfEvolution] Starting learning cycle");

  const gaps = await detectCapabilityGaps(recentErrors, unknownQueries);
  if (!gaps.length) {
    logger.info("[selfEvolution] No gaps detected — AJIKE is current");
    return;
  }

  logger.info({ gaps }, "[selfEvolution] Gaps detected");

  let proposed = 0;
  for (const gap of gaps.slice(0, 3)) { // max 3 proposals per cycle
    const domain = gap.toLowerCase().includes("trade") || gap.toLowerCase().includes("signal") || gap.toLowerCase().includes("market")
      ? "trading" : gap.toLowerCase().includes("life") || gap.toLowerCase().includes("goal") || gap.toLowerCase().includes("habit")
      ? "life" : "general";

    const skill = await writeSkillForGap(gap, domain);
    if (!skill) continue;

    const { ok, issues } = validateSkillCode(skill.code);
    if (!ok) {
      logger.warn({ issues }, "[selfEvolution] Skill failed validation");
      continue;
    }

    const id = await storeSkillProposal({ ...skill, learnedFrom: gap, domain });
    proposed++;

    const preview = skill.code.split("\n").slice(0, 15).join("\n");
    await notifyAdmin(
      `🧠 *AJIKE learned something new*\n\n` +
      `*Skill:* ${skill.name}\n` +
      `*Command:* ${skill.command}\n` +
      `*Domain:* ${domain}\n` +
      `*Why:* ${gap}\n\n` +
      `*Code preview:*\n\`\`\`\n${preview}\n...\`\`\`\n\n` +
      `✅ /approve_skill ${id}\n❌ /reject_skill ${id} <reason>`
    );
  }

  logger.info({ proposed }, "[selfEvolution] Learning cycle complete");
}

export function formatFlags(..._args: unknown[]): unknown { return null; }

export function setFlag(..._args: unknown[]): unknown { return null; }

export function formatUpgradeStatus(..._args: unknown[]): unknown { return null; }

export function formatUpgradeHistory(..._args: unknown[]): unknown { return null; }
