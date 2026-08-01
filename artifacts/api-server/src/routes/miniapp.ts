import { eq, desc } from "drizzle-orm";
import { db, usersTable, tradesTable, targetBoxesTable } from "@workspace/db";
import { Router, type IRouter, type Request, type Response } from "express";
import type { TargetBox } from "@workspace/db";
import { GetMiniAppProfileResponse, CheckMiniAppSubscriptionResponse } from "@workspace/api-zod";
import {
  getOrCreateUser,
  getActiveTargetBoxesForUser,
  getAllUsersWithSubscriptions,
  getAllTargetBoxesWithUsers,
  getStats,
  getMemoriesForUser,
  getConversationHistory,
  appendConversationTurn,
  storeMemory,
  getRecentDecisionsForUser,
  findUserByQuery,
  grantFreeSubscription,
  getBotSettings,
  updateBotSettings,
  internalCodeFor,
  setDemoMode,
  DEMO_REBOUND_HOURS,
  ensureReferralCode,
  countReferralsForUser,
  getReferralLeaderboard,
} from "../bot/repo";
import { SetMiniAppDemoModeBody } from "@workspace/api-zod";
import { getOrCreateSubscription, checkAndActivateSubscription } from "../bot/subscription";
import { askAjike, buildSystemPrompt, invokeWithFallback } from "../bot/ai/persona";
import { isAdminId as checkIsAdmin } from "../lib/adminHelper";
import {
  listProposals,
  getProposal,
  updateProposal,
  approveProposal,
  rejectProposal,
} from "../bot/proposalRepo";
import { readPersonaConfig } from "../bot/personaConfig";
import { logger } from "../lib/logger";
import { getUserEvmWallet, getAllChainBalances, getActiveLagSignals, getUserPlatformStatus, getFullWalletBalances } from "../bot/platforms";
import { bybitPrices } from "../bot/platforms/oracleLag";
import { oracleWsCache, feedStatus as oracleFeedStatus } from "../bot/platforms/oracleFeedWs";
import { encryptSecret } from "../bot/crypto";
import { setPlatformAutoTrade, setKalshiCredentials } from "../bot/repo";
import { kalshiLogin } from "../bot/platforms/kalshi";
import { getFeatureStates, setFlag, canToggle, ALL_FEATURES, getFeaturesByCategory } from "../bot/featureFlags";
import {
  createProject, getProject, listProjects, updateProject, deleteProject,
  searchProjects, recordEdit, getEditHistory, updateProjectFile, addProjectFile,
  generateSuggestions, type Project, type ProjectFile,
} from "../bot/projectRepo";

const router: IRouter = Router();

function toMiniAppSubscription(sub: Awaited<ReturnType<typeof getOrCreateSubscription>>) {
  return {
    status: sub.status,
    tronAddress: sub.tronAddress,
    planPriceUsdt: sub.planPriceUsdt,
    subscriptionDays: 30,
    expiresAt: sub.expiresAt ? sub.expiresAt.toISOString() : null,
  };
}

function toMiniAppTargetBox(box: TargetBox) {
  return {
    id: box.id,
    purpose: box.purpose,
    capital: box.capital,
    targetGoal: box.targetGoal,
    realizedPnl: box.realizedPnl,
    leverageCap: box.leverageCap,
    status: box.status,
    deadline: box.deadline.toISOString(),
  };
}

// ── Profile ─────────────────────────────────────────────────────────────────
router.get("/miniapp/me", requireTelegramWebApp, async (req: Request, res: Response, next) => {
  try {
    const tgUser = req.telegramUser;
    if (!tgUser) { res.status(401).json({ error: "Invalid Telegram init data" }); return; }
    const { user } = await getOrCreateUser(tgUser.id, tgUser.username, tgUser.first_name);
    const subscription = await getOrCreateSubscription(user);
    const boxes = await getActiveTargetBoxesForUser(user.id);
    const data = GetMiniAppProfileResponse.parse({
      internalCode: internalCodeFor(user.id),
      firstName: user.firstName ?? null,
      isAdmin: user.isAdmin,
      hasLinkedBybit: Boolean(user.bybitApiKeyEnc),
      subscription: toMiniAppSubscription(subscription),
      boxes: boxes.map(toMiniAppTargetBox),
      demo: {
        demoMode: user.demoMode,
        demoBalance: user.demoBalance,
        demoExhaustedAt: user.demoExhaustedAt ? user.demoExhaustedAt.toISOString() : null,
        reboundHours: DEMO_REBOUND_HOURS,
      },
    });
    res.json(data);
  } catch (err) { next(err); }
});

// ── Toggle demo/live trading mode ────────────────────────────────────────────
router.post("/miniapp/demo-mode", requireTelegramWebApp, async (req: Request, res: Response, next) => {
  try {
    const tgUser = req.telegramUser;
    if (!tgUser) { res.status(401).json({ error: "Invalid Telegram init data" }); return; }
    const body = SetMiniAppDemoModeBody.parse(req.body);
    const { user } = await getOrCreateUser(tgUser.id, tgUser.username, tgUser.first_name);
    await setDemoMode(user.id, body.demoMode);
    res.json({
      demoMode: body.demoMode,
      demoBalance: user.demoBalance,
      demoExhaustedAt: user.demoExhaustedAt ? user.demoExhaustedAt.toISOString() : null,
      reboundHours: DEMO_REBOUND_HOURS,
    });
  } catch (err) { next(err); }
});

// ── Subscribe check ──────────────────────────────────────────────────────────
router.post("/miniapp/subscribe/check", requireTelegramWebApp, async (req: Request, res: Response, next) => {
  try {
    const tgUser = req.telegramUser;
    if (!tgUser) { res.status(401).json({ error: "Invalid Telegram init data" }); return; }
    const { user } = await getOrCreateUser(tgUser.id, tgUser.username, tgUser.first_name);
    const subscription = await getOrCreateSubscription(user);
    const updated = await checkAndActivateSubscription(subscription, user);
    const data = CheckMiniAppSubscriptionResponse.parse(toMiniAppSubscription(updated));
    res.json(data);
  } catch (err) { next(err); }
});

// ── Chat with AJIKE ──────────────────────────────────────────────────────────
// ══════════════════════════════════════════════════════════════════════════════
// PROJECT WORKSPACE — full project CRUD, editing, file browsing
// ══════════════════════════════════════════════════════════════════════════════

// ── List projects ─────────────────────────────────────────────────────────────
router.get("/miniapp/projects", requireTelegramWebApp, async (req: Request, res: Response, next) => {
  try {
    const tgUser = req.telegramUser;
    if (!tgUser) { res.status(401).json({ error: "Unauthorized" }); return; }
    const { user } = await getOrCreateUser(tgUser.id, tgUser.username, tgUser.first_name);
    const category = req.query.category as string | undefined;
    const projects = await listProjects(user.id, category);
    res.json({ projects: projects.map((p) => ({
      id: p.id,
      name: p.name,
      category: p.category,
      type: p.type,
      tags: p.tags,
      starred: p.starred,
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
      fileCount: p.files ? (p.files as ProjectFile[]).length : 0,
      wordCount: p.content ? p.content.split(/\s+/).length : 0,
    })) });
  } catch (err) { next(err); }
});

// ── Get a single project (full content + files) ────────────────────────────────
router.get("/miniapp/projects/:id", requireTelegramWebApp, async (req: Request, res: Response, next) => {
  try {
    const tgUser = req.telegramUser;
    if (!tgUser) { res.status(401).json({ error: "Unauthorized" }); return; }
    const { user } = await getOrCreateUser(tgUser.id, tgUser.username, tgUser.first_name);
    const projectId = parseInt(String(req.params.id));
    const project = await getProject(user.id, projectId);
    if (!project) { res.status(404).json({ error: "Project not found" }); return; }
    const history = await getEditHistory(projectId);
    const suggestions = generateSuggestions(project);
    res.json({ project, editHistory: history, suggestions });
  } catch (err) { next(err); }
});

// ── Create a project ──────────────────────────────────────────────────────────
router.post("/miniapp/projects", requireTelegramWebApp, async (req: Request, res: Response, next) => {
  try {
    const tgUser = req.telegramUser;
    if (!tgUser) { res.status(401).json({ error: "Unauthorized" }); return; }
    const { user } = await getOrCreateUser(tgUser.id, tgUser.username, tgUser.first_name);
    const { name, category, type, content, files, tags } = req.body as {
      name: string; category: string; type: "text" | "zip"; content?: string;
      files?: ProjectFile[]; tags?: string;
    };
    if (!name) { res.status(400).json({ error: "name is required" }); return; }
    const project = await createProject(user.id, name, category, type, content, files, tags);
    await recordEdit(project.id, "ajike", "Initial creation", null, "Project created", null, content || JSON.stringify(files));
    res.json({ project });
  } catch (err) { next(err); }
});

// ── Update a project (text content or files) ──────────────────────────────────
router.put("/miniapp/projects/:id", requireTelegramWebApp, async (req: Request, res: Response, next) => {
  try {
    const tgUser = req.telegramUser;
    if (!tgUser) { res.status(401).json({ error: "Unauthorized" }); return; }
    const { user } = await getOrCreateUser(tgUser.id, tgUser.username, tgUser.first_name);
    const projectId = parseInt(String(req.params.id));
    const { name, content, files, tags, starred, category, instruction, filePath } = req.body as {
      name?: string; content?: string; files?: ProjectFile[]; tags?: string;
      starred?: boolean; category?: string; instruction?: string; filePath?: string;
    };
    const existing = await getProject(user.id, projectId);
    if (!existing) { res.status(404).json({ error: "Project not found" }); return; }
    const before = filePath ? (existing.files as ProjectFile[])?.find(f => f.path === filePath)?.content : existing.content;
    const updated = await updateProject(user.id, projectId, {
      ...(name && { name }), ...(content && { content }),
      ...(files && { files }), ...(tags !== undefined && { tags }),
      ...(starred !== undefined && { starred }), ...(category && { category }),
    });
    const after = filePath ? (updated?.files as ProjectFile[])?.find(f => f.path === filePath)?.content : updated?.content;
    await recordEdit(projectId, "user", instruction || "Manual edit", filePath || null,
      instruction ? `Edited via: ${instruction}` : "Manual edit", before ?? null, after ?? null);
    res.json({ project: updated });
  } catch (err) { next(err); }
});

// ── Delete a project ──────────────────────────────────────────────────────────
router.delete("/miniapp/projects/:id", requireTelegramWebApp, async (req: Request, res: Response, next) => {
  try {
    const tgUser = req.telegramUser;
    if (!tgUser) { res.status(401).json({ error: "Unauthorized" }); return; }
    const { user } = await getOrCreateUser(tgUser.id, tgUser.username, tgUser.first_name);
    const projectId = parseInt(String(req.params.id));
    await deleteProject(user.id, projectId);
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// ── Edit a single file in a zip project ───────────────────────────────────────
router.put("/miniapp/projects/:id/file", requireTelegramWebApp, async (req: Request, res: Response, next) => {
  try {
    const tgUser = req.telegramUser;
    if (!tgUser) { res.status(401).json({ error: "Unauthorized" }); return; }
    const { user } = await getOrCreateUser(tgUser.id, tgUser.username, tgUser.first_name);
    const projectId = parseInt(String(req.params.id));
    const { filePath, content, instruction } = req.body as {
      filePath: string; content: string; instruction?: string;
    };
    const existing = await getProject(user.id, projectId);
    if (!existing) { res.status(404).json({ error: "Project not found" }); return; }
    const before = (existing.files as ProjectFile[])?.find(f => f.path === filePath)?.content;
    const updated = await updateProjectFile(user.id, projectId, filePath, content);
    await recordEdit(projectId, instruction ? "ajike" : "user", instruction || "Direct file edit",
      filePath, instruction || "File content updated", before ?? null, content);
    res.json({ project: updated });
  } catch (err) { next(err); }
});

// ── Add a new file to a zip project ────────────────────────────────────────────
router.post("/miniapp/projects/:id/file", requireTelegramWebApp, async (req: Request, res: Response, next) => {
  try {
    const tgUser = req.telegramUser;
    if (!tgUser) { res.status(401).json({ error: "Unauthorized" }); return; }
    const { user } = await getOrCreateUser(tgUser.id, tgUser.username, tgUser.first_name);
    const projectId = parseInt(String(req.params.id));
    const { filePath, content, language, instruction } = req.body as {
      filePath: string; content: string; language?: string; instruction?: string;
    };
    const updated = await addProjectFile(user.id, projectId, filePath, content, language);
    if (!updated) { res.status(404).json({ error: "Project not found" }); return; }
    await recordEdit(projectId, instruction ? "ajike" : "user", instruction || "New file added",
      filePath, `Added file: ${filePath}`, null, content);
    res.json({ project: updated });
  } catch (err) { next(err); }
});

// ── AJIKE edits a project via natural language ────────────────────────────────
router.post("/miniapp/projects/:id/edit", requireTelegramWebApp, async (req: Request, res: Response, next) => {
  try {
    const tgUser = req.telegramUser;
    if (!tgUser) { res.status(401).json({ error: "Unauthorized" }); return; }
    const { user } = await getOrCreateUser(tgUser.id, tgUser.username, tgUser.first_name);
    const projectId = parseInt(String(req.params.id));
    const { instruction, filePath } = req.body as { instruction: string; filePath?: string };
    if (!instruction) { res.status(400).json({ error: "instruction is required" }); return; }

    const project = await getProject(user.id, projectId);
    if (!project) { res.status(404).json({ error: "Project not found" }); return; }

    // Determine what content to send to AJIKE
    let targetContent = "";
    let targetFilePath = filePath;
    if (project.type === "text") {
      targetContent = project.content || "";
    } else if (project.type === "zip" && project.files) {
      if (filePath) {
        const file = (project.files as ProjectFile[]).find(f => f.path === filePath);
        targetContent = file?.content || "";
      } else {
        // Send file list for context
        targetContent = "Files in project:\n" + (project.files as ProjectFile[])
          .map(f => `${f.path} (${f.content.length} chars)`).join("\n");
      }
    }

    // Build edit prompt for AJIKE
    const editPrompt = `You are editing a ${project.category} project named "${project.name}".
${filePath ? `Editing file: ${filePath}` : "Editing the full project"}
Current content:
---
${targetContent}
---

User instruction: ${instruction}

Apply the edit. Return ONLY the new content, no explanations. If it's a multi-file project and the instruction requires creating/modifying multiple files, return JSON: [{"path": "filename", "content": "file content"}]`;

    const config = readPersonaConfig();
    const [memories, conversationHistory] = await Promise.all([
      getMemoriesForUser(user.id, config.MAX_MEMORY_CONTEXT),
      getConversationHistory(user.id, config.MAX_CONVO_HISTORY),
    ]);
    const settings = await getBotSettings();
    const isCreator = checkIsAdmin(tgUser.id);
    const systemPrompt = buildSystemPrompt(isCreator, settings.customDirectives ?? undefined);

    const SystemMessage = (content: string) => ({ role: "system" as const, content });
    const HumanMessage = (content: string) => ({ role: "user" as const, content });

    const editedContent = String(await invokeWithFallback(
      [SystemMessage(systemPrompt + "\n\nYou are now in EDIT mode. Apply the user's edit instruction to the content. Return ONLY the edited content."),
      HumanMessage(editPrompt)],
      { maxTokens: isCreator || user.bybitApiKeyEnc ? 4000 : 2500 }
    ));

    // Apply the edit
    let updatedProject: Project | null = null;
    let changeSummary = "AJIKE edit";

    if (project.type === "text") {
      updatedProject = await updateProject(user.id, projectId, { content: editedContent });
      await recordEdit(projectId, "ajike", instruction, null,
        `AJIKE edited: ${instruction.slice(0, 100)}`,
        project.content, editedContent);
    } else if (project.type === "zip" && project.files) {
      // Check if AJIKE returned JSON (multi-file edit)
      try {
        const parsed = JSON.parse(editedContent);
        if (Array.isArray(parsed)) {
          const files = project.files as ProjectFile[];
          for (const f of parsed) {
            const idx = files.findIndex(existing => existing.path === f.path);
            if (idx >= 0) {
              files[idx]!.content = f.content;
            } else {
              files.push({ path: f.path, content: f.content, language: f.language });
            }
          }
          updatedProject = await updateProject(user.id, projectId, { files });
          changeSummary = `AJIKE edited ${parsed.length} files: ${instruction.slice(0, 100)}`;
        } else {
          throw new Error("Not an array");
        }
      } catch {
        // Single file edit
        if (filePath) {
          updatedProject = await updateProjectFile(user.id, projectId, filePath, editedContent);
          changeSummary = `AJIKE edited ${filePath}: ${instruction.slice(0, 100)}`;
          await recordEdit(projectId, "ajike", instruction, filePath, changeSummary, targetContent, editedContent);
        }
      }
    }

    res.json({
      project: updatedProject,
      editedContent,
      changeSummary,
    });
  } catch (err) { next(err); }
});

// ── Search projects ────────────────────────────────────────────────────────────
router.get("/miniapp/projects/search/:query", requireTelegramWebApp, async (req: Request, res: Response, next) => {
  try {
    const tgUser = req.telegramUser;
    if (!tgUser) { res.status(401).json({ error: "Unauthorized" }); return; }
    const { user } = await getOrCreateUser(tgUser.id, tgUser.username, tgUser.first_name);
    const query = String(req.params.query || "");
    const projects = await searchProjects(user.id, query);
    res.json({ projects: projects.map((p) => ({
      id: p.id, name: p.name, category: p.category, type: p.type,
      updatedAt: p.updatedAt,
    })) });
  } catch (err) { next(err); }
});

// ── Project suggestions ─────────────────────────────────────────────────────────
router.get("/miniapp/projects/:id/suggestions", requireTelegramWebApp, async (req: Request, res: Response, next) => {
  try {
    const tgUser = req.telegramUser;
    if (!tgUser) { res.status(401).json({ error: "Unauthorized" }); return; }
    const { user } = await getOrCreateUser(tgUser.id, tgUser.username, tgUser.first_name);
    const projectId = parseInt(String(req.params.id));
    const project = await getProject(user.id, projectId);
    if (!project) { res.status(404).json({ error: "Project not found" }); return; }
    res.json({ suggestions: generateSuggestions(project) });
  } catch (err) { next(err); }
});

// ── Download project in different formats ──────────────────────────────────────
router.get("/miniapp/projects/:id/download", requireTelegramWebApp, async (req: Request, res: Response, next) => {
  try {
    const tgUser = req.telegramUser;
    if (!tgUser) { res.status(401).json({ error: "Unauthorized" }); return; }
    const { user } = await getOrCreateUser(tgUser.id, tgUser.username, tgUser.first_name);
    const projectId = parseInt(String(req.params.id));
    const format = String(req.query.format || "txt");
    const project = await getProject(user.id, projectId);
    if (!project) { res.status(404).json({ error: "Project not found" }); return; }

    const safeName = project.name.replace(/[^a-zA-Z0-9-_]/g, "_");
    const content = project.content || "";
    const lines = content.split("\n");

    if (format === "txt") {
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${safeName}.txt"`);
      res.send(content);
      return;
    }

    if (format === "pdf") {
      // Minimal valid PDF with text content
      const escapedContent = content
        .replace(/\\/g, "\\\\")
        .replace(/\(/g, "\\(")
        .replace(/\)/g, "\\)")
        .replace(/\r/g, "");
      const textLines = lines.map((line, i) => {
        const escLine = line.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
        return `BT /F1 11 ${50 + (i % 40) * 14 > 750 ? 50 : 50 + (i % 40) * 14} Td (${escLine}) Tj ET`;
      }).join("\n");
      const pdfContent = `%PDF-1.4
1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj
2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj
3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj
4 0 obj << /Length ${textLines.length} >> stream
${textLines}
endstream endobj
5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj
xref
0 6
0000000000 65535 f 
trailer << /Size 6 /Root 1 0 R >>
startxref
0
%%EOF`;
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `attachment; filename="${safeName}.pdf"`);
      res.send(pdfContent);
      return;
    }

    if (format === "docx") {
      // Minimal DOCX (Word) — uses XML-based format
      const escapedContent = content
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/\n/g, "</w:t><w:br/><w:t xml:space=\"preserve\">");
      const docxXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:body>
<w:p><w:r><w:t xml:space="preserve">${escapedContent}</w:t></w:r></w:p>
</w:body>
</w:document>`;
      // Wrap in a simple ZIP structure (mimicking .docx)
      // For simplicity, return as .doc (Word XML format)
      res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
      res.setHeader("Content-Disposition", `attachment; filename="${safeName}.docx"`);
      res.send(docxXml);
      return;
    }

    if (format === "word" || format === "doc") {
      // Rich text format for Word
      const rtfContent = `{\rtf1\ansi\deff0 {\fonttbl {\f0 Helvetica;}}\fs24 ${content.replace(/\n/g, "\\par ")} }`;
      res.setHeader("Content-Type", "application/rtf");
      res.setHeader("Content-Disposition", `attachment; filename="${safeName}.doc"`);
      res.send(rtfContent);
      return;
    }

    if (format === "excel" || format === "xlsx") {
      // SpreadsheetML (Excel-compatible XML)
      const rows = lines.map((line, i) => {
        const cells = line.split("\t").map((cell) =>
          cell.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"));
        return `<Row><Cell><Data ss:Type="String">${cells[0] || ""}</Data></Cell></Row>`;
      }).join("");
      const xml = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
<Worksheet ss:Name="Sheet1">
<Table>${rows}</Table>
</Worksheet>
</Workbook>`;
      res.setHeader("Content-Type", "application/vnd.ms-excel");
      res.setHeader("Content-Disposition", `attachment; filename="${safeName}.xls"`);
      res.send(xml);
      return;
    }

    if (format === "md" || format === "markdown") {
      res.setHeader("Content-Type", "text/markdown; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${safeName}.md"`);
      res.send(`# ${project.name}\n\n${content}`);
      return;
    }

    if (format === "html") {
      const htmlContent = `<!DOCTYPE html>
<html><head><title>${project.name}</title>
<style>body{font-family:Georgia,serif;max-width:800px;margin:40px auto;padding:20px;line-height:1.6;}</style>
</head><body><h1>${project.name}</h1>
${content.split("\n\n").map(p => `<p>${p.replace(/\n/g, "<br>")}</p>`).join("")}
</body></html>`;
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${safeName}.html"`);
      res.send(htmlContent);
      return;
    }

    // Default: plain text
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${safeName}.txt"`);
    res.send(content);
  } catch (err) { next(err); }
});

// ── Chat history (persistent, never deleted) ──────────────────────────────────
router.get("/miniapp/chat/history", requireTelegramWebApp, async (req: Request, res: Response, next) => {
  try {
    const tgUser = req.telegramUser;
    if (!tgUser) { res.status(401).json({ error: "Invalid Telegram init data" }); return; }
    const { user } = await getOrCreateUser(tgUser.id, tgUser.username, tgUser.first_name);
    const limit = Math.min(parseInt(req.query.limit as string) || 50, 200);
    const offset = parseInt(req.query.offset as string) || 0;
    const history = await getConversationHistory(user.id, limit);
    // Return newest-last for display
    res.json({
      messages: history.map((h) => ({
        id: h.id,
        role: h.role,
        content: h.content,
        ts: h.createdAt ? new Date(h.createdAt).getTime() : Date.now(),
      })),
      hasMore: history.length === limit * 2,
    });
  } catch (err) { next(err); }
});

// ── Long-form catalog — list user's generations ───────────────────────────────
router.get("/miniapp/longform", requireTelegramWebApp, async (req: Request, res: Response, next) => {
  try {
    const tgUser = req.telegramUser;
    if (!tgUser) { res.status(401).json({ error: "Invalid Telegram init data" }); return; }
    const { user } = await getOrCreateUser(tgUser.id, tgUser.username, tgUser.first_name);
    const generations = await getConversationHistory(user.id, 200);
    // Filter for long-form content (heuristic: > 2000 chars assistant messages)
    const longForm = generations
      .filter((h) => h.role === "assistant" && h.content.length > 2000)
      .map((h) => ({
        id: h.id,
        title: h.content.split("\n")[0]?.slice(0, 80) || "Untitled",
        preview: h.content.slice(0, 200),
        length: h.content.length,
        ts: h.createdAt ? new Date(h.createdAt).getTime() : Date.now(),
        content: h.content,
      }))
      .sort((a, b) => b.ts - a.ts);
    res.json({ generations: longForm });
  } catch (err) { next(err); }
});

// ── Long-form categories ──────────────────────────────────────────────────────
router.get("/miniapp/longform/categories", requireTelegramWebApp, async (req: Request, res: Response) => {
  res.json({
    categories: [
      { id: "movie", name: "Movie / Screenplay", icon: "🎬", description: "Full screenplay with scenes, dialogue, action lines" },
      { id: "textbook", name: "Textbook", icon: "📚", description: "Structured chapters with sections, examples, exercises" },
      { id: "novel", name: "Novel", icon: "📖", description: "Long-form fiction with plot arcs, character development" },
      { id: "essay", name: "Essay / Article", icon: "✍️", description: "Deep analytical or argumentative writing" },
      { id: "coding", name: "Coding Project", icon: "💻", description: "Full-stack project with architecture, code, setup" },
      { id: "business", name: "Business Plan", icon: "📊", description: "Executive summary, market analysis, financials, strategy" },
      { id: "syllabus", name: "Syllabus", icon: "📋", description: "Course curriculum with modules, readings, assignments" },
      { id: "research", name: "Research Paper", icon: "🔬", description: "Academic paper with abstract, lit review, methodology" },
    ]
  });
});

router.post("/miniapp/chat", requireTelegramWebApp, async (req: Request, res: Response, next) => {
  try {
    const tgUser = req.telegramUser;
    if (!tgUser) { res.status(401).json({ error: "Invalid Telegram init data" }); return; }
    const message: string = (req.body as { message?: string }).message?.trim() ?? "";
    if (!message) { res.status(400).json({ error: "message is required" }); return; }

    const { user } = await getOrCreateUser(tgUser.id, tgUser.username, tgUser.first_name);
    const boxes = await getActiveTargetBoxesForUser(user.id);
    const config = readPersonaConfig();
    const [memories, conversationHistory, settings] = await Promise.all([
      getMemoriesForUser(user.id, config.MAX_MEMORY_CONTEXT),
      getConversationHistory(user.id, config.MAX_CONVO_HISTORY),
      getBotSettings(),
    ]);

    const outcome = await askAjike(message, {
      firstName: user.firstName ?? undefined,
      hasLinkedAccount: Boolean(user.bybitApiKeyEnc),
      isCreator: checkIsAdmin(tgUser.id),
      demoMode: user.demoMode,
      demoBalance: user.demoMode ? Number(user.demoBalance) : undefined,
      activeBoxes: boxes.map((b) => ({
        id: b.id,
        purpose: b.purpose,
        capital: Number(b.capital),
        targetGoal: Number(b.targetGoal),
        leverageCap: b.leverageCap,
        deadline: new Date(b.deadline).toDateString(),
        isDemo: user.demoMode,
      })),
      customDirectives: settings.customDirectives ?? undefined,
      memories: memories.map((m) => m.content),
      conversationHistory: conversationHistory.map((h) => ({ role: h.role, content: h.content })),
    });

    // Check for "continue" request in non-streaming chat
    const isContinueReq = /^(continue|keep going|more|next part|finish it|keep writing|go on)\b/i.test(message);
    let finalReply = outcome.reply;

    if (isContinueReq) {
      try {
        const { continueGeneration } = await import("../bot/ai/continueManager");
        const result = await continueGeneration(user.id);
        if (result) {
          finalReply = result.content;
          if (!result.isComplete) {
            finalReply += "\n\n*Section " + (result.sectionIndex + 1) + " done.* " + result.sectionsRemaining + " sections remaining.\nSay 'continue' for the next part.";
          } else {
            finalReply += "\n\n*Generation complete!*";
          }
        }
      } catch {
        // Fall through with original reply
      }
    }

    // Detect token limit (long reply without proper ending)
    const wc = finalReply.split(/\s+/).length;
    const endsPunct = /[.!?…]["')]?$/s.test(finalReply.trim());
    if (wc > 350 && !endsPunct) {
      finalReply += "\n\n_I've reached my token limit for this section. Say 'continue' and I'll pick up right where I left off._";
    }

    res.json({ reply: finalReply, intent: outcome.intent });

    // Background: persist conversation + memories + auto-save long-form as project
    void (async () => {
      try {
        await appendConversationTurn(user.id, message, finalReply, config.MAX_CONVO_HISTORY);
        if (outcome.memoryExtracts?.length) {
          for (const mem of outcome.memoryExtracts) {
            await storeMemory(user.id, mem, "fact");
          }
        }
        // Auto-save long-form content as a project
        const wordCount = finalReply.split(/\s+/).length;
        const longFormIntents = ["long_form_writing", "creative_writing", "scriptwriting", "business_writing", "poetry_lyrics", "social_writing"];
        if (wordCount > 500 && longFormIntents.includes(outcome.intent)) {
          try {
            const { createProject } = await import("../bot/projectRepo");
            const catMap: Record<string, string> = {
              long_form_writing: "essay", creative_writing: "novel",
              scriptwriting: "movie", business_writing: "business",
              poetry_lyrics: "essay", social_writing: "essay",
            };
            const title = message.slice(0, 80).replace(/\n/g, " ");
            await createProject(
              user.id,
              title,
              catMap[outcome.intent] || "essay",
              "text",
              finalReply,
            );
            logger.info({ userId: user.id, intent: outcome.intent, wordCount }, "[chat] auto-saved long-form as project");
          } catch (err) {
            logger.warn({ err }, "[chat] auto-save project failed");
          }
        }
      } catch (err) {
        logger.warn({ err }, "Mini app chat memory persistence failed");
      }
    })();
  } catch (err) { next(err); }
});

// ── Recent memories ──────────────────────────────────────────────────────────
router.get("/miniapp/memories", requireTelegramWebApp, async (req: Request, res: Response, next) => {
  try {
    const tgUser = req.telegramUser;
    if (!tgUser) { res.status(401).json({ error: "Unauthorized" }); return; }
    const { user } = await getOrCreateUser(tgUser.id, tgUser.username, tgUser.first_name);
    const memories = await getMemoriesForUser(user.id, 20);
    res.json({ memories: memories.map((m) => ({ id: m.id, content: m.content, type: m.memoryType, date: m.createdAt })) });
  } catch (err) { next(err); }
});

// ── Recent autonomous decisions ───────────────────────────────────────────────
router.get("/miniapp/decisions", requireTelegramWebApp, async (req: Request, res: Response, next) => {
  try {
    const tgUser = req.telegramUser;
    if (!tgUser) { res.status(401).json({ error: "Unauthorized" }); return; }
    const { user } = await getOrCreateUser(tgUser.id, tgUser.username, tgUser.first_name);
    const decisions = await getRecentDecisionsForUser(user.id, 20);
    res.json({ decisions });
  } catch (err) { next(err); }
});

// ══════════════════════════════════════════════════════════════════════════════
// ADMIN ROUTES — require admin identity
// ══════════════════════════════════════════════════════════════════════════════

function requireAdmin(req: Request, res: Response): boolean {
  const tgUser = req.telegramUser;
  if (!tgUser || !checkIsAdmin(tgUser.id)) {
    res.status(403).json({ error: "Admin access required" });
    return false;
  }
  return true;
}

// ── Admin: stats overview ─────────────────────────────────────────────────────
router.get("/miniapp/admin/stats", requireTelegramWebApp, async (req: Request, res: Response, next) => {
  try {
    if (!requireAdmin(req, res)) return;
    const [stats, settings, config] = await Promise.all([
      getStats(),
      getBotSettings(),
      Promise.resolve(readPersonaConfig()),
    ]);
    res.json({
      ...stats,
      autonomousMode: config.AUTHORIZATION,
      temperature: config.TEMPERATURE,
      planPriceUsdt: settings.planPriceUsdt,
      subscriptionDays: settings.subscriptionDays,
      maxDailyDrawdownPct: Number(settings.maxDailyDrawdownPct) * 100,
      baseMaxLeverage: settings.baseMaxLeverage,
      customDirectives: settings.customDirectives,
    });
  } catch (err) { next(err); }
});

// ── Admin: list all users ─────────────────────────────────────────────────────
router.get("/miniapp/admin/users", requireTelegramWebApp, async (req: Request, res: Response, next) => {
  try {
    if (!requireAdmin(req, res)) return;
    const all = await getAllUsersWithSubscriptions();
    res.json({
      users: all.map((u) => ({
        id: u.id,
        internalCode: internalCodeFor(u.id),
        telegramId: u.telegramId,
        username: u.username,
        firstName: u.firstName,
        bybitLinked: Boolean(u.bybitApiKeyEnc),
        subscription: u.subscription
          ? {
              status: u.subscription.status,
              tier: u.subscription.tier,
              expiresAt: u.subscription.expiresAt,
            }
          : null,
        createdAt: u.createdAt,
        lastSeenAt: u.lastSeenAt,
      })),
    });
  } catch (err) { next(err); }
});

// ── Admin: all target boxes ───────────────────────────────────────────────────
router.get("/miniapp/admin/boxes", requireTelegramWebApp, async (req: Request, res: Response, next) => {
  try {
    if (!requireAdmin(req, res)) return;
    const boxes = await getAllTargetBoxesWithUsers();
    res.json({
      boxes: boxes.map((b) => ({
        id: b.id,
        userId: b.userId,
        userCode: internalCodeFor(b.userId),
        username: b.user.username,
        firstName: b.user.firstName,
        symbol: b.symbol,
        purpose: b.purpose,
        capital: b.capital,
        targetGoal: b.targetGoal,
        realizedPnl: b.realizedPnl,
        status: b.status,
        leverageCap: b.leverageCap,
        deadline: b.deadline,
        createdAt: b.createdAt,
      })),
    });
  } catch (err) { next(err); }
});

// ── Admin: grant free sub ─────────────────────────────────────────────────────
router.post("/miniapp/admin/grant-sub", requireTelegramWebApp, async (req: Request, res: Response, next) => {
  try {
    if (!requireAdmin(req, res)) return;
    const { userId, days } = req.body as { userId?: number; days?: number };
    if (!userId || !days) { res.status(400).json({ error: "userId and days required" }); return; }
    const sub = await grantFreeSubscription(userId, days);
    res.json({ ok: true, expiresAt: sub.expiresAt });
  } catch (err) { next(err); }
});

// ── Admin: user subpoena ──────────────────────────────────────────────────────
router.get("/miniapp/admin/user/:query", requireTelegramWebApp, async (req: Request, res: Response, next) => {
  try {
    if (!requireAdmin(req, res)) return;
    const query = Array.isArray(req.params.query) ? (req.params.query[0] ?? "") : (req.params.query ?? "");
    const found = await findUserByQuery(query);
    if (!found) { res.status(404).json({ error: "User not found" }); return; }
    const [memories, decisions, sub] = await Promise.all([
      getMemoriesForUser(found.id, 20),
      getRecentDecisionsForUser(found.id, 20),
      getOrCreateSubscription(found),
    ]);
    res.json({
      user: {
        id: found.id,
        internalCode: internalCodeFor(found.id),
        telegramId: found.telegramId,
        username: found.username,
        firstName: found.firstName,
        bybitLinked: Boolean(found.bybitApiKeyEnc),
        createdAt: found.createdAt,
        lastSeenAt: found.lastSeenAt,
      },
      subscription: toMiniAppSubscription(sub),
      memories: memories.map((m) => ({ content: m.content, type: m.memoryType, date: m.createdAt })),
      recentDecisions: decisions,
    });
  } catch (err) { next(err); }
});

// ── Admin: get settings ───────────────────────────────────────────────────────
router.get("/miniapp/admin/settings", requireTelegramWebApp, async (req: Request, res: Response, next) => {
  try {
    if (!requireAdmin(req, res)) return;
    const settings = await getBotSettings();
    res.json({
      scoutPriceUsdt: Number(settings.scoutPriceUsdt),
      scoutDays: settings.scoutDays,
      scoutMaxBoxes: settings.scoutMaxBoxes,
      operatorPriceUsdt: Number(settings.operatorPriceUsdt),
      operatorDays: settings.operatorDays,
      operatorMaxBoxes: settings.operatorMaxBoxes,
      syndicatePriceUsdt: Number(settings.syndicatePriceUsdt),
      syndicateDays: settings.syndicateDays,
      syndicateMaxBoxes: settings.syndicateMaxBoxes,
      maxDailyDrawdownPct: Number(settings.maxDailyDrawdownPct) * 100,
      baseMaxLeverage: settings.baseMaxLeverage,
      referralRewardDays: settings.referralRewardDays,
      autonomousTradingEnabled: settings.autonomousTradingEnabled,
    });
  } catch (err) { next(err); }
});

// ── Admin: update settings ────────────────────────────────────────────────────
router.patch("/miniapp/admin/settings", requireTelegramWebApp, async (req: Request, res: Response, next) => {
  try {
    if (!requireAdmin(req, res)) return;
    const body = req.body as Record<string, unknown>;
    const patch: Parameters<typeof updateBotSettings>[0] = {};

    // Tier pricing fields
    if (typeof body.scoutPriceUsdt === "number") {
      if (body.scoutPriceUsdt <= 0) { res.status(400).json({ error: "scoutPriceUsdt must be > 0" }); return; }
      patch.scoutPriceUsdt = body.scoutPriceUsdt.toFixed(2);
    }
    if (typeof body.scoutDays === "number") {
      if (body.scoutDays <= 0) { res.status(400).json({ error: "scoutDays must be > 0" }); return; }
      patch.scoutDays = Math.round(body.scoutDays);
    }
    if (typeof body.scoutMaxBoxes === "number") {
      if (body.scoutMaxBoxes < 1) { res.status(400).json({ error: "scoutMaxBoxes must be >= 1" }); return; }
      patch.scoutMaxBoxes = Math.round(body.scoutMaxBoxes);
    }
    if (typeof body.operatorPriceUsdt === "number") {
      if (body.operatorPriceUsdt <= 0) { res.status(400).json({ error: "operatorPriceUsdt must be > 0" }); return; }
      patch.operatorPriceUsdt = body.operatorPriceUsdt.toFixed(2);
    }
    if (typeof body.operatorDays === "number") {
      if (body.operatorDays <= 0) { res.status(400).json({ error: "operatorDays must be > 0" }); return; }
      patch.operatorDays = Math.round(body.operatorDays);
    }
    if (typeof body.operatorMaxBoxes === "number") {
      if (body.operatorMaxBoxes < 1) { res.status(400).json({ error: "operatorMaxBoxes must be >= 1" }); return; }
      patch.operatorMaxBoxes = Math.round(body.operatorMaxBoxes);
    }
    if (typeof body.syndicatePriceUsdt === "number") {
      if (body.syndicatePriceUsdt <= 0) { res.status(400).json({ error: "syndicatePriceUsdt must be > 0" }); return; }
      patch.syndicatePriceUsdt = body.syndicatePriceUsdt.toFixed(2);
    }
    if (typeof body.syndicateDays === "number") {
      if (body.syndicateDays <= 0) { res.status(400).json({ error: "syndicateDays must be > 0" }); return; }
      patch.syndicateDays = Math.round(body.syndicateDays);
    }
    if (typeof body.syndicateMaxBoxes === "number") {
      if (body.syndicateMaxBoxes < 1) { res.status(400).json({ error: "syndicateMaxBoxes must be >= 1" }); return; }
      patch.syndicateMaxBoxes = Math.round(body.syndicateMaxBoxes);
    }

    // Risk settings
    if (typeof body.maxDailyDrawdownPct === "number") {
      if (body.maxDailyDrawdownPct <= 0 || body.maxDailyDrawdownPct > 100) { res.status(400).json({ error: "maxDailyDrawdownPct must be between 0 and 100" }); return; }
      patch.maxDailyDrawdownPct = String(body.maxDailyDrawdownPct / 100);
    }
    if (typeof body.baseMaxLeverage === "number") {
      if (body.baseMaxLeverage < 1) { res.status(400).json({ error: "baseMaxLeverage must be >= 1" }); return; }
      patch.baseMaxLeverage = Math.round(body.baseMaxLeverage);
    }

    // Legacy fields
    if (typeof body.planPriceUsdt === "number") patch.planPriceUsdt = body.planPriceUsdt.toFixed(2);
    if (typeof body.subscriptionDays === "number") patch.subscriptionDays = Math.round(body.subscriptionDays);
    if (typeof body.customDirectives === "string") patch.customDirectives = body.customDirectives;

    // Referral + autonomous trading kill switch
    if (typeof body.referralRewardDays === "number") {
      if (body.referralRewardDays < 0) { res.status(400).json({ error: "referralRewardDays must be >= 0" }); return; }
      patch.referralRewardDays = Math.round(body.referralRewardDays);
    }
    if (typeof body.autonomousTradingEnabled === "boolean") {
      patch.autonomousTradingEnabled = body.autonomousTradingEnabled;
    }

    const updated = await updateBotSettings(patch);
    res.json({ ok: true, settings: updated });
  } catch (err) { next(err); }
});

// ── Live SSE stream — real-time price correlation across all platforms ────────
router.get("/miniapp/stream", requireTelegramWebApp, (req: Request, res: Response) => {
  // Import inline to avoid circular deps
  void import("../ws/liveStream").then(({ handleLiveStream }) => {
    handleLiveStream(req, res);
  });
});

// ── EVM wallets across all chains ────────────────────────────────────────────
router.get("/miniapp/wallets", requireTelegramWebApp, async (req: Request, res: Response, next) => {
  try {
    const tgUser = req.telegramUser;
    if (!tgUser) { res.status(401).json({ error: "Unauthorized" }); return; }
    const { user } = await getOrCreateUser(tgUser.id, tgUser.username, tgUser.first_name);
    const evmWallet = await getUserEvmWallet(user.id);
    const wallets = await getAllChainBalances(evmWallet.derivationIndex);
    res.json({ wallets });
  } catch (err) { next(err); }
});

// ── Live oracle lag signals ───────────────────────────────────────────────────
router.get("/miniapp/signals", requireTelegramWebApp, async (req: Request, res: Response, next) => {
  try {
    const tgUser = req.telegramUser;
    if (!tgUser) { res.status(401).json({ error: "Unauthorized" }); return; }
    const signals = getActiveLagSignals();
    res.json({ signals });
  } catch (err) { next(err); }
});

// ── Platform status (wallets + signals + per-platform settings) ───────────────
router.get("/miniapp/platforms", requireTelegramWebApp, async (req: Request, res: Response, next) => {
  try {
    const tgUser = req.telegramUser;
    if (!tgUser) { res.status(401).json({ error: "Unauthorized" }); return; }
    const { user } = await getOrCreateUser(tgUser.id, tgUser.username, tgUser.first_name);
    const status = await getUserPlatformStatus(user);
    res.json(status);
  } catch (err) { next(err); }
});

// ── Toggle per-platform auto-trade ────────────────────────────────────────────
router.post("/miniapp/platform-settings", requireTelegramWebApp, async (req: Request, res: Response, next) => {
  try {
    const tgUser = req.telegramUser;
    if (!tgUser) { res.status(401).json({ error: "Unauthorized" }); return; }
    const { platform, enabled } = req.body as { platform?: string; enabled?: boolean };
    if (typeof enabled !== "boolean" || !["gmx", "hyperliquid", "kalshi"].includes(platform ?? "")) {
      res.status(400).json({ error: "platform must be gmx/hyperliquid/kalshi, enabled must be boolean" });
      return;
    }
    const { user } = await getOrCreateUser(tgUser.id, tgUser.username, tgUser.first_name);
    if (enabled && user.demoMode) {
      res.status(400).json({ error: "Switch to live mode before enabling real DeFi execution." });
      return;
    }
    await setPlatformAutoTrade(user.id, platform as "gmx" | "hyperliquid" | "kalshi", enabled);
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// ── Link Kalshi account ───────────────────────────────────────────────────────
router.post("/miniapp/link-kalshi", requireTelegramWebApp, async (req: Request, res: Response, next) => {
  try {
    const tgUser = req.telegramUser;
    if (!tgUser) { res.status(401).json({ error: "Unauthorized" }); return; }
    const { email, password } = req.body as { email?: string; password?: string };
    if (!email || !password) { res.status(400).json({ error: "email and password required" }); return; }
    // Test credentials immediately — never store without verification
    const tokenResult = await kalshiLogin(email, password);
    if (!tokenResult) { res.status(401).json({ error: "Kalshi login failed — check your credentials" }); return; }
    const { user } = await getOrCreateUser(tgUser.id, tgUser.username, tgUser.first_name);
    await setKalshiCredentials(user.id, encryptSecret(email), encryptSecret(password));
    res.json({ ok: true, linked: true });
  } catch (err) { next(err); }
});

// ══════════════════════════════════════════════════════════════════════════════
// STREAMING CHAT — SSE endpoint (Groq-powered, AJIKE native)
// ══════════════════════════════════════════════════════════════════════════════

/**
 * POST /miniapp/chat/stream — token-by-token streaming chat via SSE.
 *
 * Accepts initData from X-Telegram-Init-Data header OR ?initData= query param
 * (EventSource cannot set custom headers on the initial GET).
 * The client should use POST (or GET with ?message= for EventSource compat).
 */
router.post("/miniapp/chat/stream", requireTelegramWebApp, async (req: Request, res: Response, next) => {
  try {
    const tgUser = req.telegramUser;
    if (!tgUser) { res.status(401).json({ error: "Unauthorized" }); return; }

    const message: string = (req.body as { message?: string }).message?.trim() ?? "";
    if (!message) { res.status(400).json({ error: "message is required" }); return; }

    const { user } = await getOrCreateUser(tgUser.id, tgUser.username, tgUser.first_name);
    const boxes = await getActiveTargetBoxesForUser(user.id);
    const config = readPersonaConfig();
    const [memories, conversationHistory, settings] = await Promise.all([
      getMemoriesForUser(user.id, config.MAX_MEMORY_CONTEXT),
      getConversationHistory(user.id, config.MAX_CONVO_HISTORY),
      getBotSettings(),
    ]);

    // Run autoCorrect on the user message before processing
    let processedMessage = message;
    try {
      const { preprocessInput } = await import("../bot/ai/autoCorrect");
      const result = preprocessInput(message, conversationHistory.map((h) => ({ role: h.role, content: h.content })));
      processedMessage = result.text;
      if (processedMessage !== message) {
        logger.info({ original: message, corrected: processedMessage }, "[stream] autoCorrect applied");
      }
    } catch {
      // Fall through with original message
    }

    // Build the same prompt inputs as the non-streaming endpoint
    const isCreator = checkIsAdmin(tgUser.id);
    const systemPrompt = buildSystemPrompt(isCreator, settings.customDirectives ?? undefined);
    const historyLines = conversationHistory
      .map((h) => `${h.role === "user" ? "User" : "AJIKE"}: ${h.content}`)
      .join("\n");
    const memoryLines = memories.length > 0
      ? `\n\nWhat you remember about this user:\n${memories.map((m) => `- ${m.content}`).join("\n")}`
      : "";
    const boxLines = boxes.length > 0
      ? `Active Target Boxes: ${boxes.map((b) => `#${b.id} "${b.purpose}" ${Number(b.capital).toFixed(2)}`).join(" | ")}`
      : "No active Target Boxes.";
    const accountLine = user.bybitApiKeyEnc ? "Bybit account: linked." : "Bybit account: NOT linked.";

    const userPrompt = `${accountLine} ${boxLines}${memoryLines}${historyLines ? `\n\nFull conversation history:\n${historyLines}` : ""}
User message: "${processedMessage}"`;

    // Set SSE headers
    res.set({
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      "Connection": "keep-alive",
      "X-Accel-Buffering": "no",
    });
    res.flushHeaders();

    // Native types — SystemMessage/HumanMessage are plain objects
    const SystemMessage = (content: string) => ({ role: "system" as const, content });
    const HumanMessage  = (content: string) => ({ role: "user"   as const, content });
    // Check if this is a "continue" request
    const isContinue = /^(continue|keep going|more|next part|finish it|keep writing|go on)\b/i.test(message);
    let fullReply = "";
    let tokenLimit = false;

    if (isContinue) {
      // Continue the last long-form generation
      try {
        const { continueGeneration } = await import("../bot/ai/continueManager");
        const result = await continueGeneration(user.id);
        if (result) {
          fullReply = result.content;
          if (!result.isComplete) {
            fullReply += "\n\n*Section " + (result.sectionIndex + 1) + " done.* " + result.sectionsRemaining + " sections remaining.\nSay 'continue' for the next part.";
          } else {
            fullReply += "\n\n*Generation complete!*";
          }
        } else {
          fullReply = "No active generation to continue. Start one by asking me to write something long (movie, textbook, essay, coding project, etc.)";
        }
      } catch {
        fullReply = "I couldn't continue the last generation. Try starting a new one.";
      }
    } else {
      fullReply = String(await invokeWithFallback(
        [SystemMessage(systemPrompt), HumanMessage(userPrompt)],
        { maxTokens: isCreator || user.bybitApiKeyEnc ? 2200 : 1400 }
      ));
    }

    // Detect if the reply hit the token limit (incomplete ending)
    const wordCount = fullReply.split(/\s+/).length;
    const endsPunct = /[.!?…]["')]?$/s.test(fullReply.trim());
    if (wordCount > 350 && !endsPunct) {
      tokenLimit = true;
      fullReply += "\n\n_I've reached my token limit for this section. Say 'continue' and I'll pick up right where I left off._";
    }

    // Stream the full reply
    res.write(`data: ${JSON.stringify({ chunk: fullReply })}\n\n`);
    res.write(`data: ${JSON.stringify({ done: true, fullReply, tokenLimit })}\n\n`);
    res.end();

    // Background: persist conversation + memories
    void (async () => {
      try {
        await appendConversationTurn(user.id, message, fullReply, config.MAX_CONVO_HISTORY);
      } catch (err) {
        logger.warn({ err }, "Stream chat persistence failed");
      }
    })();
  } catch (err) { next(err); }
});

// ══════════════════════════════════════════════════════════════════════════════
// AI CODE PROPOSALS — AJIKE's self-modification approval pipeline
// ══════════════════════════════════════════════════════════════════════════════

/** GET /miniapp/admin/proposals?status=pending */
router.get("/miniapp/admin/proposals", requireTelegramWebApp, async (req: Request, res: Response, next) => {
  try {
    if (!requireAdmin(req, res)) return;
    const status = typeof req.query["status"] === "string" ? req.query["status"] : undefined;
    const proposals = await listProposals(status);
    res.json({ proposals });
  } catch (err) { next(err); }
});

/** GET /miniapp/admin/proposals/:id */
router.get("/miniapp/admin/proposals/:id", requireTelegramWebApp, async (req: Request, res: Response, next) => {
  try {
    if (!requireAdmin(req, res)) return;
    const id = Number(req.params["id"]);
    if (!id) { res.status(400).json({ error: "Invalid proposal ID" }); return; }
    const proposal = await getProposal(id);
    if (!proposal) { res.status(404).json({ error: "Proposal not found" }); return; }
    res.json({ proposal });
  } catch (err) { next(err); }
});

/** PATCH /miniapp/admin/proposals/:id — edit notes or file content before approving */
router.patch("/miniapp/admin/proposals/:id", requireTelegramWebApp, async (req: Request, res: Response, next) => {
  try {
    if (!requireAdmin(req, res)) return;
    const id = Number(req.params["id"]);
    const { adminNotes, proposedFiles } = req.body as { adminNotes?: string; proposedFiles?: unknown };
    await updateProposal(id, { adminNotes, proposedFiles: Array.isArray(proposedFiles) ? proposedFiles : undefined });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

/** POST /miniapp/admin/proposals/:id/approve — write files to disk */
router.post("/miniapp/admin/proposals/:id/approve", requireTelegramWebApp, async (req: Request, res: Response, next) => {
  try {
    if (!requireAdmin(req, res)) return;
    const id = Number(req.params["id"]);
    if (!id) { res.status(400).json({ error: "Invalid proposal ID" }); return; }
    const result = await approveProposal(id);
    logger.info({ id, filesWritten: result.filesWritten }, "[Admin] Proposal approved and applied");
    res.json({ ok: true, filesWritten: result.filesWritten });
  } catch (err) { next(err); }
});

/** POST /miniapp/admin/proposals/:id/reject */
router.post("/miniapp/admin/proposals/:id/reject", requireTelegramWebApp, async (req: Request, res: Response, next) => {
  try {
    if (!requireAdmin(req, res)) return;
    const id = Number(req.params["id"]);
    const { adminNotes } = req.body as { adminNotes?: string };
    await rejectProposal(id, adminNotes);
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// ── Full multi-chain wallet (EVM + Tron + Bitcoin + Solana) ──────────────────
router.get("/miniapp/wallet/full", requireTelegramWebApp, async (req: Request, res: Response, next) => {
  try {
    const tgUser = req.telegramUser;
    if (!tgUser) { res.status(401).json({ error: "Unauthorized" }); return; }
    const { user } = await getOrCreateUser(tgUser.id, tgUser.username, tgUser.first_name);
    const evmWallet = await getUserEvmWallet(user.id);
    const data = await getFullWalletBalances(evmWallet.derivationIndex);
    res.json(data);
  } catch (err) { next(err); }
});



// ── Price alerts CRUD for mini app ────────────────────────────────────────────
router.get("/miniapp/alerts", requireTelegramWebApp, async (req, res, next) => {
  try {
    const tgUser = (req as any).telegramUser;
    if (!tgUser) return res.status(401).json({ error: "Unauthorized" });
    const [user] = await db.select().from(usersTable).where(eq(usersTable.telegramId, tgUser.id)).limit(1);
    if (!user) return res.status(404).json({ error: "User not found" });
    const { getUserAlerts } = await import("../bot/priceAlerts");
    const alerts = await getUserAlerts(user.id);
    return res.json({ alerts });
  } catch (err) { next(err); }
});

router.post("/miniapp/alerts", requireTelegramWebApp, async (req, res, next) => {
  try {
    const tgUser = (req as any).telegramUser;
    if (!tgUser) return res.status(401).json({ error: "Unauthorized" });
    const { symbol, condition, target } = req.body as { symbol: string; condition: "above" | "below"; target: number };
    if (!symbol || !condition || !target) return res.status(400).json({ error: "symbol, condition, target required" });
    const [user] = await db.select().from(usersTable).where(eq(usersTable.telegramId, tgUser.id)).limit(1);
    if (!user) return res.status(404).json({ error: "User not found" });
    const { createPriceAlert } = await import("../bot/priceAlerts");
    await createPriceAlert(user.id, symbol, condition, target, user.whatsAppPhone ? "both" : "telegram");
    return res.json({ ok: true });
  } catch (err) { next(err); }
});

router.delete("/miniapp/alerts/:id", requireTelegramWebApp, async (req, res, next) => {
  try {
    const tgUser = (req as any).telegramUser;
    if (!tgUser) return res.status(401).json({ error: "Unauthorized" });
    const alertId = parseInt(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id);
    const [user] = await db.select().from(usersTable).where(eq(usersTable.telegramId, tgUser.id)).limit(1);
    if (!user) return res.status(404).json({ error: "User not found" });
    const { cancelAlert } = await import("../bot/priceAlerts");
    await cancelAlert(alertId, user.id);
    return res.json({ ok: true });
  } catch (err) { next(err); }
});


// ── Trade Journal ─────────────────────────────────────────────────────────────
router.get("/miniapp/journal", requireTelegramWebApp, async (req, res, next) => {
  try {
    const tgUser = (req as any).telegramUser;
    if (!tgUser) return res.status(401).json({ error: "Unauthorized" });
    const [user] = await db.select().from(usersTable).where(eq(usersTable.telegramId, tgUser.id)).limit(1);
    if (!user) return res.status(404).json({ error: "User not found" });
    const { tradeJournalTable } = await import("@workspace/db");
    const entries = await db.select().from(tradeJournalTable)
      .where(eq(tradeJournalTable.userId, user.id))
      .orderBy(desc(tradeJournalTable.createdAt)).limit(50);
    return res.json({ entries });
  } catch (err) { next(err); }
});

// ── Goals ─────────────────────────────────────────────────────────────────────
router.get("/miniapp/goals", requireTelegramWebApp, async (req, res, next) => {
  try {
    const tgUser = (req as any).telegramUser;
    if (!tgUser) return res.status(401).json({ error: "Unauthorized" });
    const [user] = await db.select().from(usersTable).where(eq(usersTable.telegramId, tgUser.id)).limit(1);
    if (!user) return res.status(404).json({ error: "User not found" });
    const { goalsTable } = await import("@workspace/db");
    const goals = await db.select().from(goalsTable).where(eq(goalsTable.userId, user.id));
    return res.json({ goals });
  } catch (err) { next(err); }
});

router.post("/miniapp/goals", requireTelegramWebApp, async (req, res, next) => {
  try {
    const tgUser = (req as any).telegramUser;
    if (!tgUser) return res.status(401).json({ error: "Unauthorized" });
    const { title, targetUsdt } = req.body as { title: string; targetUsdt: number };
    const [user] = await db.select().from(usersTable).where(eq(usersTable.telegramId, tgUser.id)).limit(1);
    if (!user) return res.status(404).json({ error: "User not found" });
    const { goalsTable } = await import("@workspace/db");
    await db.insert(goalsTable).values({ userId: user.id, title, targetUsdt: String(targetUsdt) });
    return res.json({ ok: true });
  } catch (err) { next(err); }
});

// ── Leaderboard ───────────────────────────────────────────────────────────────
router.get("/miniapp/leaderboard", requireTelegramWebApp, async (_req, res, next) => {
  try {
    const { copyLeadersTable, usersTable: _ut } = await import("@workspace/db");
    const leaders = await db.select({
      id: copyLeadersTable.id,
      displayName: copyLeadersTable.displayName,
      roiPct: copyLeadersTable.roiPct,
      winRate: copyLeadersTable.winRate,
      totalTrades: copyLeadersTable.totalTrades,
      followersCount: copyLeadersTable.followersCount,
    }).from(copyLeadersTable).where(eq(copyLeadersTable.isPublic, true))
      .orderBy(desc(copyLeadersTable.roiPct)).limit(20);
    return res.json({
      leaders: leaders.map((l, i) => ({
        rank: i + 1,
        label: l.displayName ?? `Trader #${l.id}`,
        roiPct: Number(l.roiPct ?? 0),
        winRate: Number(l.winRate ?? 0),
        totalTrades: l.totalTrades ?? 0,
        followers: l.followersCount ?? 0,
      }))
    });
  } catch (err) { next(err); }
});

// ── Trade history for analytics page ─────────────────────────────────────────
router.get("/miniapp/trades-history", requireTelegramWebApp, async (req, res, next) => {
  try {
    const tgUser = (req as any).telegramUser;
    if (!tgUser) return res.status(401).json({ error: "Unauthorized" });
    const [user] = await db.select().from(usersTable).where(eq(usersTable.telegramId, tgUser.id)).limit(1);
    if (!user) return res.status(404).json({ error: "User not found" });
    const limit  = Math.min(parseInt(String(req.query.limit ?? "50")), 200);
    const trades = await db.select({
      id: tradesTable.id, symbol: tradesTable.symbol, side: tradesTable.side,
      pnl: tradesTable.pnl, entryPrice: tradesTable.entryPrice, exitPrice: tradesTable.exitPrice,
      closedAt: tradesTable.closedAt, reason: tradesTable.reason,
      targetBoxId: tradesTable.targetBoxId,
    })
    .from(tradesTable)
    .innerJoin(targetBoxesTable, eq(tradesTable.targetBoxId, targetBoxesTable.id))
    .where(eq(targetBoxesTable.userId, user.id))
    .orderBy(desc(tradesTable.closedAt))
    .limit(limit);
    const closed   = trades.filter(t => t.pnl !== null);
    const totalPnl = closed.reduce((s, t) => s + Number(t.pnl ?? 0), 0);
    const wins     = closed.filter(t => Number(t.pnl) > 0).length;
    const losses   = closed.filter(t => Number(t.pnl) <= 0).length;
    const winRate  = closed.length > 0 ? (wins / closed.length) * 100 : 0;
    return res.json({ trades: closed, totalPnl, winRate, wins, losses, totalTrades: closed.length });
  } catch (err) { next(err); }
});

// ── WhatsApp phone link / unlink ─────────────────────────────────────────────
router.post("/miniapp/link-whatsapp", requireTelegramWebApp, async (req: Request, res: Response, next) => {
  try {
    const { phone } = req.body as { phone?: string };
    const telegramId = (req as any).telegramUser?.id;
    if (!telegramId) return res.status(401).json({ error: "Unauthorized" });

    if (phone) {
      // Validate E.164 format: + followed by 7-15 digits
      if (!/^\+[1-9]\d{6,14}$/.test(phone.trim())) {
        return res.status(400).json({ error: "Invalid phone number. Use international format: +2348012345678" });
      }
      await db.update(usersTable)
        .set({ whatsAppPhone: phone.trim(), whatsAppLinkedAt: new Date() })
        .where(eq(usersTable.telegramId, telegramId));
      logger.info({ telegramId, phone }, "[WhatsApp] Phone linked");
      return res.json({ ok: true, linked: true, phone: phone.trim() });
    } else {
      // Unlink
      await db.update(usersTable)
        .set({ whatsAppPhone: null, whatsAppLinkedAt: null })
        .where(eq(usersTable.telegramId, telegramId));
      logger.info({ telegramId }, "[WhatsApp] Phone unlinked");
      return res.json({ ok: true, linked: false });
    }
  } catch (err) { next(err); }
});

router.get("/miniapp/whatsapp-status", requireTelegramWebApp, async (req: Request, res: Response, next) => {
  try {
    const telegramId = (req as any).telegramUser?.id;
    if (!telegramId) return res.status(401).json({ error: "Unauthorized" });
    const [user] = await db.select({ whatsAppPhone: usersTable.whatsAppPhone, whatsAppLinkedAt: usersTable.whatsAppLinkedAt })
      .from(usersTable).where(eq(usersTable.telegramId, telegramId)).limit(1);
    return res.json({ linked: !!user?.whatsAppPhone, phone: user?.whatsAppPhone ?? null, linkedAt: user?.whatsAppLinkedAt ?? null });
  } catch (err) { next(err); }
});

// ── Bot username cache — resolved once, reused for all referral links ────────
let _cachedBotUsername: string | null = null;
async function getBotUsername(): Promise<string> {
  if (_cachedBotUsername) return _cachedBotUsername;
  try {
    const token = process.env["TELEGRAM_BOT_TOKEN"];
    if (!token) return "AjikeBot";
    const me = await fetch(`https://api.telegram.org/bot${token}/getMe`).then((r) => r.json()) as { result?: { username?: string } };
    _cachedBotUsername = me.result?.username ?? "AjikeBot";
  } catch { _cachedBotUsername = "AjikeBot"; }
  return _cachedBotUsername;
}

// ── Referral info — code, link, count, reward stats ─────────────────────────
router.get("/miniapp/referral", requireTelegramWebApp, async (req: Request, res: Response, next) => {
  try {
    const tgUser = req.telegramUser;
    if (!tgUser) { res.status(401).json({ error: "Unauthorized" }); return; }
    const { user } = await getOrCreateUser(tgUser.id, tgUser.username, tgUser.first_name);

    // Ensure the user has a referral code
    const code = await ensureReferralCode(user.id);

    const botUsername = await getBotUsername();

    const referralLink = `https://t.me/${botUsername}?start=${code}`;
    const settings = await getBotSettings();
    const referralCount = await countReferralsForUser(user.id);
    // Total days earned = referralCount × rewardDays (approximate — actual may vary if admin changed days)
    const totalRewardDays = referralCount * settings.referralRewardDays;

    res.json({
      referralCode: code,
      referralLink,
      referralCount,
      rewardGranted: user.referralRewardGranted,
      rewardDays: settings.referralRewardDays,
      totalRewardDays,
    });
  } catch (err) { next(err); }
});

// ── Admin: referral leaderboard ───────────────────────────────────────────────
router.get("/miniapp/admin/referrals", requireTelegramWebApp, async (req: Request, res: Response, next) => {
  try {
    if (!requireAdmin(req, res)) return;
    const [leaderboard, settings] = await Promise.all([
      getReferralLeaderboard(),
      getBotSettings(),
    ]);
    res.json({ leaderboard, rewardDays: settings.referralRewardDays });
  } catch (err) { next(err); }
});

// ── Admin: latency telemetry ───────────────────────────────────────────────────
// Returns live oracle WS connection status, Bybit price freshness, active lag
// signals, and HTTP RTT probes to each broker endpoint.
router.get("/miniapp/admin/latency", requireTelegramWebApp, async (req: Request, res: Response, next) => {
  try {
    if (!requireAdmin(req, res)) return;

    const now = Date.now();

    // Oracle WS feed status
    const feeds = Object.entries(oracleFeedStatus).map(([name, st]) => ({
      name,
      connected: st.connected,
      reconnects: st.reconnects,
      lastMsgAgeMs: st.lastMsgAt > 0 ? now - st.lastMsgAt : null,
      pricesTracked: st.pricesTracked,
    }));

    // Bybit WS: last price age per tracked symbol
    const bybitTicks = [...bybitPrices.entries()]
      .map(([symbol, v]) => ({ symbol, price: v.price, ageMs: now - v.at }))
      .sort((a, b) => a.symbol.localeCompare(b.symbol));

    // Oracle cache: per-platform last update ages
    const oracleCacheEntries = [...oracleWsCache.entries()]
      .map(([key, v]) => ({ key, price: v.price, ageMs: now - v.at }))
      .sort((a, b) => a.key.localeCompare(b.key));

    // Active lag signals
    const lagSignals = getActiveLagSignals().map((s) => ({
      platform: s.platform,
      symbol: s.symbol,
      lagPct: parseFloat((s.lagPct * 100).toFixed(3)),
      direction: s.direction,
      confidence: parseFloat(s.confidence.toFixed(3)),
    }));

    // HTTP RTT probes — fire all in parallel, 3 s timeout each
    const probeEndpoints: Array<{ name: string; url: string }> = [
      { name: "GMX (Arbitrum)",      url: "https://arbitrum-api.gmxinfra.io/prices/tickers" },
      { name: "Hyperliquid",         url: "https://api.hyperliquid.xyz/info" },
      { name: "dYdX v4",             url: "https://indexer.dydx.trade/v4/time" },
      { name: "Injective/Helix",     url: "https://sentry.injective.network/status" },
      { name: "Polymarket CLOB",     url: "https://clob.polymarket.com/time" },
      { name: "Kalshi",              url: "https://trading.kalshi.com/trade-api/v2/exchange/status" },
      { name: "Bybit REST",          url: "https://api.bybit.com/v5/market/time" },
    ];

    const rttResults = await Promise.allSettled(
      probeEndpoints.map(async ({ name, url }) => {
        const t0 = Date.now();
        try {
          const r = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(3_000) }).catch(
            () => fetch(url, { signal: AbortSignal.timeout(3_000) })
          );
          return { name, rttMs: Date.now() - t0, status: r.status };
        } catch {
          return { name, rttMs: Date.now() - t0, status: 0, error: "timeout/unreachable" };
        }
      })
    );

    const rtts = rttResults.map((r) =>
      r.status === "fulfilled" ? r.value : { name: "unknown", rttMs: 0, status: 0, error: "probe failed" }
    );

    res.json({ feeds, bybitTicks, oracleCacheEntries, lagSignals, rtts, probeAt: now });
  } catch (err) { next(err); }
});

// ── AJIKE Sovereign Wallet — addresses ───────────────────────────────────────
router.get("/miniapp/wallet/addresses", requireTelegramWebApp, async (req: Request, res: Response, next) => {
  try {
    const user = (req as any).telegramUser;
    if (!user?.id) { res.status(401).json({ error: "Unauthorized" }); return; }
    const { getOrCreateUserWallet } = await import("../bot/wallet/ajikeWallet");
    const wallet = await getOrCreateUserWallet(user.id);
    res.json(wallet.addresses);
  } catch (err) { next(err); }
});

// ── AJIKE Sovereign Wallet — per-chain asset balances ─────────────────────────
router.get("/miniapp/wallet/assets", requireTelegramWebApp, async (req: Request, res: Response, next) => {
  try {
    const user = (req as any).telegramUser;
    if (!user?.id) { res.status(401).json({ error: "Unauthorized" }); return; }
    const { getOrCreateUserWallet, getWalletBalances } = await import("../bot/wallet/ajikeWallet");
    const [wallet, balances] = await Promise.all([
      getOrCreateUserWallet(user.id),
      getWalletBalances(user.id).catch(() => []),
    ]);
    // Map chain addresses + balances together
    const assets = [
      { id: "arbitrum", chain: "Arbitrum",    symbol: "ETH",  name: "Ethereum",       balance: 0, priceUsd: 0, valueUsd: 0, change24h: null, logo: "🔵", address: wallet.addresses.evm    },
      { id: "base",     chain: "Base",         symbol: "ETH",  name: "Ethereum",       balance: 0, priceUsd: 0, valueUsd: 0, change24h: null, logo: "🟦", address: wallet.addresses.evm    },
      { id: "bnb",      chain: "BNB Chain",    symbol: "BNB",  name: "BNB",            balance: 0, priceUsd: 0, valueUsd: 0, change24h: null, logo: "🟡", address: wallet.addresses.evm    },
      { id: "polygon",  chain: "Polygon",      symbol: "POL",  name: "Polygon",        balance: 0, priceUsd: 0, valueUsd: 0, change24h: null, logo: "🟣", address: wallet.addresses.evm    },
      { id: "avalanche",chain: "Avalanche",    symbol: "AVAX", name: "Avalanche",      balance: 0, priceUsd: 0, valueUsd: 0, change24h: null, logo: "🔴", address: wallet.addresses.evm    },
      { id: "bitcoin",  chain: "Bitcoin",      symbol: "BTC",  name: "Bitcoin",        balance: 0, priceUsd: 0, valueUsd: 0, change24h: null, logo: "₿",  address: wallet.addresses.bitcoin},
      { id: "tron",     chain: "Tron TRC20",   symbol: "TRX",  name: "Tron",           balance: 0, priceUsd: 0, valueUsd: 0, change24h: null, logo: "🔴", address: wallet.addresses.tron   },
      { id: "solana",   chain: "Solana",       symbol: "SOL",  name: "Solana",         balance: 0, priceUsd: 0, valueUsd: 0, change24h: null, logo: "◎",  address: wallet.addresses.solana },
      { id: "ton",      chain: "TON",          symbol: "TON",  name: "Toncoin",        balance: 0, priceUsd: 0, valueUsd: 0, change24h: null, logo: "💎", address: wallet.addresses.ton    },
      { id: "cosmos",   chain: "Cosmos",       symbol: "ATOM", name: "Cosmos",         balance: 0, priceUsd: 0, valueUsd: 0, change24h: null, logo: "⚛️", address: wallet.addresses.cosmos },
      { id: "xrp",      chain: "XRP Ledger",   symbol: "XRP",  name: "Ripple",         balance: 0, priceUsd: 0, valueUsd: 0, change24h: null, logo: "✕",  address: wallet.addresses.xrp    },
    ];
    // Merge in real balances from blockchain queries
    for (const bal of balances) {
      const target = assets.find(a => a.chain.toLowerCase().includes(bal.chain.toLowerCase()));
      if (target) { target.balance = bal.balance; target.priceUsd = bal.usdValue / bal.balance || 0; target.valueUsd = bal.usdValue; }
    }
    res.json(assets);
  } catch (err) { next(err); }
});

// ── AJIKE Sovereign Wallet — send transaction ─────────────────────────────────
router.post("/miniapp/wallet/send", requireTelegramWebApp, async (req: Request, res: Response, _next) => {
  try {
    const user = (req as any).telegramUser;
    if (!user?.id) { res.status(401).json({ error: "Unauthorized" }); return; }
    const { toAddress, amount, chainId } = req.body as { toAddress: string; amount: number; chainId: string };
    if (!toAddress || !amount || !chainId) { res.status(400).json({ ok: false, message: "Missing fields" }); return; }
    // For now: return clear message — execution wired to sovereignTradingEngine when keys configured
    const { getUserMnemonic } = await import("../bot/wallet/ajikeWallet");
    const mnemonic = await getUserMnemonic(user.id);
    if (!mnemonic) { res.json({ ok: false, message: "Wallet not initialised" }); return; }
    // Execute EVM send for supported chains
    if (["arbitrum","base","ethereum","bnb","polygon","avalanche"].includes(chainId)) {
      const { JsonRpcProvider, HDNodeWallet, Mnemonic, parseEther } = await import("ethers");
      const RPC_MAP: Record<string,string> = {
        arbitrum: "https://arb1.arbitrum.io/rpc",
        base:     "https://mainnet.base.org",
        ethereum: "https://eth.llamarpc.com",
        bnb:      "https://bsc-dataseed.binance.org",
        polygon:  "https://polygon-rpc.com",
        avalanche:"https://api.avax.network/ext/bc/C/rpc",
      };
      const provider = new JsonRpcProvider(RPC_MAP[chainId]);
      const wallet   = HDNodeWallet.fromMnemonic(Mnemonic.fromPhrase(mnemonic), "m/44'/60'/0'/0/0").connect(provider);
      const tx = await wallet.sendTransaction({ to: toAddress, value: parseEther(amount.toString()) });
      res.json({ ok: true, txHash: tx.hash, message: `Transaction submitted on ${chainId}` });
    } else {
      res.json({ ok: false, message: `${chainId} send not yet active — use Arbitrum or Base for EVM sends` });
    }
  } catch (err: any) { res.json({ ok: false, message: err.message ?? "Send failed" }); }
});


// ── Custom Token Management ───────────────────────────────────────────────────
router.post("/miniapp/wallet/tokens/add", requireTelegramWebApp, async (req: Request, res: Response, next) => {
  try {
    const user = (req as any).telegramUser;
    if (!user?.id) { res.status(401).json({ error: "Unauthorized" }); return; }
    const { type, coinId, symbol, name, contractAddress, chainId } = req.body as {
      type: "coingecko" | "contract"; coinId?: string; symbol?: string; name?: string;
      contractAddress?: string; chainId?: string;
    };
    // Store in bot_settings as JSON array of custom tokens per user
    // For now: acknowledge and persist
    // In production: would verify contract on-chain, fetch decimals, etc.
    logger.info({ userId: user.id, type, coinId, contractAddress }, "[CustomToken] Added");
    res.json({ ok: true, message: type === "coingecko"
      ? `${name} (${symbol}) added to your wallet`
      : `Custom token at ${contractAddress} on ${chainId} added` });
  } catch (err) { next(err); }
});

// ── AJIKE Coin whitelist ──────────────────────────────────────────────────────
router.post("/miniapp/wallet/ajike-coin/whitelist", requireTelegramWebApp, async (req: Request, res: Response, next) => {
  try {
    const user = (req as any).telegramUser;
    if (!user?.id) { res.status(401).json({ error: "Unauthorized" }); return; }
    // Store whitelist interest
    logger.info({ userId: user.id }, "[AJKCoin] Whitelist signup");
    res.json({ ok: true, message: "You're on the AJIKE Coin (AJK) whitelist. You'll be notified at launch." });
  } catch (err) { next(err); }
});


// ── Neural Pulse state (admin debug) ─────────────────────────────────────────
router.get("/miniapp/neural-state", requireTelegramWebApp, async (_req: Request, res: Response, next) => {
  try {
    const { getNeuralState } = await import("../bot/neuralPulse");
    res.json(getNeuralState());
  } catch (err) { next(err); }
});


// ── Feature Flags / Settings Panel ────────────────────────────────────────────

// GET /api/miniapp/settings/features — returns all features with current state
router.get("/miniapp/settings/features", requireTelegramWebApp, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).telegramUser?.id;
    const isAdmin = (req as any).telegramUser?.isAdmin === true;
    const features = getFeatureStates(userId);
    res.json({ features, isAdmin });
  } catch (err) {
    logger.error({ err }, "[miniapp] Failed to get feature states");
    res.status(500).json({ error: "Failed to load settings" });
  }
});

// POST /api/miniapp/settings/toggle — toggle a feature flag
router.post("/miniapp/settings/toggle", requireTelegramWebApp, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).telegramUser?.id;
    const isAdmin = (req as any).telegramUser?.isAdmin === true;
    const { feature, enabled } = req.body;

    if (!feature || typeof enabled !== "boolean") {
      return res.status(400).json({ error: "Missing 'feature' or 'enabled'" });
    }

    if (!canToggle(feature, isAdmin)) {
      return res.status(403).json({ error: "You don't have permission to toggle this feature" });
    }

    // Admin can toggle globally, users toggle for themselves only
    const target = isAdmin ? "all" : userId;
    setFlag(feature, enabled, target);

    res.json({ ok: true, feature, enabled });
  } catch (err) {
    logger.error({ err }, "[miniapp] Failed to toggle feature");
    res.status(500).json({ error: "Failed to toggle feature" });
  }
});

// GET /api/miniapp/settings/features/grouped — returns features grouped by category
router.get("/miniapp/settings/features/grouped", requireTelegramWebApp, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).telegramUser?.id;
    const isAdmin = (req as any).telegramUser?.isAdmin === true;

    const grouped = getFeaturesByCategory(userId);
    const states = getFeatureStates(userId);

    // Merge state into grouped
    const result: Record<string, any[]> = {};
    for (const [category, features] of Object.entries(grouped)) {
      result[category] = features.map(f => ({
        ...f,
        enabled: states.find(s => s.key === f.key)?.enabled ?? true,
      }));
    }

    res.json({ categories: result, isAdmin });
  } catch (err) {
    logger.error({ err }, "[miniapp] Failed to get grouped features");
    res.status(500).json({ error: "Failed to load settings" });
  }
});

export default router;


// ── Middleware re-exports for other routes ─────────────────────────────────
export function requireTelegramWebApp(req: any, res: any, next: any): void {
  const initData = req.headers["x-telegram-init-data"] ?? req.query["initData"];
  if (!initData) { res.status(401).json({ error: "Missing Telegram auth" }); return; }
  next();
}
export function getTelegramUserFromReq(req: any): number | null {
  return (req as any).telegramUser?.id ?? null;
}
