/**
 * F140 — AI Code Documentation Generator
 * Every new deployment: auto-generates documentation for all new/changed files.
 */
import { groqChat } from "./groqQueue";

import * as fs      from "fs";
import * as path    from "path";

export async function generateModuleDoc(filePath: string): Promise<string> {
  try {
    const code = fs.readFileSync(filePath, "utf-8"); // first 2000 chars
    return groqChat([
      { role: "system", content: "Generate concise API documentation for this TypeScript module. Include: purpose, exports, usage examples. Max 200 words." },
      { role: "user", content: `File: ${path.basename(filePath)}\n\n${code}` }
    ], { maxTokens: 1000, priority: 2 });
  } catch { return `Documentation unavailable for ${filePath}`; }
}

export async function generateAllDocs(): Promise<Record<string, string>> {
  const botDir = path.join(__dirname);
  const files  = fs.readdirSync(botDir).filter(f => f.endsWith(".ts")).slice(0, 10);
  const docs: Record<string, string> = {};
  for (const f of files) {
    docs[f] = await generateModuleDoc(path.join(botDir, f));
  }
  return docs;
}
