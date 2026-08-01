/**
 * continueManager.ts — Manages "continue" for long-form generation.
 *
 * Stores the last generation state so "continue" / "keep going" / "more"
 * knows exactly what to continue and from where.
 */

import { continueLongForm } from "./longFormGenerator";
import { logger } from "../../lib/logger";

interface GenerationState {
  title: string;
  kind: string;
  sections: string[];
  currentSection: number;
  content: string;
  totalTokens: number;
  userId: number;
  startedAt: number;
}

// In-memory store — keyed by userId. Each user gets one active generation.
const activeGenerations = new Map<number, GenerationState>();

export function storeGeneration(
  userId: number,
  state: Omit<GenerationState, "userId" | "startedAt">,
): void {
  activeGenerations.set(userId, {
    ...state,
    userId,
    startedAt: Date.now(),
  });
  logger.info({ userId, title: state.title, section: state.currentSection }, "[continueManager] Generation stored");
}

export function hasActiveGeneration(userId: number): boolean {
  return activeGenerations.has(userId);
}

export function getGenerationState(userId: number): GenerationState | null {
  return activeGenerations.get(userId) ?? null;
}

export function clearGeneration(userId: number): void {
  activeGenerations.delete(userId);
  logger.info({ userId }, "[continueManager] Generation cleared");
}

/**
 * Continue the active generation for this user.
 * Generates the next section(s) and appends to the existing content.
 */
export async function continueGeneration(
  userId: number,
  ragSources?: { domainKnowledge?: string[]; memories?: string[]; documents?: string[] },
): Promise<{
  content: string;
  totalTokens: number;
  sectionIndex: number;
  isComplete: boolean;
  sectionsRemaining: number;
} | null> {
  const state = activeGenerations.get(userId);
  if (!state) {
    return null;
  }

  const nextIndex = state.currentSection + 1;

  if (nextIndex >= state.sections.length) {
    clearGeneration(userId);
    return {
      content: state.content,
      totalTokens: state.totalTokens,
      sectionIndex: nextIndex,
      isComplete: true,
      sectionsRemaining: 0,
    };
  }

  const result = await continueLongForm(
    state.content,
    { title: state.title, kind: state.kind, sections: state.sections },
    nextIndex,
    ragSources ? { domainKnowledge: ragSources.domainKnowledge, memories: ragSources.memories, documents: ragSources.documents } : undefined,
  );

  state.content += "\n\n" + result.newContent;
  state.totalTokens += result.tokens;
  state.currentSection = nextIndex;

  const sectionsRemaining = state.sections.length - 1 - nextIndex;
  const isComplete = nextIndex >= state.sections.length - 1;

  if (isComplete) {
    logger.info({ userId, title: state.title, sections: state.sections.length, tokens: state.totalTokens }, "[continueManager] Generation complete");
    clearGeneration(userId);
  }

  return {
    content: result.newContent,
    totalTokens: state.totalTokens,
    sectionIndex: nextIndex,
    isComplete,
    sectionsRemaining,
  };
}

/**
 * Detect if a user message is a "continue" request.
 */
export function isContinueRequest(text: string): boolean {
  const normalized = text.trim().toLowerCase();
  if (!normalized) return false;

  const exact = ["continue", "keep going", "more", "next", "next part", "next section", "keep writing", "finish it", "finish the story", "go on", "and then", "what happens next", "continue writing", "continue the story", "continue the movie", "continue the textbook", "continue the essay", "continue the paper", "continue the screenplay"];
  if (exact.includes(normalized)) return true;

  const patterns = [
    /^continue\b/i,
    /^keep (going|writing|going on)\b/i,
    /^more\b( of| of the| please)?$/i,
    /^next (part|section|chapter|page|scene|act)\b/i,
    /^finish (it|the|that|this)\b/i,
    /^go on\b/i,
    /^what('s| happens| is) next\b/i,
    /^and then\b/i,
    /^another (section|chapter|page|part|scene)\b/i,
    /^give me more\b/i,
    /^can you continue\b/i,
    /^could you continue\b/i,
    /^please continue\b/i,
  ];
  return patterns.some(p => p.test(normalized));
}

/**
 * Get a summary of the active generation for display.
 */
export function getGenerationSummary(userId: number): string | null {
  const state = activeGenerations.get(userId);
  if (!state) return null;

  const progress = Math.round((state.currentSection / (state.sections.length - 1)) * 100);
  return `*${state.title}*\nType: ${state.kind}\nProgress: Section ${state.currentSection + 1}/${state.sections.length} (${progress}%)\nTokens so far: ~${state.totalTokens.toLocaleString()}\nSections remaining: ${state.sections.length - 1 - state.currentSection}`;
}
