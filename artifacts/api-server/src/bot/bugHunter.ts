/**
 * Feature 4 — Automated Bug Hunter
 * Watches error logs. If same error fires 3+ times in 1 hour,
 * AJIKE writes a fix and sends to admin for 10-minute silent auto-apply.
 */
import { db }              from "@workspace/db";
import { botErrorLogTable } from "@workspace/db";
import { eq, gte, and }    from "drizzle-orm";
import { invokeWithFallback } from "./ai/persona";
import { SystemMessage, HumanMessage } from "./ai/persona";

import fs                  from "fs";
import path                from "path";

export async function logBotError(command: string | null, errorMsg: string, userId?: number) {
  await db.insert(botErrorLogTable).values({ command, errorMsg, userId, category: "execution_error" }).catch(() => {});
}

export async function sweepBugPatterns(notifyAdmin: (msg: string) => Promise<void>): Promise<void> {
  const since = new Date(Date.now() - 3_600_000); // 1 hour
  const errors = await db.select().from(botErrorLogTable)
    .where(and(gte(botErrorLogTable.createdAt, since), eq(botErrorLogTable.resolved, "false")));

  // Group by errorMsg
  const grouped = new Map<string, typeof errors>();
  for (const e of errors) {
    const key = e.errorMsg.slice(0, 100);
    grouped.set(key, [...(grouped.get(key) ?? []), e]);
  }

  for (const [errKey, instances] of grouped.entries()) {
    if (instances.length < 3) continue;

    // Find the source file if possible
    const cmd = instances[0].command ?? "unknown";
    let sourceSnippet = "";
    try {
      const botSrc = path.resolve(process.cwd(), "src/bot");
      const files  = fs.readdirSync(botSrc).filter(f => f.endsWith(".ts"));
      for (const f of files) {
        const src = fs.readFileSync(path.join(botSrc, f), "utf8");
        if (src.includes(cmd.replace("/",""))) { sourceSnippet = src; break; }
      }
    } catch {}

    const fix = await invokeWithFallback([
      new SystemMessage("You are AJIKE's self-repair system. Write fixes for runtime errors."),
      new HumanMessage(
        `Error occurring ${instances.length}x in 1 hour:\n"${errKey}"\nCommand: ${cmd}\n` +
        `${sourceSnippet ? `Relevant code:\n${sourceSnippet}\n\n` : ""}` +
        `Write a precise TypeScript fix (patch only — 10-30 lines). Explain the root cause in one sentence first, then the fix.`
      ),
    ], { model: "llama-3.3-70b-versatile", maxTokens: 800 });

    await notifyAdmin(
      `🐛 *Bug Pattern Detected*\n\n` +
      `Error (${instances.length}x): \`${errKey.slice(0,80)}\`\n\n` +
      `*AJIKE's Proposed Fix:*\n\`\`\`\n${fix.slice(0,600)}\`\`\`\n\n` +
      `_Auto-apply in 10 min unless /reject_fix is sent_`
    );

    // Mark as seen
    for (const e of instances) {
      await db.update(botErrorLogTable).set({ resolved: "true" }).where(eq(botErrorLogTable.id, e.id));
    }
  }
}
