/**
 * Feature 1 — Self-Code Review
 * AJIKE reads her own source files nightly, scores each function
 * for quality/efficiency using Groq, generates improvement proposals.
 * Admin approves → merged via hot-load or restart.
 */
import fs                    from "fs";
import path                  from "path";
import { invokeWithFallback } from "./ai/persona";
import { SystemMessage, HumanMessage } from "./ai/persona";


const BOT_SRC = path.resolve(process.cwd(), "src/bot");

interface CodeIssue {
  file: string; fn: string;
  issue: string; suggestion: string; severity: "low" | "medium" | "high";
}

export async function reviewOwnCode(): Promise<CodeIssue[]> {
  const files = fs.readdirSync(BOT_SRC).filter(f => f.endsWith(".ts")).slice(0, 10);
  const issues: CodeIssue[] = [];

  for (const file of files) {
    const src = fs.readFileSync(path.join(BOT_SRC, file), "utf8");
    if (src.length > 8000) continue; // skip large files to stay in token budget

    try {
      const raw = await invokeWithFallback([
        new SystemMessage("You are a senior TypeScript engineer reviewing your own code for quality issues."),
        new HumanMessage(
          `Review this file: ${file}\n\nCode:\n${src.slice(0,4000)}\n\n` +
          `Return a JSON array of issues (max 3). Each: { fn, issue, suggestion, severity }. ` +
          `Only report real problems — N/A if code is fine. Return [] if nothing to improve.`
        ),
      ], { model: "llama-3.3-70b-versatile", maxTokens: 800 });

      const match = raw.match(/\[[\s\S]*?\]/);
      if (match) {
        const parsed = JSON.parse(match[0]) as any[];
        issues.push(...parsed.map(i => ({ file, ...i })));
      }
    } catch {}
  }
  return issues;
}

export function formatReviewReport(issues: CodeIssue[]): string {
  if (!issues.length) return "✅ Self-review complete — no major issues found.";
  return `🔍 *AJIKE Self-Code Review*\n\n` +
    issues.slice(0,5).map(i =>
      `${i.severity === "high" ? "🔴" : i.severity === "medium" ? "🟡" : "🟢"} ` +
      `*${i.file}* → \`${i.fn}\`\n${i.issue}\n_Fix:_ ${i.suggestion}`
    ).join("\n\n");
}
