/**
 * AJIKE Build — Developer API routes for the mini app Build tab
 * 
 * Provides file system, terminal, and project management endpoints
 * that the Build tab in the mini app calls.
 */

import { Router, type IRouter, type Request, type Response } from "express";
import { getOrCreateUser } from "../bot/repo";
import { isAdminId } from "../lib/adminHelper";
import { requireTelegramWebApp } from "../lib/telegramAuth";
import {
  writeFileToWorkspace, readFileFromWorkspace, deleteFileFromWorkspace,
  listFilesInWorkspace, createDirectory, executeCommand, installPackages,
  gitInit, gitCommit, buildProject, runTests, scaffoldProject,
  exportProjectZip, listProjects, aiCode, getProjectWorkspace,
} from "../bot/ai/devTools";

import { generateFullStackApp, designArchitecture } from "../bot/ai/fullStackBuilder";
import { logger } from "../lib/logger";

const router: IRouter = Router();

// ── Auth middleware ──────────────────────────────────────────────────────────
async function getUid(req: Request): Promise<number | null> {
  try {
    // Use the telegramUser injected by requireTelegramWebApp middleware
    const tgUser = (req as any).telegramUser;
    if (!tgUser) return null;
    const { user } = await getOrCreateUser(tgUser.id, tgUser.username, tgUser.first_name);
    return user?.id ?? null;
  } catch {
    return null;
  }
}

// ── GET /api/dev/projects — list all projects ────────────────────────────────
router.get("/api/dev/projects", requireTelegramWebApp, async (req: Request, res: Response) => {
  const uid = await getUid(req);
  if (!uid) return res.status(401).json({ error: "Unauthorized" });
  try {
    const projects = await listProjects(uid);
    res.json({ projects });
  } catch (err) {
    res.status(500).json({ error: "Failed to list projects" });
  }
});

// ── GET /api/dev/ls — list files in project ──────────────────────────────────
router.get("/api/dev/ls", requireTelegramWebApp, async (req: Request, res: Response) => {
  const uid = await getUid(req);
  if (!uid) return res.status(401).json({ error: "Unauthorized" });
  const { project, path } = req.query;
  if (typeof project !== "string") return res.status(400).json({ error: "Missing project" });
  try {
    const result = await listFilesInWorkspace(uid, project, typeof path === "string" ? path : undefined);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: "Failed to list files" });
  }
});

// ── GET /api/dev/read — read file content ──────────────────────────────────────
router.get("/api/dev/read", requireTelegramWebApp, async (req: Request, res: Response) => {
  const uid = await getUid(req);
  if (!uid) return res.status(401).json({ error: "Unauthorized" });
  const { project, path } = req.query;
  if (typeof project !== "string" || typeof path !== "string") return res.status(400).json({ error: "Missing params" });
  try {
    const result = await readFileFromWorkspace(uid, project, path);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: "Failed to read file" });
  }
});

// ── POST /api/dev/write — write file ─────────────────────────────────────────
router.post("/api/dev/write", requireTelegramWebApp, async (req: Request, res: Response) => {
  const uid = await getUid(req);
  if (!uid) return res.status(401).json({ error: "Unauthorized" });
  const { project, path, content } = req.body;
  if (!project || !path) return res.status(400).json({ error: "Missing params" });
  try {
    const result = await writeFileToWorkspace(uid, project, path, content ?? "");
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: "Failed to write file" });
  }
});

// ── POST /api/dev/rm — delete file ───────────────────────────────────────────
router.post("/api/dev/rm", requireTelegramWebApp, async (req: Request, res: Response) => {
  const uid = await getUid(req);
  if (!uid) return res.status(401).json({ error: "Unauthorized" });
  const { project, path } = req.body;
  if (!project || !path) return res.status(400).json({ error: "Missing params" });
  try {
    const result = await deleteFileFromWorkspace(uid, project, path);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: "Failed to delete file" });
  }
});

// ── POST /api/dev/mkdir — create directory ────────────────────────────────────
router.post("/api/dev/mkdir", requireTelegramWebApp, async (req: Request, res: Response) => {
  const uid = await getUid(req);
  if (!uid) return res.status(401).json({ error: "Unauthorized" });
  const { project, path } = req.body;
  if (!project || !path) return res.status(400).json({ error: "Missing params" });
  try {
    const result = await createDirectory(uid, project, path);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: "Failed to create directory" });
  }
});

// ── POST /api/dev/exec — execute command ─────────────────────────────────────
router.post("/api/dev/exec", requireTelegramWebApp, async (req: Request, res: Response) => {
  const uid = await getUid(req);
  if (!uid) return res.status(401).json({ error: "Unauthorized" });
  const { project, command } = req.body;
  if (!project || !command) return res.status(400).json({ error: "Missing params" });
  try {
    const result = await executeCommand(uid, project, command);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: "Failed to execute command" });
  }
});

// ── POST /api/dev/install — install packages ──────────────────────────────────
router.post("/api/dev/install", requireTelegramWebApp, async (req: Request, res: Response) => {
  const uid = await getUid(req);
  if (!uid) return res.status(401).json({ error: "Unauthorized" });
  const { project, manager, packages } = req.body;
  if (!project || !packages) return res.status(400).json({ error: "Missing params" });
  try {
    const result = await installPackages(uid, project, packages, manager ?? "npm");
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: "Failed to install packages" });
  }
});

// ── POST /api/dev/git — git operations ────────────────────────────────────────
router.post("/api/dev/git", requireTelegramWebApp, async (req: Request, res: Response) => {
  const uid = await getUid(req);
  if (!uid) return res.status(401).json({ error: "Unauthorized" });
  const { project, action, message } = req.body;
  if (!project || !action) return res.status(400).json({ error: "Missing params" });
  try {
    let result;
    if (action === "init") result = await gitInit(uid, project);
    else if (action === "commit") result = await gitCommit(uid, project, message ?? "Update");
    else return res.status(400).json({ error: "Unknown git action" });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: "Git operation failed" });
  }
});

// ── POST /api/dev/build — build project ──────────────────────────────────────
router.post("/api/dev/build", requireTelegramWebApp, async (req: Request, res: Response) => {
  const uid = await getUid(req);
  if (!uid) return res.status(401).json({ error: "Unauthorized" });
  const { project, command } = req.body;
  if (!project) return res.status(400).json({ error: "Missing params" });
  try {
    const result = await buildProject(uid, project, command ?? "npm run build");
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: "Build failed" });
  }
});

// ── POST /api/dev/test — run tests ──────────────────────────────────────────────
router.post("/api/dev/test", requireTelegramWebApp, async (req: Request, res: Response) => {
  const uid = await getUid(req);
  if (!uid) return res.status(401).json({ error: "Unauthorized" });
  const { project, command } = req.body;
  if (!project) return res.status(400).json({ error: "Missing params" });
  try {
    const result = await runTests(uid, project, command ?? "npm test");
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: "Tests failed" });
  }
});

// ── POST /api/dev/scaffold — scaffold project ──────────────────────────────────
router.post("/api/dev/scaffold", requireTelegramWebApp, async (req: Request, res: Response) => {
  const uid = await getUid(req);
  if (!uid) return res.status(401).json({ error: "Unauthorized" });
  const { project, template } = req.body;
  if (!project || !template) return res.status(400).json({ error: "Missing params" });
  try {
    const result = await scaffoldProject(uid, project, template);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: "Scaffold failed" });
  }
});

// ── POST /api/dev/aicode — AI code generation ─────────────────────────────────
router.post("/api/dev/aicode", requireTelegramWebApp, async (req: Request, res: Response) => {
  const uid = await getUid(req);
  if (!uid) return res.status(401).json({ error: "Unauthorized" });
  const { project, instruction, filePath } = req.body;
  if (!project || !instruction) return res.status(400).json({ error: "Missing params" });
  try {
    const result = await aiCode(uid, project, instruction, filePath);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: "AI code generation failed" });
  }
});

// ── POST /api/dev/create-from-prompt — create project from natural language ────
router.post("/api/dev/create-from-prompt", requireTelegramWebApp, async (req: Request, res: Response) => {
  const uid = await getUid(req);
  if (!uid) return res.status(401).json({ error: "Unauthorized" });
  const { prompt } = req.body;
  if (!prompt) return res.status(400).json({ error: "Missing prompt" });
  try {
    // Design architecture first
    const arch = await designArchitecture(prompt);
    const safeName = arch.appName.replace(/[^a-z0-9_-]/gi, "").slice(0, 50) || "project";

    // Create workspace
    await getProjectWorkspace(uid, safeName);

    // Generate the full app
    const app = await generateFullStackApp(prompt);

    // Write all files to workspace
    for (const file of app.files) {
      await writeFileToWorkspace(uid, safeName, file.path, file.content);
    }

    res.json({ ok: true, project: safeName, fileCount: app.fileCount, totalLines: app.totalLines });
  } catch (err) {
    logger.error({ err }, "Create from prompt failed");
    res.status(500).json({ error: "Project creation failed", message: err instanceof Error ? err.message : "unknown" });
  }
});

// ── GET /api/dev/export — export project as ZIP ────────────────────────────────
router.get("/api/dev/export", requireTelegramWebApp, async (req: Request, res: Response) => {
  const uid = await getUid(req);
  if (!uid) return res.status(401).json({ error: "Unauthorized" });
  const { project } = req.query;
  if (typeof project !== "string") return res.status(400).json({ error: "Missing project" });
  try {
    const result = await exportProjectZip(uid, project);
    if (result.ok && result.buffer) {
      res.setHeader("Content-Type", "application/zip");
      res.setHeader("Content-Disposition", `attachment; filename="${project}.zip"`);
      res.send(result.buffer);
    } else {
      res.status(500).json({ error: result.message });
    }
  } catch (err) {
    res.status(500).json({ error: "Export failed" });
  }
});

// ── GET /api/dev/preview — preview project ────────────────────────────────────
router.get("/api/dev/preview", requireTelegramWebApp, async (req: Request, res: Response) => {
  const uid = await getUid(req);
  if (!uid) return res.status(401).json({ error: "Unauthorized" });
  const { project } = req.query;
  if (typeof project !== "string") return res.status(400).json({ error: "Missing project" });
  // For now, return info about how to preview
  res.json({
    url: null,
    message: "Preview requires a running dev server. Use the Terminal tab to start one.",
  });
});

// ── POST /api/dev/deploy — deploy to Replit (admin only) ───────────────────────
router.post("/api/dev/deploy", requireTelegramWebApp, async (req: Request, res: Response) => {
  const uid = await getUid(req);
  if (!uid) return res.status(401).json({ error: "Unauthorized" });
  const admin = await isAdminId(uid);
  if (!admin) return res.status(403).json({ error: "Admin only" });
  const { project } = req.body;
  if (!project) return res.status(400).json({ error: "Missing project" });
  try {
    const hookUrl = process.env["REPLIT_DEPLOY_HOOK_URL"];
    if (hookUrl) {
      await fetch(hookUrl, { method: "POST" });
      res.json({ ok: true, message: "Deploy triggered" });
    } else {
      res.json({ ok: false, message: "No deploy hook configured" });
    }
  } catch (err) {
    res.status(500).json({ error: "Deploy failed" });
  }
});

export default router;
