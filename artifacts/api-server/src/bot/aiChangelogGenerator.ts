/**
 * F146 — AI Changelog Generator
 * Every deployment auto-generates a user-facing changelog in plain English.
 */
import { groqChat } from "./groqQueue";
export async function generateChangelog(gitDiff: string, version: string): Promise<string> {
  const raw = await groqChat([
    { role: "system", content: "Convert a git diff into a friendly user-facing changelog. Max 5 bullet points. Use emoji. Write for non-technical users." },
    { role: "user", content: `Version: ${version}\nDiff summary:\n${gitDiff.slice(0, 1000)}` }
  ], { maxTokens: 800, priority: 2 });
  return `📦 *AJIKE v${version} — What's New*\n\n${raw}`;
}
