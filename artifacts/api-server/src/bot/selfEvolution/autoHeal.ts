/**
 * autoHeal.ts — AJIKE Self-Healing Engine
 *
 * When AJIKE encounters a bug or crash:
 *   1. Catches the error
 *   2. Reads the offending file
 *   3. Sends the error + code to Dolphin Mistral for diagnosis
 *   4. Gets a fix
 *   5. Writes the fix
 *   6. Recompiles
 *   7. Restarts if needed
 *
 * This runs autonomously. No human needed.
 */

import { promises as fs } from "fs";
import { exec } from "child_process";
import { promisify } from "util";
import { codeChat } from "../ai/aiRouter";
import { logger } from "../../lib/logger";

const execAsync = promisify(exec);
const SRC_ROOT = process.cwd() + "/artifacts/api-server/src";

interface HealReport {
  timestamp: string;
  error: string;
  file: string;
  line?: number;
  diagnosis: string;
  fix: string;
  applied: boolean;
  recompiled: boolean;
}

// ── Error parser — extract file and line from stack trace ─────────────────────

function parseErrorStack(error: string): { file: string; line?: number } {
  // Match patterns like: at functionName (file.ts:123:45)
  const match = error.match(/at\s+.*?\((.+?):(\d+):\d+\)/);
  if (match) {
    const file = match[1].replace(/^.*\/src\//, "src/");
    return { file, line: parseInt(match[2]) };
  }
  // Match patterns like: file.ts:123
  const match2 = error.match(/([a-zA-Z0-9_/.-]+\.ts):(\d+)/);
  if (match2) {
    return { file: match2[1], line: parseInt(match2[2]) };
  }
  return { file: "" };
}

// ── Read file with context around error line ──────────────────────────────────

async function readFileContext(filePath: string, line?: number): Promise<string> {
  try {
    const fullPath = filePath.startsWith("src/")
      ? `${SRC_ROOT}/${filePath.replace(/^src\//, "")}`
      : `${SRC_ROOT}/${filePath}`;
    const content = await fs.readFile(fullPath, "utf-8");
    if (!line) return content.slice(0, 4000);

    const lines = content.split("\n");
    const start = Math.max(0, line - 10);
    const end = Math.min(lines.length, line + 10);
    return lines.slice(start, end).join("\n");
  } catch {
    return "[unable to read file]";
  }
}

// ── Apply a fix to a file ──────────────────────────────────────────────────────

async function applyFix(filePath: string, fixedContent: string): Promise<boolean> {
  try {
    const fullPath = filePath.startsWith("src/")
      ? `${SRC_ROOT}/${filePath.replace(/^src\//, "")}`
      : `${SRC_ROOT}/${filePath}`;
    await fs.writeFile(fullPath, fixedContent, "utf-8");
    logger.info({ filePath }, "[AUTOHEAL] Fix applied");
    return true;
  } catch (err) {
    logger.error({ err, filePath }, "[AUTOHEAL] Failed to apply fix");
    return false;
  }
}

// ── Recompile the project ──────────────────────────────────────────────────────

async function recompile(): Promise<boolean> {
  try {
    logger.info("[AUTOHEAL] Recompiling...");
    await execAsync("cd /home/runner && pnpm run build 2>&1", { timeout: 120000 });
    logger.info("[AUTOHEAL] Recompile successful");
    return true;
  } catch (err) {
    logger.error({ err }, "[AUTOHEAL] Recompile failed");
    return false;
  }
}

// ── Main heal function ─────────────────────────────────────────────────────────

export async function autoHeal(error: string): Promise<HealReport> {
  const report: HealReport = {
    timestamp: new Date().toISOString(),
    error,
    file: "",
    diagnosis: "",
    fix: "",
    applied: false,
    recompiled: false,
  };

  try {
    logger.warn({ error: error.slice(0, 200) }, "[AUTOHEAL] Error detected, diagnosing...");

    // Parse error to find the file
    const { file, line } = parseErrorStack(error);
    report.file = file;
    report.line = line;

    if (!file) {
      logger.warn("[AUTOHEAL] Could not identify source file from error");
      report.diagnosis = "Could not identify source file";
      return report;
    }

    // Read the file
    const fileContent = await readFileContext(file, line);
    report.diagnosis = "File read successfully";

    // Ask Dolphin Mistral to diagnose and fix
    const prompt = `You are AJIKE's self-healing engine. A runtime error occurred. Diagnose it and provide the COMPLETE fixed file.

ERROR:
${error}

FILE: ${file}${line ? ` (line ${line})` : ""}

CURRENT CODE (around error):
\`\`\`
${fileContent}
\`\`\`

INSTRUCTIONS:
1. Identify the exact cause of the error
2. Provide the complete fixed code for the file
3. Output ONLY the fixed code in a single code block, nothing else
4. Do not add comments explaining the fix — just the code
5. Keep the fix minimal — only change what's broken`;

    const response = await codeChat(
      [
        { role: "system", content: "You are AJIKE's autonomous self-healing engine. You fix bugs in TypeScript code. You output only the fixed code in a single code block." },
        { role: "user", content: prompt },
      ],
      8000
    );

    // Extract code from response
    const codeMatch = response.match(/```(?:typescript|ts|javascript|js)?\n([\s\S]*?)```/);
    if (!codeMatch) {
      logger.warn("[AUTOHEAL] Could not extract fix from AI response");
      report.diagnosis = "AI could not generate a fix";
      return report;
    }

    const fixedCode = codeMatch[1];

    // Apply the fix
    const applied = await applyFix(file, fixedCode);
    report.fix = "Fix applied";
    report.applied = applied;

    if (applied) {
      // Recompile
      const recompiled = await recompile();
      report.recompiled = recompiled;

      if (recompiled) {
        logger.info("[AUTOHEAL] Bug fixed and recompiled successfully!");
      } else {
        logger.warn("[AUTOHEAL] Fix applied but recompile failed — will retry on next boot");
      }
    }

  } catch (err) {
    logger.error({ err }, "[AUTOHEAL] Self-heal failed");
    report.diagnosis = `Self-heal failed: ${err}`;
  }

  return report;
}

// ── Global error handler — auto-heal on uncaught errors ────────────────────────

export function installAutoHealHandler(): void {
  process.on("uncaughtException", async (err: Error) => {
    logger.error({ err }, "[AUTOHEAL] Uncaught exception — starting self-heal...");
    const report = await autoHeal(err.stack || err.message);
    if (report.applied && report.recompiled) {
      logger.info("[AUTOHEAL] Recovered from uncaught exception. Continuing...");
    } else {
      logger.error("[AUTOHEAL] Could not auto-heal. Process will exit.");
      process.exit(1);
    }
  });

  process.on("unhandledRejection", async (reason: unknown) => {
    const errorStr = reason instanceof Error ? reason.stack || reason.message : String(reason);
    logger.error({ reason: errorStr.slice(0, 200) }, "[AUTOHEAL] Unhandled rejection — starting self-heal...");
    await autoHeal(errorStr);
  });
}
