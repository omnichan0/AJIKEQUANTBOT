/**
 * Trade Reasoning Journal
 * Every AJIKE trade gets an AI-generated plain-English reason stored to DB
 * User can ask "why did you short ETH on Tuesday?" and AJIKE pulls it up
 */
import { db }       from "@workspace/db";
import { tradeJournalTable } from "@workspace/db";
import { eq }       from "drizzle-orm";
import { storeMemory, ragSearch } from "./repo";

export async function logTradeReason(userId: number, tradeId: number, reason: string, symbol: string) {
  await db.insert(tradeJournalTable).values({ userId, tradeId, notes: reason });
  // Also store in memory RAG for natural language recall
  await storeMemory(userId, `Trade on ${symbol}: ${reason}`, "context");
}

export async function recallTradeReason(userId: number, query: string): Promise<string> {
  const hits = await ragSearch(userId, query, 5);
  if (!hits.length) return "No matching trade reasoning found in memory.";
  return `📓 *Trade Reasoning for "${query}":*\n\n${hits.join("\n\n")}`;
}

export async function annotateJournalEntry(
  userId: number, tradeId: number,
  emotionRating: number, mistakeFlag: string | null, lessonLearned: string
) {
  const existing = await db.select().from(tradeJournalTable)
    .where(eq(tradeJournalTable.tradeId, tradeId)).limit(1);
  if (existing.length) {
    await db.update(tradeJournalTable)
      .set({ emotionRating, mistakeFlag, lessonLearned })
      .where(eq(tradeJournalTable.id, existing[0].id));
  } else {
    await db.insert(tradeJournalTable).values({ userId, tradeId, emotionRating, mistakeFlag, lessonLearned });
  }
}
