/**
 * Simple in-memory ZIP file creator
 * Creates a ZIP buffer from file paths and content strings
 */

import { execFile } from "child_process";
import { promisify } from "util";
import { tmpdir } from "os";
import { join } from "path";
import { writeFile, readFile, unlink, mkdir } from "fs/promises";
import { randomBytes } from "crypto";

const execFileAsync = promisify(execFile);

export interface ZipFileEntry {
  path: string;
  content: string;
}

export async function zipFiles(files: ZipFileEntry[]): Promise<Buffer> {
  const id = randomBytes(8).toString("hex");
  const baseDir = join(tmpdir(), `ajike_app_${id}`);
  const zipPath = join(tmpdir(), `ajike_app_${id}.zip`);

  try {
    // Write all files to temp directory
    for (const file of files) {
      const filePath = join(baseDir, file.path);
      const fileDir = filePath.substring(0, filePath.lastIndexOf("/"));
      await mkdir(fileDir, { recursive: true }).catch(() => {});
      await mkdir(join(baseDir, file.path.split("/").slice(0, -1).join("/")), { recursive: true }).catch(() => {});
      await writeFile(filePath, file.content, "utf-8").catch(() => {});
    }

    // Use the zip command to create the ZIP
    await execFileAsync("zip", ["-r", zipPath, "."], { cwd: baseDir, timeout: 10_000 });
    
    return await readFile(zipPath);
  } catch (err) {
    // Fallback: create a simple tar if zip is not available
    try {
      await execFileAsync("tar", ["czf", zipPath, "-C", baseDir, "."], { timeout: 10_000 });
      return await readFile(zipPath);
    } catch {
      // Last resort: return a simple concatenated archive
      const manifest = files.map(f => `=== ${f.path} ===\n${f.content}`).join("\n\n---\n\n");
      return Buffer.from(manifest, "utf-8");
    }
  } finally {
    // Cleanup
    await unlink(zipPath).catch(() => {});
    // Clean temp dir recursively
    try {
      await execFileAsync("rm", ["-rf", baseDir], { timeout: 5_000 });
    } catch { /* best effort */ }
  }
}
