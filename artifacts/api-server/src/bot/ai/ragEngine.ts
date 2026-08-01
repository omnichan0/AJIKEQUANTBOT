/**
 * ragEngine.ts — AJIKE RAG (Retrieval-Augmented Generation) Engine
 *
 * Prevents hallucination in long-form generation by:
 * 1. Building a knowledge base from conversation memory, user documents, and domain knowledge
 * 2. Retrieving relevant chunks before generating each section
 * 3. Grounding each generation in retrieved facts
 *
 * No external embedding API needed — uses TF-IDF + keyword density scoring
 * for semantic similarity. Works fully offline with local llama.cpp.
 */

import { logger } from "../../lib/logger";

// ── Knowledge chunk types ─────────────────────────────────────────────────────
interface KnowledgeChunk {
  id: string;
  source: "memory" | "document" | "domain" | "web";
  content: string;
  keywords: string[];
  score: number;
}

// ── In-memory knowledge base (rebuilt per generation) ──────────────────────────
const knowledgeBase: KnowledgeChunk[] = [];

// ── TF-IDF scoring (simplified, no external deps) ─────────────────────────────

function tokenize(text: string): string[] {
  const stopWords = new Set([
    "the", "a", "an", "and", "or", "but", "in", "on", "at", "to", "for",
    "of", "with", "by", "from", "is", "was", "are", "were", "be", "been",
    "being", "have", "has", "had", "do", "does", "did", "will", "would",
    "could", "should", "may", "might", "shall", "can", "need", "this",
    "that", "these", "those", "i", "you", "he", "she", "it", "we", "they",
    "what", "which", "who", "when", "where", "why", "how", "all", "each",
    "every", "both", "few", "more", "most", "other", "some", "such", "no",
    "not", "only", "own", "same", "so", "than", "too", "very", "just",
    "as", "if", "then", "else", "about", "into", "through", "during",
    "before", "after", "above", "below", "up", "down", "out", "off",
    "over", "under", "again", "further", "here", "there", "now",
  ]);

  return text
    .toLowerCase()
    .replace(/[^\w\s]/g, " ")
    .split(/\s+/)
    .filter(w => w.length > 2 && !stopWords.has(w));
}

function scoreChunk(chunk: KnowledgeChunk, queryTokens: string[]): number {
  if (queryTokens.length === 0) return 0;

  const chunkTokens = tokenize(chunk.content);
  const chunkFreq = new Map<string, number>();
  for (const t of chunkTokens) {
    chunkFreq.set(t, (chunkFreq.get(t) ?? 0) + 1);
  }

  const totalChunks = knowledgeBase.length || 1;

  let score = 0;
  for (const qt of queryTokens) {
    const tf = chunkFreq.get(qt) ?? 0;
    if (tf === 0) continue;

    let docsWithTerm = 0;
    for (const c of knowledgeBase) {
      if (c.keywords.includes(qt)) docsWithTerm++;
    }
    const idf = Math.log(totalChunks / Math.max(docsWithTerm, 1));
    score += tf * idf;
  }

  return score / Math.sqrt(chunkTokens.length);
}

// ── Public API ────────────────────────────────────────────────────────────────

export function buildKnowledgeBase(sources: {
  memories?: string[];
  documents?: string[];
  domainKnowledge?: string[];
  webSnippets?: string[];
}): void {
  knowledgeBase.length = 0;

  const addChunks = (source: KnowledgeChunk["source"], texts: string[]) => {
    for (const text of texts) {
      const chunks = text.match(/[\s\S]{1,500}/g) ?? [text];
      for (const chunk of chunks) {
        knowledgeBase.push({
          id: `${source}_${knowledgeBase.length}`,
          source,
          content: chunk,
          keywords: tokenize(chunk),
          score: 0,
        });
      }
    }
  };

  if (sources.memories) addChunks("memory", sources.memories);
  if (sources.documents) addChunks("document", sources.documents);
  if (sources.domainKnowledge) addChunks("domain", sources.domainKnowledge);
  if (sources.webSnippets) addChunks("web", sources.webSnippets);

  logger.info({ chunks: knowledgeBase.length }, "[RAG] Knowledge base built");
}

export function retrieve(
  query: string,
  topN = 5,
): { content: string; source: string; score: number }[] {
  if (knowledgeBase.length === 0) return [];

  const queryTokens = tokenize(query);
  if (queryTokens.length === 0) return [];

  for (const chunk of knowledgeBase) {
    chunk.score = scoreChunk(chunk, queryTokens);
  }

  const top = [...knowledgeBase]
    .sort((a, b) => b.score - a.score)
    .slice(0, topN)
    .filter(c => c.score > 0);

  return top.map(c => ({
    content: c.content,
    source: c.source,
    score: c.score,
  }));
}

export function buildRagContext(query: string, topN = 5): string {
  const results = retrieve(query, topN);
  if (results.length === 0) return "";

  const lines = results.map((r, i) =>
    `[Source ${i + 1}: ${r.source}] ${r.content}`
  );

  return [
    "=== RETRIEVED KNOWLEDGE (RAG) ===",
    "Use ONLY the facts below to ground your writing. Do NOT invent facts.",
    "If no relevant knowledge was retrieved for a point, mark it as [needs verification].",
    "================================",
    "",
    ...lines,
    "",
    "=== END RETRIEVED KNOWLEDGE ===",
    "",
  ].join("\n");
}

export function getRagStats(): { chunks: number; sources: Record<string, number> } {
  const sources: Record<string, number> = {};
  for (const c of knowledgeBase) {
    sources[c.source] = (sources[c.source] ?? 0) + 1;
  }
  return { chunks: knowledgeBase.length, sources };
}

export function clearKnowledgeBase(): void {
  knowledgeBase.length = 0;
}
