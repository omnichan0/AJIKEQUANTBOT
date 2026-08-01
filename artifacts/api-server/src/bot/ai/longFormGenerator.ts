/**
 * longFormGenerator.ts — AJIKE Long-Form Content Engine
 *
 * Generates full-length works (movies, screenplays, textbooks, syllabi, novels)
 * with:
 * - 32K context window per section (Dolphin Mistral) or 8K (Groq fallback)
 * - Continue-chaining up to 200K total tokens
 * - RAG grounding to prevent hallucination
 * - Section-level continuation (if output stops mid-section, auto-continues)
 *
 * Usage:
 *   const result = await generateLongForm({
 *     title: "Quantitative Finance: A Complete Course",
 *     kind: "textbook",
 *     maxTotalTokens: 200000,
 *     ragSources: { domainKnowledge: [...], documents: [...] },
 *   });
 */

import { logger } from "../../lib/logger";
import { buildKnowledgeBase, buildRagContext, clearKnowledgeBase } from "./ragEngine";
import { chatWithFallback, llamaChatVerified } from "./llamaFallback";
import { groqChat } from "./groqQueue";

// ── Types ─────────────────────────────────────────────────────────────────────

export interface LongFormRequest {
  title: string;
  kind?: string;           // "movie" | "textbook" | "syllabus" | "novel" | auto-detect
  maxTotalTokens?: number;  // default 200000 (~200K tokens ≈ ~800KB of text)
  ragSources?: {
    memories?: string[];
    documents?: string[];
    domainKnowledge?: string[];
    webSnippets?: string[];
  };
  isCreator?: boolean;
  firstName?: string;
}

export interface LongFormResult {
  title: string;
  kind: string;
  content: string;
  sectionCount: number;
  totalTokens: number;
  ragStats: { chunks: number; sources: Record<string, number> };
  sections: { heading: string; content: string; tokens: number }[];
}

// ── Token estimation ─────────────────────────────────────────────────────────

function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4); // ~4 chars per token
}

// ── Section planning ─────────────────────────────────────────────────────────

interface SectionPlan {
  title: string;
  kind: string;
  sections: string[];
}

async function planSections(req: LongFormRequest): Promise<SectionPlan> {
  const kindHint = req.kind
    ? `This is a ${req.kind}.`
    : `Figure out what category of work this is (e.g. movie screenplay, textbook, novel, syllabus, thesis, anime script, business plan, whatever fits best).`;

  const planPrompt = `The user wants you to create: "${req.title}"
${kindHint}

Respond with ONLY raw JSON, no markdown:
{"title": "polished title", "kind": "short label", "sections": ["section 1 heading", "section 2 heading", ...]}

Rules:
- For a MOVIE/SCREENPLAY: sections are scenes/acts (Cast List, Opening Scene, Act 1, Act 2, Act 3, Climax, Resolution, etc.)
- For a TEXTBOOK/SYLLABUS: sections are chapters (Introduction, Fundamentals, Advanced Topics, Case Studies, Exercises, Bibliography, etc.)
- For a NOVEL: sections are chapters with descriptive names
- Pick 12-30 sections for substantial works (we have 200K token budget)
- Each section will get ~8K tokens of content, so more sections = longer total work`;

  const raw = await chatWithFallback(
    [
      { role: "system", content: "You are AJIKE — a master writer and content architect. You plan long-form works with precision." },
      { role: "user", content: planPrompt },
    ],
    { maxTokens: 2000, temperature: 0.3 },
  );

  try {
    const cleaned = (raw ?? "").replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
    const parsed = JSON.parse(cleaned) as { title?: string; kind?: string; sections?: string[] };
    const sections = Array.isArray(parsed.sections) && parsed.sections.length > 0
      ? parsed.sections.slice(0, 30)
      : ["Full piece"];
    return {
      title: parsed.title ?? req.title,
      kind: parsed.kind ?? req.kind ?? "long-form piece",
      sections,
    };
  } catch {
    logger.warn("[longForm] Planning failed, using fallback sections");
    return { title: req.title, kind: req.kind ?? "long-form piece", sections: ["Part 1", "Part 2", "Part 3", "Part 4", "Part 5"] };
  }
}

// ── Section generation with RAG + continue-chaining ──────────────────────────

async function generateSection(
  plan: SectionPlan,
  sectionIndex: number,
  heading: string,
  priorTail: string,
  totalSoFar: number,
  maxTotal: number,
): Promise<{ content: string; tokens: number }> {
  // RAG: retrieve relevant knowledge for this section
  const ragContext = buildRagContext(heading, 5);

  // Calculate remaining token budget
  const remaining = maxTotal - totalSoFar;
  const sectionBudget = Math.min(8000, remaining); // 8K per section max (Groq limit)
  if (sectionBudget < 500) {
    return { content: `[Section skipped — token budget reached at ${totalSoFar}]`, tokens: 0 };
  }

  const outline = plan.sections.map((s, idx) => `${idx + 1}. ${s}`).join("\n");
  const isLast = sectionIndex === plan.sections.length - 1;

  const sectionPrompt = `You are writing "${plan.title}" — a ${plan.kind}, requested by the user.

FULL OUTLINE:
${outline}

${priorTail ? `PREVIOUS SECTION ENDED WITH (do NOT repeat this — continue from here):
${priorTail.slice(-800)}
` : "This is the opening section."}

${ragContext}

Now write the FULL content of Section ${sectionIndex + 1}: "${heading}"

Requirements:
- Write ${sectionBudget} tokens worth of content (substantial, detailed, complete)
- For screenplays: full scene description, dialogue, action lines, transitions
- For textbooks: full chapter with explanations, examples, formulas, exercises
- For novels: full chapter with prose, dialogue, description
- Ground every factual claim in the RAG knowledge above. If no knowledge was retrieved, use your training but mark uncertain claims as [verify].
- Do NOT summarize or truncate — write the complete section
- Do NOT add meta-commentary about what you're doing
- Start with the section heading, then the content`;

  try {
    // Use Groq for speed (8K tokens per section)
    const text = await groqChat(
      [
        { role: "system", content: "You are AJIKE — a master writer. You write long-form content with depth, precision, and zero hallucination. Every factual claim is grounded." },
        { role: "user", content: sectionPrompt },
      ],
      { maxTokens: sectionBudget, temperature: 0.3, priority: 1 },
    );

    let content = text || `[Section ${sectionIndex + 1}: ${heading} — generation failed]`;
    let tokens = estimateTokens(content);

    // Continue-chaining: if output looks truncated (hit token limit), auto-continue
    let continueCount = 0;
    const MAX_CONTINUES = 3;

    while (tokens > sectionBudget * 0.9 && !content.endsWith(".") && !content.endsWith("}") && !content.endsWith("]") && continueCount < MAX_CONTINUES) {
      // Output was likely truncated mid-sentence — continue
      continueCount++;
      logger.info({ sectionIndex, continueCount }, "[longForm] Section truncated — auto-continuing");

      const continuePrompt = `Continue writing "${plan.title}" — Section ${sectionIndex + 1}: "${heading}"
You were interrupted mid-sentence. Continue from where you left off. Do NOT repeat what was already written.

Last 200 characters of what you wrote:
${content.slice(-200)}

Continue the section now:`;

      const continuation = await groqChat(
        [
          { role: "system", content: "You are AJIKE — continuing an interrupted section. Pick up exactly where you left off." },
          { role: "user", content: continuePrompt },
        ],
        { maxTokens: 2000, temperature: 0.3, priority: 1 },
      );

      if (continuation) {
        content += "\n" + continuation;
        tokens = estimateTokens(content);
      } else {
        break;
      }
    }

    return { content, tokens };
  } catch (err) {
    logger.error({ err, heading }, "[longForm] Section generation failed");
    return { content: `## ${heading}\n[Generation failed for this section — try again]`, tokens: 0 };
  }
}

// ── Main generation function ─────────────────────────────────────────────────

export async function generateLongForm(req: LongFormRequest): Promise<LongFormResult> {
  const maxTotal = req.maxTotalTokens ?? 200000;

  logger.info({ title: req.title, maxTotal }, "[longForm] Starting generation");

  // 1. Build RAG knowledge base
  if (req.ragSources) {
    buildKnowledgeBase(req.ragSources);
  } else {
    // Build a minimal knowledge base from the title/kind
    buildKnowledgeBase({
      domainKnowledge: [`${req.title} — ${req.kind ?? "long-form work"}`],
    });
  }

  // 2. Plan sections
  const plan = await planSections(req);
  logger.info({ sections: plan.sections.length, kind: plan.kind }, "[longForm] Plan created");

  // 3. Generate each section with RAG + continue-chaining
  const sections: { heading: string; content: string; tokens: number }[] = [];
  let totalTokens = 0;
  let priorTail = "";

  for (let i = 0; i < plan.sections.length; i++) {
    const heading = plan.sections[i]!;

    logger.info({ section: i + 1, total: plan.sections.length, totalTokens }, "[longForm] Generating section");

    const result = await generateSection(
      plan,
      i,
      heading,
      priorTail,
      totalTokens,
      maxTotal,
    );

    sections.push({ heading, content: result.content, tokens: result.tokens });
    totalTokens += result.tokens;
    priorTail = result.content;

    // Check if we've hit the total budget
    if (totalTokens >= maxTotal) {
      logger.info({ totalTokens, maxTotal }, "[longForm] Total token budget reached");
      break;
    }
  }

  // 4. Assemble the full content
  const content = [
    plan.title,
    "=".repeat(Math.min(plan.title.length, 60)),
    "",
    `Type: ${plan.kind}`,
    `Sections: ${sections.length}`,
    `Total: ~${totalTokens.toLocaleString()} tokens`,
    "",
    ...sections.map(s => `\n${s.content}`),
  ].join("\n");

  // 5. Clean up RAG
  const ragStats = { chunks: 0, sources: {} as Record<string, number> };
  // Import getRagStats dynamically to avoid circular deps
  try {
    const { getRagStats } = await import("./ragEngine");
    Object.assign(ragStats, getRagStats());
  } catch { /* ignore */ }
  clearKnowledgeBase();

  logger.info({ totalTokens, sections: sections.length }, "[longForm] Generation complete");

  return {
    title: plan.title,
    kind: plan.kind,
    content,
    sectionCount: sections.length,
    totalTokens,
    ragStats,
    sections,
  };
}

/**
 * Continue an existing long-form work from where it left off.
 * Used when the user says "continue" after a generation was interrupted.
 */
export async function continueLongForm(
  existingContent: string,
  plan: { title: string; kind: string; sections: string[] },
  nextSectionIndex: number,
  ragSources?: LongFormRequest["ragSources"],
): Promise<{ newContent: string; tokens: number; sectionIndex: number }> {
  if (ragSources) {
    buildKnowledgeBase(ragSources);
  }

  const heading = plan.sections[nextSectionIndex];
  if (!heading) {
    return { newContent: "[All sections complete]", tokens: 0, sectionIndex: nextSectionIndex };
  }

  const priorTail = existingContent.slice(-800);
  const result = await generateSection(plan, nextSectionIndex, heading, priorTail, 0, 8000);

  clearKnowledgeBase();
  return {
    newContent: result.content,
    tokens: result.tokens,
    sectionIndex: nextSectionIndex,
  };
}
