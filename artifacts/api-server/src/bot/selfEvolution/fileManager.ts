/**
 * fileManager.ts — AJIKE Autonomous File Manager
 *
 * AJIKE can autonomously:
 *   1. Read any file in her root
 *   2. Write/create new files
 *   3. Update existing files
 *   4. Delete files
 *   5. List directories
 *   6. Create directories
 *   7. Git commit changes
 *   8. Save paths for later use
 *
 * This is her filesystem access layer. She uses it to:
 *   - Fix bugs (read error → write fix)
 *   - Add new skills (write new .ts files)
 *   - Update configs (read → modify → write)
 *   - Commit her own changes to git
 *
 * All operations are sandboxed to the project root.
 */

import { promises as fs } from "fs";
import { exec } from "child_process";
import { promisify } from "util";
import path from "path";
import { logger } from "../../lib/logger";

const execAsync = promisify(exec);
const ROOT = process.cwd();

// ── Security: ensure path stays within project root ───────────────────────────

function safePath(filePath: string): string {
  const resolved = path.resolve(ROOT, filePath);
  if (!resolved.startsWith(ROOT)) {
    throw new Error(`Path traversal blocked: ${filePath}`);
  }
  return resolved;
}

// ── Read a file ───────────────────────────────────────────────────────────────

export async function readFile(filePath: string): Promise<string> {
  const full = safePath(filePath);
  const content = await fs.readFile(full, "utf-8");
  logger.info({ filePath, size: content.length }, "[FILE] Read");
  return content;
}

// ── Write a file (create or overwrite) ────────────────────────────────────────

export async function writeFile(filePath: string, content: string): Promise<void> {
  const full = safePath(filePath);
  const dir = path.dirname(full);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(full, content, "utf-8");
  logger.info({ filePath, size: content.length }, "[FILE] Written");
}

// ── Append to a file ──────────────────────────────────────────────────────────

export async function appendFile(filePath: string, content: string): Promise<void> {
  const full = safePath(filePath);
  const dir = path.dirname(full);
  await fs.mkdir(dir, { recursive: true });
  await fs.appendFile(full, content, "utf-8");
  logger.info({ filePath, appended: content.length }, "[FILE] Appended");
}

// ── Delete a file ──────────────────────────────────────────────────────────────

export async function deleteFile(filePath: string): Promise<void> {
  const full = safePath(filePath);
  await fs.unlink(full);
  logger.info({ filePath }, "[FILE] Deleted");
}

// ── List a directory ──────────────────────────────────────────────────────────

export async function listDir(dirPath: string): Promise<string[]> {
  const full = safePath(dirPath);
  const entries = await fs.readdir(full, { withFileTypes: true });
  return entries.map(e => `${e.isDirectory() ? "[dir]" : "[file]"} ${e.name}`);
}

// ── Create a directory ───────────────────────────────────────────────────────

export async function createDir(dirPath: string): Promise<void> {
  const full = safePath(dirPath);
  await fs.mkdir(full, { recursive: true });
  logger.info({ dirPath }, "[FILE] Directory created");
}

// ── Check if file exists ──────────────────────────────────────────────────────

export async function fileExists(filePath: string): Promise<boolean> {
  const full = safePath(filePath);
  try {
    await fs.access(full);
    return true;
  } catch {
    return false;
  }
}

// ── Search files by pattern (grep) ─────────────────────────────────────────────

export async function searchFiles(
  pattern: string,
  dir?: string
): Promise<{ file: string; line: number; content: string }[]> {
  const searchDir = dir ? safePath(dir) : `${ROOT}/artifacts/api-server/src`;
  try {
    const { stdout } = await execAsync(
      `grep -rn "${pattern}" ${searchDir} --include="*.ts" --include="*.js" --include="*.json" 2>/dev/null | head -50`,
      { timeout: 10000 }
    );
    return stdout.trim().split("\n").filter(Boolean).map(line => {
      const [file, lineNum, ...rest] = line.split(":");
      return { file, line: parseInt(lineNum), content: rest.join(":") };
    });
  } catch {
    return [];
  }
}

// ── Git operations ────────────────────────────────────────────────────────────

export async function gitCommit(message: string, files?: string[]): Promise<void> {
  try {
    if (files && files.length > 0) {
      for (const f of files) {
        await execAsync(`git add ${safePath(f)}`, { timeout: 5000 });
      }
    } else {
      await execAsync("git add -A", { timeout: 5000 });
    }
    await execAsync(`git commit -m "${message.replace(/"/g, '\\"')}"`, { timeout: 10000 });
    logger.info({ message }, "[GIT] Committed");
  } catch (err) {
    logger.error({ err }, "[GIT] Commit failed");
  }
}

export async function gitPush(): Promise<void> {
  try {
    await execAsync("git push", { timeout: 30000 });
    logger.info("[GIT] Pushed");
  } catch (err) {
    logger.error({ err }, "[GIT] Push failed");
  }
}

// ── Save a path for later use (registry) ───────────────────────────────────────

const PATH_REGISTRY = new Map<string, string>();

export function savePath(name: string, path: string): void {
  PATH_REGISTRY.set(name, path);
  logger.info({ name, path }, "[PATH] Saved to registry");
}

export function getSavedPath(name: string): string | undefined {
  return PATH_REGISTRY.get(name);
}

export function listSavedPaths(): Record<string, string> {
  return Object.fromEntries(PATH_REGISTRY);
}
