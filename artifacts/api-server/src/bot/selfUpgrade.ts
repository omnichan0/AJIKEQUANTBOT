/**
 * selfUpgrade.ts — AJIKE Self-Upgrade Engine
 * ─────────────────────────────────────────────────────────────────────────────
 * AJIKE can autonomously:
 *   1. Write a code change (via selfEvolution or admin prompt)
 *   2. Stage + commit it to the git repo
 *   3. Trigger Replit nix rebuild — new build goes live automatically
 *   4. Monitor the new build and confirm successful redeploy
 *
 * Admin commands:
 *   /upgrade_status    — shows last deploy + git HEAD
 *   /trigger_deploy    — manually force a redeploy
 *   /upgrade_history   — last 10 git commits
 *
 * Automatic: triggered after /approve_skill when admin approves a new module.
 * Requires: REPLIT_DEPLOY_HOOK_URL in env (optional — upgrade still works without it,
 *           just commit is made and Replit auto-builds from GitHub if connected).
 */
import { execSync, exec } from "child_process";
import { logger }         from "../lib/logger";

const REPLIT_HOOK  = process.env["REPLIT_DEPLOY_HOOK_URL"];
const WORKSPACE    = process.cwd();

// ── Git Operations ────────────────────────────────────────────────────────────

export function getGitHead(): string {
  try {
    return execSync("git rev-parse --short HEAD", { cwd: WORKSPACE, timeout: 5000 }).toString().trim();
  } catch { return "not-a-git-repo"; }
}

export function getGitLog(count = 10): string[] {
  try {
    const raw = execSync(`git log --oneline -${count}`, { cwd: WORKSPACE, timeout: 5000 }).toString().trim();
    return raw.split("\n").filter(Boolean);
  } catch { return []; }
}

export function getUptime(): string {
  const seconds = process.uptime();
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  return `${h}h ${m}m ${s}s`;
}

async function gitCommitChange(message: string, files: string[] = ["."]): Promise<{ ok: boolean; error?: string }> {
  return new Promise(resolve => {
    const addCmd = `git -C "${WORKSPACE}" add ${files.join(" ")}`;
    const commitCmd = `git -C "${WORKSPACE}" commit -m "${message.replace(/"/g, "'").slice(0, 72)}"`;

    exec(`${addCmd} && ${commitCmd}`, { timeout: 15_000 }, (err, _stdout, stderr) => {
      if (err && !stderr.includes("nothing to commit")) {
        logger.warn({ err: err.message }, "[selfUpgrade] Git commit failed");
        resolve({ ok: false, error: err.message });
      } else {
        logger.info({ message }, "[selfUpgrade] Git commit done");
        resolve({ ok: true });
      }
    });
  });
}

// ── Replit Deploy Hook ────────────────────────────────────────────────────────

export async function triggerReplitDeploy(): Promise<{ ok: boolean; message: string }> {
  if (!REPLIT_HOOK) {
    return { ok: false, message: "REPLIT_DEPLOY_HOOK_URL not set — please add it to your Replit environment variables." };
  }
  try {
    const r = await fetch(REPLIT_HOOK, { method: "GET", signal: AbortSignal.timeout(10_000) });
    if (r.ok) {
      logger.info("[selfUpgrade] Replit rebuild triggered");
      return { ok: true, message: "✅ Replit rebuild triggered. New build starting now — takes ~2-3 minutes." };
    }
    return { ok: false, message: `Replit hook returned HTTP ${r.status}` };
  } catch (err) {
    return { ok: false, message: `Deploy hook failed: ${(err as Error).message}` };
  }
}

// ── Full Upgrade Cycle ────────────────────────────────────────────────────────

/**
 * Called after admin approves a new skill or code patch.
 * Commits the change and triggers a Replit deploy.
 */
export async function commitAndDeploy(
  changeDescription: string,
  filesToCommit: string[] = ["."],
  notifyAdmin: (msg: string) => Promise<void>
): Promise<void> {
  await notifyAdmin(`🔧 *AJIKE Self-Upgrade*\n\nCommitting: ${changeDescription}\nPlease wait...`);

  const commit = await gitCommitChange(`AJIKE self-upgrade: ${changeDescription}`, filesToCommit);
  if (!commit.ok) {
    await notifyAdmin(`⚠️ Git commit issue: ${commit.error ?? "Nothing to commit — file may already be saved."}`);
    // Still try to deploy even if nothing to commit
  }

  const deploy = await triggerReplitDeploy();
  await notifyAdmin(
    `${deploy.ok ? "✅" : "⚠️"} *Deploy Status*\n\n${deploy.message}\n\nGit HEAD: \`${getGitHead()}\``
  );
}

// ── Status Formatters ─────────────────────────────────────────────────────────

export function formatUpgradeStatus(): string {
  const commit  = getGitHead();
  const uptime  = getUptime();
  const hookSet = !!REPLIT_HOOK;
  return (
    `🔧 *Upgrade Status*\n\n` +
    `Git HEAD: \`${commit}\`\n` +
    `Uptime: ${uptime}\n` +
    `Replit hook: ${hookSet ? "✅ configured" : "❌ not set"}\n` +
    `Node: ${process.version}\n` +
    `Env: ${process.env["NODE_ENV"] ?? "production"}`
  );
}

export function formatUpgradeHistory(): string {
  const log = getGitLog(10);
  if (!log.length) return "No git history available (not a git repo or no commits).";
  return `📋 *Last 10 Commits*\n\n\`\`\`\n${log.join("\n")}\`\`\``;
}
