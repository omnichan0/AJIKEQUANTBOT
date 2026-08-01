
import { Router } from "express";
import { exec }   from "child_process";
import { db }     from "@workspace/db";
import { sql }    from "drizzle-orm";
import { requireTelegramWebApp } from "../lib/telegramAuth";


const router = Router();

const ADMIN_CHAT_ID = parseInt(process.env["TELEGRAM_ADMIN_CHAT_ID"] ?? "0");

function isAdmin(ctx: any): boolean {
  return ctx.telegramUser?.id === ADMIN_CHAT_ID || ctx.telegramUser?.isAdmin;
}

// ── GET /admin/deploy-info ────────────────────────────────────────────────────
router.get("/admin/deploy-info", requireTelegramWebApp, (req, res) => {
  if (!isAdmin(req)) return res.status(403).json({ error: "Admin only" });
  res.json({
    commit: process.env["REPLIT_GIT_COMMIT"] ?? "dev",
    branch: process.env["REPLIT_GIT_BRANCH"] ?? "main",
    deployedAt: process.env["REPLIT_BUILD_START_TIME"] ?? new Date().toISOString(),
    uptime: `${Math.round(process.uptime() / 3600)}h ${Math.round((process.uptime() % 3600) / 60)}m`,
    nodeVersion: process.version,
    env: process.env["NODE_ENV"] ?? "production",
  });
});

// ── POST /admin/deploy — trigger Replit deploy hook ───────────────────────────
router.post("/admin/deploy", requireTelegramWebApp, async (req, res) => {
  if (!isAdmin(req)) return res.status(403).json({ error: "Admin only" });
  const hookUrl = process.env["REPLIT_DEPLOY_HOOK_URL"];
  if (!hookUrl) return res.json({ ok: false, message: "REPLIT_DEPLOY_HOOK_URL not set" });
  try {
    const r = await fetch(hookUrl, { method: "GET", signal: AbortSignal.timeout(10_000) });
    res.json({ ok: r.ok, message: r.ok ? "Deploy triggered successfully" : "Replit returned error" });
  } catch (err) {
    res.json({ ok: false, message: String(err) });
  }
});

// ── POST /admin/exec — safe shell command execution ───────────────────────────
const SAFE_PATTERNS = [/^uptime$/, /^df -h$/, /^free -h$/, /^ps aux/, /^node --version$/, /^cat package\.json$/, /^pnpm list/, /^echo /];

router.post("/admin/exec", requireTelegramWebApp, async (req, res) => {
  if (!isAdmin(req)) return res.status(403).json({ error: "Admin only" });
  const { cmd } = req.body as { cmd: string };
  if (!SAFE_PATTERNS.some(p => p.test(cmd.trim()))) {
    return res.json({ stderr: "Command not in safe list.", stdout: "" });
  }
  exec(cmd, { timeout: 5000, cwd: process.cwd() }, (err, stdout, stderr) => {
    res.json({ stdout: stdout ?? "", stderr: stderr ?? "", error: err?.message });
  });
});

// ── GET /admin/db-stats — table row counts ────────────────────────────────────
router.get("/admin/db-stats", requireTelegramWebApp, async (req, res, next) => {
  if (!isAdmin(req)) return res.status(403).json({ error: "Admin only" });
  try {
    const tables = ["users","subscriptions","trades","target_boxes","memories","price_alerts","dca_orders","skill_proposals","api_keys","whale_wallets"];
    const stats = await Promise.all(tables.map(async t => {
      try {
        const [row] = await db.execute(sql`SELECT count(*) as cnt FROM ${sql.raw(t)}`) as any;
        return { table: t, rows: Number(row?.cnt ?? 0), lastUpdated: new Date().toISOString() };
      } catch { return { table: t, rows: 0, lastUpdated: "-" }; }
    }));
    res.json({ tables: stats });
  } catch (err) { next(err); }
});

// ── POST /admin/db-query — read-only SQL ─────────────────────────────────────
router.post("/admin/db-query", requireTelegramWebApp, async (req, res, _next) => {
  if (!isAdmin(req)) return res.status(403).json({ error: "Admin only" });
  const { sql: query } = req.body as { sql: string };
  const lower = query.trim().toLowerCase();
  if (!lower.startsWith("select")) return res.json({ error: "Only SELECT queries allowed" });
  try {
    const rows = await db.execute(sql.raw(query)) as unknown as any[];
    res.json({ rows: rows.slice(0, 100) });
  } catch (err) {
    res.json({ error: (err as Error).message });
  }
});

export default router;
