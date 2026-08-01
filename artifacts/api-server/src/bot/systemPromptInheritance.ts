/**
 * Feature 10 — System Prompt Inheritance
 * When AJIKE teaches a user something (risk style, preferred assets, comm style),
 * it gets injected permanently into their personal sub-prompt.
 * Every future session starts with full context — no re-explaining.
 */
import { db }          from "@workspace/db";
import { memoryTable } from "@workspace/db";
import { eq, and }     from "drizzle-orm";
import { invokeWithFallback } from "./ai/persona";
import { SystemMessage, HumanMessage } from "./ai/persona";
import { logger }      from "../lib/logger";

export async function extractAndInheritContext(
  userId: number,
  recentConversation: string
): Promise<void> {
  if (!recentConversation || recentConversation.length < 100) return;

  try {
    const extracted = await invokeWithFallback([
      new SystemMessage("You are AJIKE's memory extractor. Extract permanent user preferences from conversation."),
      new HumanMessage(
        `From this conversation, extract any permanent facts about the user that should be remembered forever:\n\n${recentConversation}\n\n` +
        `Examples: preferred risk level, favourite assets, communication style, goals, timezone, trading experience.\n` +
        `Return ONLY a JSON object: { "riskStyle": "low", "preferredAssets": ["BTC","ETH"], "commsStyle": "brief", "experience": "intermediate", "notes": "..." }. ` +
        `Return {} if nothing significant was learned.`
      ),
    ], { model: "llama-3.3-70b-versatile", maxTokens: 300 });

    const match = extracted.match(/\{[\s\S]*?\}/);
    if (!match) return;
    const prefs = JSON.parse(match[0]);
    if (!Object.keys(prefs).length) return;

    // Store as a high-importance memory node that gets injected into system prompt
    await (db.insert(memoryTable) as any).values({
      userId,
      type: "inherited_context",
      content: JSON.stringify(prefs),
      importance: 10,
    }).catch(() => {});

    logger.info({ userId, keys: Object.keys(prefs) }, "[systemPromptInheritance] Context inherited");
  } catch (err) {
    logger.warn({ err }, "[systemPromptInheritance] Extraction failed");
  }
}

export async function buildPersonalisedSystemPrompt(userId: number, basePrompt: string): Promise<string> {
  const inherited = await db.select({ content: memoryTable.content })
    .from(memoryTable)
    .where(and(eq(memoryTable.userId, userId), eq((memoryTable as any).type, "inherited_context")))
    .limit(5);

  if (!inherited.length) return basePrompt;

  const ctx = inherited.map(r => {
    try { return JSON.stringify(JSON.parse(r.content)); } catch { return r.content; }
  }).join(", ");

  return `${basePrompt}\n\n[PERSONAL CONTEXT FOR THIS USER: ${ctx}]`;
}
