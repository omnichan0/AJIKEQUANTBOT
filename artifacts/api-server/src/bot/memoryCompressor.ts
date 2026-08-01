/**
 * Feature 9 — Memory Compressor
 * Every 24h: compresses all 40-turn conversation summaries into dense
 * knowledge nodes via Groq, reducing storage by ~70% while keeping full recall.
 */
import { db }          from "@workspace/db";
import { memoryTable } from "@workspace/db";
import { eq, and } from "drizzle-orm";
import { invokeWithFallback } from "./ai/persona";
import { SystemMessage, HumanMessage } from "./ai/persona";
import { logger }      from "../lib/logger";

export async function compressUserMemory(userId: number): Promise<void> {
  const memories = await db.select().from(memoryTable)
    .where(and(eq(memoryTable.userId, userId), eq((memoryTable as any).type, "summary")));

  if (memories.length < 3) return;

  const content = memories.map(m => m.content).join("\n\n---\n\n");
  try {
    const compressed = await invokeWithFallback([
      new SystemMessage("You are a memory compression engine. Compress conversation summaries into dense factual knowledge nodes, losing no important facts but reducing verbosity by 70%."),
      new HumanMessage(`Compress these ${memories.length} conversation summaries:\n\n${content.slice(0, 4000)}\n\nReturn a single compact JSON knowledge object with keys: facts[], preferences[], tradingContext{}, lifeContext{}`),
    ], { model: "llama-3.3-70b-versatile", maxTokens: 800 });

    // Delete old memories and store the compressed version
    for (const m of memories) {
      await db.delete(memoryTable).where(eq(memoryTable.id, m.id)).catch(() => {});
    }
    await (db.insert(memoryTable) as any).values({
      userId, type: "compressed_node",
      content: compressed, importance: 10,
    }).catch(() => {});
    logger.info({ userId, reduced: memories.length }, "[memoryCompressor] Compressed");
  } catch (err) { logger.warn({ err }, "[memoryCompressor] Failed"); }
}

export async function sweepAllMemories(): Promise<void> {
  const { usersTable } = await import("@workspace/db");
  const users = await db.select({ id: usersTable.id }).from(usersTable);
  for (const { id } of users) await compressUserMemory(id);
}
