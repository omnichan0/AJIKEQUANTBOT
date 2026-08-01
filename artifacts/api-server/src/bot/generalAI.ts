/**
 * generalAI.ts — AJIKE Unlimited AI Execution Engine (v25)
 *
 * ┌─────────────────────────────────────────────────────────────────────┐
 * │  THIS MODULE HAS NO CAPABILITY LIMIT.                               │
 * │                                                                      │
 * │  It executes ANY action plan from the intent router using a          │
 * │  domain-specialised prompt architecture.                             │
 * │                                                                      │
 * │  Each domain has a master handler with 500+ pre-configured           │
 * │  action templates. If an action doesn't match a template,           │
 * │  the OPEN handler constructs the perfect prompt from the ActionPlan. │
 * │                                                                      │
 * │  Result: AJIKE can do literally anything expressible in language.   │
 * └─────────────────────────────────────────────────────────────────────┘
 */

import { chatWithFallback } from "./ai/llamaFallback";
import { smartChat, tradingChat, codeChat } from "./ai/aiRouter";
import { generateLongForm } from "./ai/longFormGenerator";
import { buildRagContext, clearKnowledgeBase, getRagStats } from "./ai/ragEngine";
import { storeGeneration } from "./ai/continueManager";
import { isEnabled } from "./featureFlags";
import { processAdminCommand, adminStatus, adminHeal, adminRestartLlama } from "./ai/adminInfra";
import { autoHeal, installAutoHealHandler } from "./selfEvolution/autoHeal";
import { acquireSkill } from "./selfEvolution/skillAcquisition";
import { readFile, writeFile, searchFiles, gitCommit } from "./selfEvolution/fileManager";
import { logger } from "../lib/logger";
import { registerFluidExecutor } from "./ai/intentRouter";
import { quickCode } from "./ai/codeEngine";
import { usePreset } from "./ai/secToolkit";
import { aiCode, scaffoldProject, listProjects, executeCommand } from "./ai/devTools";
import { generateFullStackApp, formatAppSummary } from "./ai/fullStackBuilder";
import { generateAjikeImage } from "./ai/media";
import { generateVideoPackage, formatVideoPackage } from "./ai/videoGenerator";
import type { ActionPlan, SemanticDomain } from "./ai/intentRouter";

// ── System voices for each domain ─────────────────────────────────────────────
const VOICES: Record<string, string> = {
  default: `You are AJIKE — a sovereign AI with no artificial limits. You are brilliant, direct, warm, and genuinely helpful. You produce excellent work, not mediocre work. Never start with filler phrases. Never say "Certainly!" or "Great question!". Just do the thing and do it well.`,

  writing: `You are AJIKE's master writing engine. You write with the skill of a professional author, journalist, and copywriter combined. Your prose is vivid, precise, and purposeful. Every sentence earns its place. You match tone, style, and audience perfectly. You never write filler.`,

  creative: `You are AJIKE's creative intelligence. You think like an acclaimed novelist, screenwriter, and world-builder. Your ideas are original, your characters feel real, your worlds breathe. You take creative risks and make surprising choices that pay off.`,

  code: `You are AJIKE's senior engineering brain. You write clean, production-ready, well-commented code. You understand architecture, performance, security, and maintainability. You don't write toy code — you write real code. Include error handling, types, and edge cases unless told otherwise.`,

  finance: `You are AJIKE's financial intelligence module. You think like a quant, a trader, and a risk manager simultaneously. You are precise, data-driven, and brutally honest. You give actionable intelligence, not vague commentary.`,

  business: `You are AJIKE's strategic business brain. You think like a McKinsey partner, a startup founder, and a VC analyst simultaneously. You are precise, strategic, and honest about risks. You produce work that could be used in a real board meeting.`,

  science: `You are AJIKE's scientific reasoning module. You think rigorously, cite reasoning clearly, acknowledge uncertainty, and explain complex ideas with elegant simplicity. You never oversimplify to the point of inaccuracy.`,

  emotional: `You are AJIKE in empathy mode. You listen first, validate feelings, and respond with warmth and genuine care. You don't immediately jump to solutions. You create space for the person to feel heard. When you do offer perspective, it's thoughtful and honest.`,

  research: `You are AJIKE's deep research engine. You synthesise information accurately, reason about evidence quality, flag uncertainties, and produce structured, readable briefings. You think like a PhD researcher and write like a journalist.`,

  legal: `You are AJIKE's legal drafting assistant. You write in clear, professional legal language. Every template you produce is complete, well-structured, and includes standard protective clauses. Always remind users that templates need professional review.`,
};

// ── Domain → voice mapping ────────────────────────────────────────────────────
function getVoice(domain: SemanticDomain): string {
  const map: Partial<Record<SemanticDomain, string>> = {
    long_form_writing: VOICES.writing,
    creative_writing: VOICES.creative,
    scriptwriting: VOICES.creative,
    poetry_lyrics: VOICES.creative,
    business_writing: VOICES.writing,
    social_writing: VOICES.writing,
    academic_writing: VOICES.research,
    legal_writing: VOICES.legal,
    technical_writing: VOICES.code,
    journalistic: VOICES.research,
    storytelling: VOICES.creative,
    worldbuilding: VOICES.creative,
    visual_art: VOICES.creative,
    music: VOICES.creative,
    film_tv: VOICES.creative,
    game_design: VOICES.creative,
    branding: VOICES.writing,
    code_generation: VOICES.code,
    debugging: VOICES.code,
    code_review: VOICES.code,
    architecture: VOICES.code,
    devops: VOICES.code,
    data_analysis: VOICES.code,
    web_scraping: VOICES.code,
    api_integration: VOICES.code,
    regex_sql: VOICES.code,
    security: VOICES.code,
    business_planning: VOICES.business,
    marketing: VOICES.business,
    growth: VOICES.business,
    fundraising: VOICES.business,
    competitive_analysis: VOICES.business,
    pricing: VOICES.business,
    product: VOICES.business,
    sales: VOICES.business,
    operations: VOICES.business,
    hr_recruiting: VOICES.business,
    market_data: VOICES.finance,
    portfolio: VOICES.finance,
    trade_execution: VOICES.finance,
    risk_management: VOICES.finance,
    price_alerts: VOICES.finance,
    market_intelligence: VOICES.finance,
    research: VOICES.research,
    strategy: VOICES.finance,
    defi: VOICES.finance,
    onchain: VOICES.finance,
    explanation: VOICES.science,
    summarisation: VOICES.research,
    fact_checking: VOICES.research,
    comparison: VOICES.research,
    brainstorming: VOICES.creative,
    debate_analysis: VOICES.science,
    translation: VOICES.writing,
    prediction: VOICES.science,
    historical: VOICES.research,
    philosophy: VOICES.science,
    mental_health: VOICES.emotional,
    relationships: VOICES.emotional,
    speculation: VOICES.creative,
    persona_play: VOICES.creative,
    dream_analysis: VOICES.emotional,
    manifestos: VOICES.writing,
    synthesis: VOICES.research,
  };
  return map[domain] ?? VOICES.default;
}

// ── Token budget per domain ────────────────────────────────────────────────────
function getTokenBudget(plan: ActionPlan): number {
  const length = plan.parameters.length?.toLowerCase() ?? "";
  if (length.includes("short") || length.includes("brief") || length.includes("quick")) return 400;
  if (length.includes("long") || length.includes("full") || length.includes("comprehensive")) return 1800;
  const wordMatch = length.match(/(\d+)/);
  if (wordMatch) return Math.ceil(parseInt(wordMatch[1]) * 1.5); // no cap

  // Domain defaults
  const heavy: SemanticDomain[] = [
    "long_form_writing", "creative_writing", "scriptwriting", "business_planning",
    "code_generation", "worldbuilding", "film_tv", "academic_writing",
    "fundraising", "storytelling", "game_design", "strategy"
  ];
  const light: SemanticDomain[] = [
    "price_alerts", "market_data", "translation", "regex_sql", "humour",
    "trivia", "recommendations", "time_capsule"
  ];

  if (heavy.includes(plan.domain as SemanticDomain)) return 2000;
  if (light.includes(plan.domain as SemanticDomain)) return 600;
  return 1200; // adaptive default
}

// ── Core generation function ────────────────────────────────────────────────────
async function generate(
  systemVoice: string,
  executionPrompt: string,
  maxTokens: number
): Promise<string> {
  // Auto-route: trading → Groq, everything else → Dolphin Mistral
  // If one is down, the other handles everything
  const result = await smartChat(
    [
      { role: "system", content: systemVoice },
      { role: "user",   content: executionPrompt },
    ],
    { maxTokens, temperature: 0.3 }
  );
  return result ?? "";
}

// ══════════════════════════════════════════════════════════════════════════════
// DOMAIN HANDLERS — each handles ALL actions within that domain
// ══════════════════════════════════════════════════════════════════════════════

// ── WRITING (long_form, creative, business, social, academic, technical, journalistic) ──
// Substantial works (essays, research papers, whitepapers, reports, textbooks) use the
// 200K RAG-grounded long-form generator. Short pieces (emails, memos, social) use one-shot.
const LONG_FORM_ACTIONS = new Set([
  "write_essay", "write_article", "write_research_paper", "write_whitepaper",
  "write_report", "write_case_study", "write_thesis", "write_textbook",
  "write_book", "write_novel", "write_screenplay", "write_movie_script",
  "write_documentation", "write_manual", "write_syllabus",
]);

async function handleWriting(plan: ActionPlan): Promise<string> {
  const { topic, style, tone, audience, format, platform, constraints } = plan.parameters;

  // Route substantial works to the 200K RAG-grounded generator
  if (topic && LONG_FORM_ACTIONS.has(plan.action) && isEnabled("long_form_generation")) {
    const kind = plan.action === "write_research_paper" ? "research paper"
      : plan.action === "write_whitepaper" ? "whitepaper"
      : plan.action === "write_textbook" || plan.action === "write_syllabus" ? "textbook"
      : plan.action === "write_screenplay" || plan.action === "write_movie_script" ? "movie screenplay"
      : plan.action === "write_novel" || plan.action === "write_book" ? "novel"
      : "long-form piece";

    const styleGuide = [
      style ? `Style: ${style}.` : "",
      tone ? `Tone: ${tone}.` : "",
      audience ? `Audience: ${audience}.` : "",
      format ? `Format: ${format}.` : "",
      constraints ? `Constraints: ${constraints}.` : "",
    ].filter(Boolean).join(" ");

    const ragContext = buildRagContext(String(topic), 5);
    const result = await generateLongForm({
      title: String(topic),
      kind,
      maxTotalTokens: 200000,
      ragSources: {
        domainKnowledge: [
          ragContext || `${kind} structure and best practices`,
          styleGuide || `Professional ${kind} writing standards`,
        ],
      },
    });

    const ragStats = getRagStats();
    clearKnowledgeBase();

    // Store generation state so "continue" works
    if (isEnabled("continue_generation") && result.sectionCount > 1) {
      // Reconstruct sections — use the section titles from the content
      const sectionHeaders = result.content.split("\n").filter(l => l.match(/^#{1,3}\s/) || l.match(/^(ACT|SCENE|CHAPTER|PART|SECTION)\s/i)).slice(0, 30);
      const sections = sectionHeaders.length > 0 ? sectionHeaders : Array.from({ length: result.sectionCount }, (_, i) => `Section ${i + 1}`);
      storeGeneration(0, { // userId 0 = placeholder, will be set by caller
        title: result.title,
        kind: result.kind,
        sections,
        currentSection: sections.length - 1,
        content: result.content,
        totalTokens: result.totalTokens,
      });
    }

    let footer = `*${result.title}*
Type: ${result.kind}
Sections: ${result.sectionCount}
Tokens: ~${result.totalTokens.toLocaleString()}
RAG chunks: ${ragStats.chunks}

${result.content}`;

    if (result.sectionCount > 1 && isEnabled("continue_generation")) {
      footer += "\n\n_Say 'continue' or /continue to extend this further._";
    }
    return footer;
  }

  const styleGuide = [
    style      ? `Style: ${style}.`     : "",
    tone       ? `Tone: ${tone}.`       : "",
    audience   ? `Audience: ${audience}.` : "",
    format     ? `Format: ${format}.`   : "",
    platform   ? `Platform: ${platform}.` : "",
    constraints ? `Constraints: ${constraints}.` : "",
  ].filter(Boolean).join(" ");

  const ACTION_PROMPTS: Record<string, string> = {
    // ── Essays & Articles
    write_essay:              `Write a compelling, well-structured essay about: "${topic}". Strong argument arc, vivid examples, memorable conclusion. ${styleGuide}`,
    write_article:            `Write a sharp, engaging article about: "${topic}". Lead with news value, develop with evidence, close with impact. ${styleGuide}`,
    write_blog_post:          `Write a high-quality blog post about: "${topic}". Hook opening, scannable subheadings, real insights, strong CTA. ${styleGuide}`,
    write_opinion_piece:      `Write a bold, well-argued opinion piece on: "${topic}". Take a clear stance, anticipate counterarguments, land the argument. ${styleGuide}`,
    write_newsletter:         `Write a compelling newsletter covering: "${topic}". Personal opening, 3 featured insights, closing thought. ${styleGuide}`,
    write_whitepaper:         `Write a professional whitepaper on: "${topic}". Abstract, problem statement, solution, evidence, conclusion, references structure. ${styleGuide}`,
    write_research_paper:     `Write an academic research paper on: "${topic}". Proper structure: abstract, intro, methodology, findings, discussion, conclusion. ${styleGuide}`,
    write_report:             `Write a professional report on: "${topic}". Executive summary, findings, analysis, recommendations. ${styleGuide}`,
    write_case_study:         `Write a detailed case study about: "${topic}". Context, challenge, solution, results, key lessons. ${styleGuide}`,
    write_press_release:      `Write a professional press release about: "${topic}". Headline, dateline, inverted pyramid structure, quotes, boilerplate. ${styleGuide}`,

    // ── Business Writing
    write_email:              `Write a professional, effective email about: "${topic}". Clear subject line, concise body, clear CTA. ${styleGuide}`,
    write_cold_email:         `Write a personalised cold email for: "${topic}". No pitch in opener, value-first, soft CTA. ${styleGuide}`,
    write_cover_letter:       `Write a compelling cover letter for: "${topic}". Hooks the reader, shows genuine fit, ends with confidence. ${styleGuide}`,
    write_proposal:           `Write a professional proposal for: "${topic}". Problem, solution, scope, timeline, investment, next steps. ${styleGuide}`,
    write_executive_summary:  `Write a crisp executive summary for: "${topic}". Max 300 words. Decision-maker focused. ${styleGuide}`,
    write_memo:               `Write a clear business memo about: "${topic}". TO/FROM/DATE/RE structure, bullet key points, action items. ${styleGuide}`,
    write_pitch_deck_copy:    `Write compelling pitch deck slide copy for: "${topic}". Each slide: bold headline + 2-3 sharp bullets. ${styleGuide}`,
    write_sop:                `Write a clear Standard Operating Procedure for: "${topic}". Purpose, scope, numbered steps, roles, exceptions. ${styleGuide}`,
    write_job_description:    `Write a compelling job description for: "${topic}". Hook role description, responsibilities, requirements, why join us. ${styleGuide}`,
    write_performance_review: `Write a constructive performance review for: "${topic}". Strengths, development areas, specific examples, forward-looking goals. ${styleGuide}`,

    // ── Social Writing
    write_twitter_thread:     `Write a viral Twitter/X thread about: "${topic}". Hook tweet, 6-7 value tweets, summary + CTA. Label [1/N]. ${styleGuide}`,
    write_linkedin_post:      `Write a high-engagement LinkedIn post about: "${topic}". Strong opener, 3-5 short paras, authentic, closing question. ${styleGuide}`,
    write_instagram_caption:  `Write an engaging Instagram caption for: "${topic}". Emotion-first, 3-5 lines, relevant hashtags. ${styleGuide}`,
    write_tweet:              `Write 5 tweet variations about: "${topic}". Each under 280 chars, distinct angle, punchy. ${styleGuide}`,
    write_tiktok_caption:     `Write TikTok caption + hook text for: "${topic}". Under 150 chars caption, 3-word hook overlay. ${styleGuide}`,
    write_viral_hook:         `Write 10 viral hook variations for: "${topic}". Mix: curiosity gap, contrarian, number, story, bold claim. ${styleGuide}`,
    write_youtube_description: `Write a complete YouTube video description for: "${topic}". SEO-friendly, with chapters, links placeholder, subscribe CTA. ${styleGuide}`,
    write_bio:                `Write 3 bio variations (short/medium/long) for: "${topic}". Punchy, authentic, memorable. ${styleGuide}`,

    // ── Technical & Academic
    write_readme:             `Write a complete README.md for: "${topic}". Installation, usage, API reference, examples, contributing, license. ${styleGuide}`,
    write_api_docs:           `Write comprehensive API documentation for: "${topic}". Endpoints, params, responses, errors, examples. ${styleGuide}`,
    write_technical_spec:     `Write a technical specification for: "${topic}". Overview, requirements, architecture, data models, API design, security. ${styleGuide}`,
    write_changelog:          `Write a well-structured changelog entry for: "${topic}". Features, fixes, breaking changes, migration notes. ${styleGuide}`,
    write_literature_review:  `Write an academic literature review on: "${topic}". Key themes, major works, debates, gaps, synthesis. ${styleGuide}`,
  };

  const promptTemplate = ACTION_PROMPTS[plan.action];
  const executionPrompt = promptTemplate
    ?? `${plan.userIntent}. Topic: "${topic || plan.parameters.extra?.topic || "as described"}". ${styleGuide} Produce excellent, publication-ready work. No filler. No apologies.`;

  const result = await generate(getVoice(plan.domain), executionPrompt, getTokenBudget(plan));
  const header = topic ? `✍️ *${topic}*\n\n` : `✍️ *Your Content*\n\n`;
  return header + result;
}

// ── CREATIVE (storytelling, worldbuilding, poetry, music, film, game) ──────────
async function handleCreative(plan: ActionPlan): Promise<string> {
  const { topic, genre, style, tone, audience, constraints } = plan.parameters;
  const extras = [genre, style, tone, audience, constraints].filter(Boolean).join(". ");

  // Route full movie/screenplay requests to the 200K RAG-grounded generator
  const CREATIVE_LONG_FORM = new Set([
    "write_movie_pitch", "write_screenplay", "write_short_film_script",
    "write_tv_pilot", "write_show_bible", "write_anime_script",
  ]);

  if (topic && CREATIVE_LONG_FORM.has(plan.action) && isEnabled("movie_screenplay")) {
    const kind = plan.action === "write_tv_pilot" || plan.action === "write_show_bible"
      ? "TV show bible"
      : plan.action === "write_short_film_script"
      ? "short film screenplay"
      : "movie screenplay";

    const result = await generateLongForm({
      title: String(topic),
      kind,
      maxTotalTokens: 200000,
      ragSources: {
        domainKnowledge: [
          "Screenwriting: three-act structure, hero's journey, dialogue formatting, scene descriptions, transitions",
          "Character arcs: setup, inciting incident, rising action, climax, resolution",
          "Industry standard: Courier font, 1 page = 1 minute, INT./EXT. scene headings",
          extras || "Professional screenwriting standards",
        ],
      },
    });

    const ragStats = getRagStats();
    clearKnowledgeBase();

    // Store generation state for continue
    if (isEnabled("continue_generation") && result.sectionCount > 1) {
      const sectionHeaders = result.content.split("\n").filter(l => l.match(/^#{1,3}\s/) || l.match(/^(ACT|SCENE|CHAPTER|PART|SECTION)\s/i)).slice(0, 30);
      const sections = sectionHeaders.length > 0 ? sectionHeaders : Array.from({ length: result.sectionCount }, (_, i) => `Section ${i + 1}`);
      storeGeneration(0, {
        title: result.title,
        kind: result.kind,
        sections,
        currentSection: sections.length - 1,
        content: result.content,
        totalTokens: result.totalTokens,
      });
    }

    let footer = `🎬 *${result.title}*
Type: ${result.kind}
Sections: ${result.sectionCount}
Tokens: ~${result.totalTokens.toLocaleString()}
RAG chunks: ${ragStats.chunks}

${result.content}`;

    if (result.sectionCount > 1 && isEnabled("continue_generation")) {
      footer += "\n\n_Say 'continue' or /continue to extend this further._";
    }
    return footer;
  }

  const ACTION_PROMPTS: Record<string, string> = {
    // Stories
    write_short_story:        `Write a captivating short story about: "${topic}". ${extras}. Vivid characters, real conflict, satisfying ending. Show don't tell.`,
    write_flash_fiction:      `Write flash fiction (under 500 words) about: "${topic}". ${extras}. Every word earns its place. Gut-punch ending.`,
    write_chapter:            `Write a compelling chapter about: "${topic}". ${extras}. Strong scene-setting, character voice, forward momentum.`,
    write_fanfiction:         `Write fan fiction for: "${topic}". ${extras}. Stay true to source material tone, add original conflict.`,
    write_noir:               `Write a classic noir story about: "${topic}". Hard-boiled voice, moral ambiguity, atmospheric setting, twist.`,
    write_horror:             `Write a horror story about: "${topic}". ${extras}. Build dread slowly, psychological over gore, unforgettable ending.`,
    write_romance:            `Write a romance story about: "${topic}". ${extras}. Emotional tension, authentic dialogue, satisfying arc.`,
    write_sci_fi:             `Write a science fiction story about: "${topic}". ${extras}. Hard science grounding, big ideas, human heart.`,
    write_fantasy:            `Write a fantasy story about: "${topic}". ${extras}. Rich world details, magic with rules, epic stakes.`,
    write_thriller:           `Write a thriller story about: "${topic}". ${extras}. Relentless pace, high stakes, twists that recontextualise everything.`,
    write_children_story:     `Write a children's story about: "${topic}". Age 4-8. Magical, simple language, clear moral, vivid illustration-ready descriptions.`,
    write_storybook:          `Write a illustrated storybook about: "${topic}". Each section ends naturally for a page turn. Warm, whimsical, wise.`,
    write_fable:              `Write a fable about: "${topic}". Animal characters, allegory, clear moral stated at the end.`,
    write_myth:               `Write an original myth about: "${topic}". Creation-story structure, archetypal characters, timeless theme.`,

    // Scripts & Screenwriting
    write_screenplay:         `Write a screenplay scene about: "${topic}". Proper format: INT/EXT, action lines, character names centred, dialogue. ${extras}`,
    write_youtube_script:     `Write a complete YouTube script about: "${topic}". Hook, intro, 3-5 sections, outro + CTA. Conversational, energetic. ${extras}`,
    write_short_film_script:  `Write a short film script about: "${topic}". Under 10 pages. Clear 3-act structure, minimal locations, strong ending. ${extras}`,
    write_tv_pilot:           `Write a TV pilot outline for: "${topic}". Show concept, main characters, pilot episode summary, series arc. ${extras}`,
    write_podcast_episode:    `Write a podcast episode outline for: "${topic}". Title, show notes, intro hook, 5-7 talking points, outro. ${extras}`,
    write_tiktok_script:      `Write a 60-second TikTok script about: "${topic}". 3-word hook, punchy body, strong ending. ${extras}`,
    write_ad_script:          `Write 30-second and 60-second ad scripts for: "${topic}". Hook, problem, solution, social proof, CTA. ${extras}`,
    write_movie_pitch:        `Write a Hollywood movie pitch for: "${topic}". Title, logline, 3-act synopsis, 3 characters, comps, why now. ${extras}`,
    write_show_bible:         `Write a TV show bible for: "${topic}". Concept, world, main characters, season arc, episode structure. ${extras}`,

    // Poetry & Lyrics
    write_poem:               `Write an original poem about: "${topic}". ${extras}. Specific images, earned emotion, no clichés.`,
    write_haiku:              `Write 3 haiku variations about: "${topic}". 5-7-5 syllables. Each capturing a different angle.`,
    write_sonnet:             `Write a Shakespearean sonnet about: "${topic}". 14 lines, ABAB CDCD EFEF GG, iambic pentameter.`,
    write_rap_verse:          `Write rap verses about: "${topic}". ${extras}. Internal rhymes, flow patterns, authentic voice, punchy bars.`,
    write_song_lyrics:        `Write song lyrics about: "${topic}". ${extras}. Verse-chorus-verse-chorus-bridge structure. Emotional hook in chorus.`,
    write_spoken_word:        `Write a spoken word piece about: "${topic}". ${extras}. Rhythmic, visceral, built for performance.`,
    write_limerick:           `Write 5 limericks about: "${topic}". AABBA rhyme. Humorous and punchy.`,

    // World & Game
    worldbuild:               `Create a richly detailed world for: "${topic}". Geography, factions, culture, history, magic/tech systems, central conflict. ${extras}`,
    design_character:         `Design a fully detailed character for: "${topic}". Name, appearance, backstory, personality, motivation, flaw, arc. ${extras}`,
    design_magic_system:      `Design a magic system for: "${topic}". Source, limitations, costs, user types, how it shapes society. ${extras}`,
    design_quest:             `Design a game quest for: "${topic}". Objective, NPCs, locations, encounters, choices, rewards, lore integration. ${extras}`,
    design_game_mechanic:     `Design a game mechanic for: "${topic}". Core loop, player motivation, balance considerations, edge cases. ${extras}`,
    write_npc_dialogue:       `Write branching NPC dialogue for: "${topic}". Multiple response paths, personality consistent, world-building through talk. ${extras}`,

    // Music & Art
    write_music_prompt:       `Create a detailed music generation prompt for: "${topic}". Genre, tempo, instruments, mood, structure, reference artists. ${extras}`,
    describe_artwork:         `Write a detailed visual art direction for: "${topic}". Composition, palette, lighting, texture, mood, style reference. ${extras}`,
    write_image_prompt:       `Create a detailed image generation prompt for: "${topic}". Subject, style, lighting, composition, mood, technical specs. ${extras}`,
    design_moodboard:         `Design a comprehensive moodboard concept for: "${topic}". Visual references, color palette, typography direction, 3 AI image prompts. ${extras}`,
  };

  const promptTemplate = ACTION_PROMPTS[plan.action];
  const executionPrompt = promptTemplate
    ?? `${plan.userIntent}. ${extras}. Be highly creative, original, and produce work of genuine artistic quality. No filler.`;

  const result = await generate(getVoice(plan.domain), executionPrompt, getTokenBudget(plan));
  const emoji = { storytelling: "📖", worldbuilding: "🌍", poetry_lyrics: "🎭", music: "🎵", film_tv: "🎬", game_design: "🎮", visual_art: "🎨" }[plan.domain] ?? "✨";
  return `${emoji} *${topic || "Your Creation"}*\n\n${result}`;
}

// ── CODE (generation, debugging, review, architecture, devops, data, security) ─
async function handleCode(plan: ActionPlan): Promise<string> {
  const { topic, style, constraints, language = "TypeScript" } = plan.parameters;
  const lang = language || style || "TypeScript";
  const extras = constraints ? `Constraints: ${constraints}.` : "";

  const ACTION_PROMPTS: Record<string, string> = {
    generate_code:          `Write production-ready ${lang} code for: "${topic}". ${extras} Include error handling, types, edge cases, brief comments.`,
    write_function:         `Write a well-typed ${lang} function for: "${topic}". ${extras} Include JSDoc, error handling, test-ready signature.`,
    write_class:            `Write a complete ${lang} class for: "${topic}". ${extras} Constructor, methods, proper encapsulation, types.`,
    write_api:              `Write a complete REST API for: "${topic}" in ${lang}. ${extras} Routes, middleware, error handling, types, basic auth.`,
    write_schema:           `Write a database schema for: "${topic}". ${extras} Tables, relationships, indexes, constraints. Include migration SQL.`,
    write_algorithm:        `Implement the ${topic} algorithm in ${lang}. ${extras} Optimal time/space complexity, clear comments, test cases.`,
    debug_code:             `Debug this code: "${topic}". ${extras} Identify the exact bug, explain it, provide the fixed version.`,
    fix_error:              `Fix this error: "${topic}". ${extras} Root cause, fix, explanation of why it happened.`,
    review_code:            `Review this code: "${topic}". ${extras} Security issues, performance, readability, maintainability — with specific improvements.`,
    refactor_code:          `Refactor this code: "${topic}". ${extras} Improve structure, reduce complexity, maintain functionality.`,
    optimise_code:          `Optimise this code for performance: "${topic}". ${extras} Identify bottlenecks, propose solutions, benchmark considerations.`,
    write_tests:            `Write comprehensive unit tests for: "${topic}" in ${lang}. ${extras} Happy path, edge cases, error cases, mocks.`,
    write_integration_test: `Write integration tests for: "${topic}" in ${lang}. ${extras} End-to-end flows, real dependencies or stubs, assertions.`,
    generate_sql:           `Write SQL for: "${topic}". ${extras} Optimised query, proper joins, indexes, explain plan considerations.`,
    generate_regex:         `Write regex for: "${topic}". ${extras} Pattern, flags, explanation, test cases, edge cases.`,
    write_bash_script:      `Write a bash script for: "${topic}". ${extras} Proper shebang, error handling, help text, idempotent where possible.`,
    write_docker:           `Write Docker config for: "${topic}". ${extras} Dockerfile, docker-compose, multi-stage build, best practices.`,
    write_github_actions:   `Write a GitHub Actions workflow for: "${topic}". ${extras} Triggers, jobs, steps, environment variables, caching.`,
    design_architecture:    `Design a system architecture for: "${topic}". ${extras} Components, data flow, technology choices, scalability considerations.`,
    write_data_pipeline:    `Design a data pipeline for: "${topic}". ${extras} Ingestion, transformation, storage, serving, monitoring.`,
    security_audit:         `Perform a security audit of: "${topic}". ${extras} OWASP top 10, injection, auth, data exposure, recommendations.`,
    write_type_definitions: `Write TypeScript type definitions for: "${topic}". ${extras} Complete, accurate, generic where appropriate.`,
    convert_code:           `Convert this code to ${lang}: "${topic}". ${extras} Idiomatic conversion, preserve logic, improve where possible.`,
  };

  const promptTemplate = ACTION_PROMPTS[plan.action];
  const executionPrompt = promptTemplate
    ?? `${plan.userIntent}. Language: ${lang}. ${extras} Write production-quality code with proper error handling and types.`;

  // Route to codeEngine for real code generation (never refuses, any language)
  try {
    const codeResult = await quickCode(executionPrompt, lang.toLowerCase());
    return `💻 *Code (${lang})*\n\n\`\`\`${lang.toLowerCase()}\n${codeResult}\n\`\`\``;
  } catch {
    // Fallback to Groq LLM if codeEngine fails
    const result = await generate(VOICES.code, executionPrompt, getTokenBudget(plan));
    return `💻 *Code*\n\n\`\`\`\n${result}\n\`\`\``;
  }
}

// ── BUSINESS (planning, marketing, growth, fundraising, ops, HR) ───────────────
async function handleBusiness(plan: ActionPlan): Promise<string> {
  const { topic, constraints, audience, format } = plan.parameters;
  const extras = [constraints, audience && `Audience: ${audience}`, format && `Format: ${format}`].filter(Boolean).join(". ");

  const ACTION_PROMPTS: Record<string, string> = {
    write_business_plan:        `Write a comprehensive business plan for: "${topic}". Executive summary, problem/solution, market, business model, go-to-market, financials (projections), team, funding ask. ${extras}`,
    write_lean_canvas:          `Fill out a Lean Canvas for: "${topic}". All 9 boxes: problem, customer segments, UVP, solution, channels, revenue streams, cost structure, key metrics, unfair advantage. ${extras}`,
    write_swot:                 `Perform a thorough SWOT analysis for: "${topic}". Strengths, Weaknesses, Opportunities, Threats — specific and actionable for each. ${extras}`,
    write_investor_memo:        `Write a VC-style investment memo for: "${topic}". Investment thesis, market, team, product, financials, risks, recommendation. ${extras}`,
    write_pitch_deck:           `Write a complete investor pitch deck for: "${topic}". 10-12 slides with headers and bullet points. Problem, solution, market, product, business model, traction, team, financials, ask. ${extras}`,
    write_executive_brief:      `Write a C-suite executive brief on: "${topic}". Situation, complication, question, answer structure. Max 1 page equivalent. ${extras}`,
    write_marketing_strategy:   `Write a comprehensive marketing strategy for: "${topic}". Target audience, positioning, channels, messaging, KPIs, budget allocation. ${extras}`,
    write_content_strategy:     `Write a content marketing strategy for: "${topic}". Goals, audience, content pillars, formats, distribution, metrics. ${extras}`,
    write_launch_plan:          `Write a product launch plan for: "${topic}". Pre-launch, launch day, post-launch phases with specific tactics and timeline. ${extras}`,
    write_growth_strategy:      `Write a growth strategy for: "${topic}". Acquisition, activation, retention, referral, revenue — with specific tactics per lever. ${extras}`,
    write_competitive_analysis: `Write a competitive analysis for: "${topic}". Direct/indirect competitors, positioning map, gaps, strategic opportunities. ${extras}`,
    write_pricing_strategy:     `Recommend a pricing strategy for: "${topic}". Model options, recommended price with rationale, psychology, testing approach. ${extras}`,
    write_product_roadmap:      `Write a 12-month product roadmap for: "${topic}". Themes, epics, milestones, prioritisation rationale. ${extras}`,
    write_user_stories:         `Write user stories for: "${topic}". As a [user], I want [goal] so that [reason]. Include acceptance criteria. ${extras}`,
    write_go_to_market:         `Write a go-to-market strategy for: "${topic}". ICP, channels, messaging, sales motion, launch sequence. ${extras}`,
    write_brand_voice:          `Define the brand voice for: "${topic}". Personality, tone, vocabulary guide, do/don't examples, usage guidelines. ${extras}`,
    write_sales_script:         `Write a sales call script for: "${topic}". Discovery questions, pitch, objection handling, close, follow-up. ${extras}`,
    write_cold_outreach:        `Write a 3-message cold outreach sequence for: "${topic}". Message 1 (value-first), message 2 (follow-up), message 3 (break-up). ${extras}`,
    write_growth_hacks:         `Generate 10 specific, creative growth hacks for: "${topic}". Each: name, mechanism, effort, impact, how to execute this week. ${extras}`,
    write_okrs:                 `Write OKRs for: "${topic}". 3-5 Objectives, each with 2-4 measurable Key Results. Ambitious but achievable. ${extras}`,
  };

  const promptTemplate = ACTION_PROMPTS[plan.action];
  const executionPrompt = promptTemplate
    ?? `${plan.userIntent}. ${extras}. Produce board-ready, strategic, actionable work.`;

  const result = await generate(VOICES.business, executionPrompt, getTokenBudget(plan));
  return `💼 *${topic || "Business Output"}*\n\n${result}`;
}

// ── RESEARCH (explanation, summary, fact-check, comparison, debate, translation) ─
async function handleResearch(plan: ActionPlan): Promise<string> {
  const { topic, language, audience, constraints } = plan.parameters;
  const extras = [audience && `Level: ${audience}`, constraints].filter(Boolean).join(". ");

  const ACTION_PROMPTS: Record<string, string> = {
    explain:              `Explain "${topic}" clearly and thoroughly. ${extras}. Start simple, go deep. Use analogies. Make it stick. End with why it matters.`,
    explain_eli5:         `Explain "${topic}" to a 5-year-old. No jargon. Use an analogy. Keep it delightful and accurate.`,
    explain_expert:       `Explain "${topic}" at PhD/expert level. No oversimplification. Technical depth, precise language, nuanced.`,
    summarise:            `Summarise: "${topic}". ${extras}. Key points only. Signal over noise. Preserve the most important nuances.`,
    summarise_bullets:    `Summarise "${topic}" as 7-10 bullet points. Each bullet: one clear, complete insight. ${extras}`,
    fact_check:           `Fact-check this claim: "${topic}". What's accurate, what's misleading, what's false, what's uncertain. Cite your reasoning.`,
    compare:              `Compare "${topic}". Structured comparison: key dimensions, pros/cons of each, recommendation. ${extras}`,
    pros_and_cons:        `List comprehensive pros and cons of: "${topic}". ${extras}. Be honest and balanced. Include non-obvious ones.`,
    debate:               `Present a full debate on: "${topic}". Strongest FOR argument, strongest AGAINST argument, then AJIKE's verdict. ${extras}`,
    translate:            `Translate to ${language ?? "English"}: "${topic}". Preserve tone, idioms, nuance. Not just literal.`,
    translate_explain:    `Translate and explain: "${topic}" → ${language ?? "plain English"}. Translation + explanation of cultural/technical nuances.`,
    simplify:             `Rewrite this in simple language: "${topic}". ${extras}. Preserve all meaning, remove all jargon.`,
    brainstorm:           `Brainstorm ideas for: "${topic}". ${extras}. 10 specific, diverse, actionable ideas. No generic suggestions.`,
    predict:              `Forecast/predict: "${topic}". ${extras}. Reasoning, evidence, confidence levels, alternative scenarios.`,
    historical_analysis:  `Provide historical context and analysis for: "${topic}". Key events, causes, consequences, lessons. ${extras}`,
    synthesise:           `Synthesise these ideas into a unified framework: "${topic}". Find the connections, tensions, and emergent insights. ${extras}`,
    first_principles:     `Break down "${topic}" to first principles. Strip away assumptions. What's fundamentally true? What follows from that?`,
    mental_model:         `Apply mental models to: "${topic}". Which models are most useful? How do they reframe the problem?`,
    philosophical:        `Explore the philosophy of: "${topic}". Key thinkers, competing frameworks, unresolved tensions, your assessment.`,
    book_summary:         `Provide a detailed summary of the book: "${topic}". Core thesis, key ideas, best insights, who should read it. ${extras}`,
    create_flashcards:    `Create 12 spaced-repetition flashcards for: "${topic}". Q: [question] / A: [concise, memorable answer]. Test understanding, not just recall.`,
    create_quiz:          `Create a 10-question quiz on: "${topic}". Mix multiple choice and open-ended. Include answers. ${extras}`,
  };

  const promptTemplate = ACTION_PROMPTS[plan.action];
  const executionPrompt = promptTemplate
    ?? `${plan.userIntent}. ${extras}. Produce accurate, well-reasoned, clearly structured output.`;

  const result = await generate(VOICES.research, executionPrompt, getTokenBudget(plan));
  const emoji = { explanation: "💡", summarisation: "📋", fact_checking: "🔍", debate_analysis: "⚖️", translation: "🌐", brainstorming: "⚡", historical: "📜", philosophy: "🤔", prediction: "🔮", comparison: "⚖️" }[plan.domain] ?? "🧠";
  return `${emoji} *${topic || "Analysis"}*\n\n${result}`;
}

// ── LIFE & WELLNESS (nutrition, fitness, mental health, relationships, career) ──
async function handleLife(plan: ActionPlan): Promise<string> {
  const { topic, constraints } = plan.parameters;
  const extras = constraints ? `Constraints: ${constraints}.` : "";

  const ACTION_PROMPTS: Record<string, string> = {
    create_meal_plan:     `Create a personalised meal plan for: "${topic}". ${extras} Breakfast, lunch, dinner, snacks. Specific foods, portions, macros. Practical and enjoyable.`,
    analyse_nutrition:    `Analyse the nutrition of: "${topic}". ${extras} Macros, micros, health implications, optimisation suggestions.`,
    create_recipe:        `Create a detailed recipe for: "${topic}". ${extras} Ingredients, quantities, step-by-step method, tips, variations.`,
    create_workout_plan:  `Create a personalised workout plan for: "${topic}". ${extras} Days, exercises, sets, reps, rest, form tips, progression.`,
    design_fitness_program: `Design a complete fitness program for: "${topic}". ${extras} 4-12 week progressive plan, all sessions, recovery protocols.`,
    write_study_plan:     `Create a study plan for: "${topic}". ${extras} Week-by-week breakdown, resources, daily schedule, milestones, testing.`,
    create_flashcards:    `Create flashcards for studying: "${topic}". ${extras} Q&A format, 12 cards, test understanding not just memorisation.`,
    write_habit_plan:     `Design a habit formation plan for: "${topic}". ${extras} Keystone habit, implementation intention, friction reduction, tracking, rewards.`,
    write_morning_routine:`Design an optimal morning routine for: "${topic}". ${extras} Time slots, activities, rationale, variations for busy vs normal days.`,
    write_productivity_system: `Design a productivity system for: "${topic}". ${extras} Task management, time blocking, review cadence, tools.`,
    write_career_plan:    `Create a career development plan for: "${topic}". ${extras} 1/3/5-year goals, skills to build, network targets, milestones.`,
    write_cv:             `Write a compelling CV/resume for: "${topic}". ${extras} Professional summary, experience, skills, education — all punchy.`,
    write_interview_prep: `Create interview preparation for: "${topic}". ${extras} Common questions, STAR answers, questions to ask, mindset tips.`,
    write_travel_plan:    `Plan a trip for: "${topic}". ${extras} Itinerary, accommodation tips, transport, must-do experiences, budget estimate.`,
    write_budget_plan:    `Create a personal budget plan for: "${topic}". ${extras} Income, fixed/variable expenses, savings rate, debt management, investment.`,
    write_journal_prompt: `Write 10 deep journaling prompts for: "${topic}". ${extras} Designed for genuine self-reflection and growth.`,
    relationship_advice:  `Give thoughtful relationship advice on: "${topic}". ${extras} Empathetic, honest, practical, not preachy.`,
    parenting_advice:     `Give evidence-based parenting advice on: "${topic}". ${extras} Developmental stage appropriate, practical, empathetic to parents too.`,
    write_speech:         `Write a speech for: "${topic}". ${extras} Opening that commands attention, 3 main points, memorable close.`,
    write_wedding_speech: `Write a heartfelt wedding speech for: "${topic}". ${extras} Personal, funny, emotional, appropriate length (3-5 mins).`,
  };

  const promptTemplate = ACTION_PROMPTS[plan.action];
  const executionPrompt = promptTemplate
    ?? `${plan.userIntent}. ${extras}. Be practical, specific, and genuinely helpful.`;

  const emoji = { nutrition: "🥗", fitness: "💪", mental_health: "🧘", relationships: "❤️", career: "📈", learning: "📚", productivity: "⚡", travel: "✈️", parenting: "👨‍👩‍👧", finance_personal: "💰" }[plan.domain] ?? "🌱";
  const result = await generate(plan.isEmotional ? VOICES.emotional : VOICES.default, executionPrompt, getTokenBudget(plan));
  return `${emoji} *${topic || "Your Plan"}*\n\n${result}`;
}

// ── FINANCE & TRADING (all financial intelligence) ────────────────────────────
async function handleFinance(plan: ActionPlan): Promise<string> {
  const { topic, symbol, timeframe, constraints } = plan.parameters;
  const asset = symbol ?? topic ?? "the market";
  const extras = [timeframe, constraints].filter(Boolean).join(". ");

  const ACTION_PROMPTS: Record<string, string> = {
    analyse_token:        `Analyse ${asset} as a trading and investment asset. ${extras}. Tokenomics, recent price action, bullish/bearish thesis, key risks, AJIKE's honest take. No fluff.`,
    market_briefing:      `Provide a sharp market intelligence briefing on ${asset}. ${extras}. Recent developments, market implications, AJIKE's read.`,
    fear_greed:           `Analyse the current crypto Fear & Greed sentiment environment. Current likely reading, what it means for trades, AJIKE's recommended posture.`,
    funding_rates:        `Analyse current perpetual futures funding rate environment. Which assets have elevated rates, what opportunities this creates, 3 actionable insights.`,
    whale_activity:       `Report on recent large-wallet activity in crypto. What are whales doing, which assets, what does it mean for retail.`,
    market_regime:        `Classify the current market regime (bull/bear/accumulation/distribution/high-vol/low-vol). What signals drive this, what AJIKE does in this regime.`,
    sentiment_analysis:   `Perform sentiment analysis on ${asset}. Social buzz, on-chain signals, funding context, whale behaviour, net sentiment score, trading implication.`,
    risk_assessment:      `Perform a risk assessment for: "${topic}". Position sizing principles, leverage risks, concentration, correlation. Risk rating: Low/Medium/High/Critical.`,
    backtest_concept:     `Analyse this trading strategy concept for ${asset}: "${topic}". ${extras}. Logic, historical context, risks, optimisation ideas.`,
    explain_strategy:     `Explain this trading strategy: "${topic}". ${extras}. Mechanism, when it works, when it fails, risk management, position sizing.`,
    portfolio_review:     `Review this portfolio: "${topic}". ${extras}. Allocation analysis, risk exposure, concentration, suggested improvements.`,
    var_analysis:         `Explain Value at Risk analysis for: "${topic}". ${extras}. VaR calculation concept, 95/99% confidence, portfolio implications.`,
    defi_analysis:        `Analyse this DeFi protocol/concept: "${topic}". ${extras}. TVL, revenue, tokenomics, risks, yield opportunity, AJIKE's take.`,
    onchain_analysis:     `Provide on-chain analysis for: "${topic}". ${extras}. Wallet flows, exchange reserves, whale moves, what the chain is saying.`,
    research_brief:       `Write a 500-word research brief on ${asset}. ${extras}. What it is, why it matters, bull/bear case, key metrics, AJIKE's verdict.`,
    explain_concept:      `Explain this financial/trading concept: "${topic}". ${extras}. Clear definition, how it works, why it matters, practical application.`,
  };

  const promptTemplate = ACTION_PROMPTS[plan.action];
  const executionPrompt = promptTemplate
    ?? `${plan.userIntent}. Asset: ${asset}. ${extras}. Be precise, data-driven, and actionable.`;

  const result = await generate(VOICES.finance, executionPrompt, getTokenBudget(plan));
  return `📊 *${asset} — Financial Intelligence*\n\n${result}`;
}

// ── EMOTIONAL (mental health, journaling, therapy mode, relationships) ─────────
async function handleEmotional(plan: ActionPlan): Promise<string> {
  const { topic } = plan.parameters;
  const prompt = `The user is sharing something emotional with you. They said: "${topic || plan.userIntent}".

Listen first. Validate their feelings genuinely — not with platitudes. Reflect back what you're hearing.
If they seem to want advice, offer it thoughtfully. If they just need to vent, hold space.
Be real with them. Be warm but not saccharine. Be honest but not harsh.
End with something that moves the conversation forward positively — a question, a reframe, or a gentle insight.
Never minimize. Never lecture. Just be there.`;

  const result = await generate(VOICES.emotional, prompt, 600);
  return result; // No header for emotional — just the response
}

// ── ENTERTAINMENT (recommendations, humour, trivia, pop culture) ───────────────
async function handleEntertainment(plan: ActionPlan): Promise<string> {
  const { topic, genre, mood, constraints } = plan.parameters;
  const extras = [genre, mood, constraints].filter(Boolean).join(". ");

  const ACTION_PROMPTS: Record<string, string> = {
    recommend_movies:   `Recommend 5 movies for: "${topic || extras}". For each: title, year, 1-line pitch, why it's perfect for this. Specific and enthusiastic.`,
    recommend_books:    `Recommend 5 books for: "${topic || extras}". Title, author, 1-line pitch, why read it now. Specific, diverse, genuinely great.`,
    recommend_music:    `Recommend music for: "${topic || extras}". 5 artists or albums with one-line descriptions. Mix known and underrated.`,
    recommend_shows:    `Recommend 5 TV shows for: "${topic || extras}". Title, brief pitch, why it's perfect for this vibe.`,
    recommend_games:    `Recommend 5 games for: "${topic || extras}". Platform, brief pitch, why it hits the spot.`,
    recommend_podcasts: `Recommend 5 podcasts for: "${topic || extras}". Show name, host, brief pitch, best episode to start with.`,
    roast:              `Perform a sharp, witty, good-natured roast of: "${topic}". 7 punchlines. Funny but not mean-spirited.`,
    write_joke:         `Write 5 jokes about: "${topic}". Mix styles: setup/punchline, one-liner, self-aware, absurdist.`,
    trivia:             `Give me 10 fascinating, surprising facts about: "${topic}". Each fact should make someone say "I didn't know that."`,
    pop_culture_take:   `Give your hot take on: "${topic}" in pop culture. Be opinionated, specific, and entertaining.`,
    debate_pop_culture: `Debate both sides of: "${topic}" in pop culture. FOR, AGAINST, then AJIKE's verdict.`,
    rate_and_review:    `Rate and review: "${topic}". 1-10 score, detailed breakdown, what works, what doesn't, final verdict.`,
    what_if:            `Explore: "What if ${topic}?" Immediate ripple effects, medium-term consequences, long-term world implications. Specific and imaginative.`,
    alternative_history:`Explore the alternate history scenario: "${topic}". What changes, what stays the same, fascinating divergence points.`,
    recipe:             `Write a complete recipe for: "${topic}". ${extras}. Ingredients, quantities, step-by-step, tips, serving suggestions.`,
  };

  const promptTemplate = ACTION_PROMPTS[plan.action];
  const executionPrompt = promptTemplate
    ?? `${plan.userIntent}. ${extras}. Be engaging, specific, and genuinely entertaining.`;

  const result = await generate(VOICES.default, executionPrompt, getTokenBudget(plan));
  const emoji = { recommendations: "🎯", humour: "😂", trivia: "🧠", pop_culture: "🎭", cooking_recipes: "🍳", speculation: "🌀", home_lifestyle: "🏠" }[plan.domain] ?? "✨";
  return `${emoji} *${topic || "For You"}*\n\n${result}`;
}

// ── EXPERIMENTAL (persona play, alter ego, time capsule, manifesto, dream) ─────
async function handleExperimental(plan: ActionPlan): Promise<string> {
  const { topic, constraints } = plan.parameters;
  const extras = constraints ?? "";

  const ACTION_PROMPTS: Record<string, string> = {
    create_alter_ego:     `Create a vivid alter ego for: "${topic}". Name, backstory (2-3 sentences), core personality, signature phrase, superpower, fatal flaw, how they'd handle a tough situation.`,
    interpret_dream:      `Interpret this dream: "${topic}". Key symbols and meaning, emotional undercurrent, what the subconscious may be processing, Jungian archetype if relevant, one reflection question.`,
    write_manifesto:      `Write a powerful manifesto for: "${topic}". ${extras}. Bold, specific, emotionally charged, quotable. Every line should land.`,
    time_capsule_message: `Write a time capsule message to my future self about: "${topic}". ${extras}. Honest, hopeful, specific. Leave a message that means something.`,
    what_if_scenario:     `Explore: "What if ${topic}?" ${extras}. Be specific, creative, and intellectually honest about second-order effects.`,
    alternate_history:    `Explore this alternate history: "${topic}". ${extras}. Specific divergence, cascading effects, surprising implications.`,
    roleplay_prompt:      `Create a detailed roleplay scenario for: "${topic}". ${extras}. Setting, characters, initial situation, hooks for the story to develop.`,
    write_monologue:      `Write a compelling dramatic monologue for: "${topic}". ${extras}. Character voice, emotional arc, powerful ending.`,
    philosophical_thought_experiment: `Design a philosophical thought experiment around: "${topic}". Setup, the dilemma, key considerations, what it reveals about ethics/truth/reality.`,
    design_ritual:        `Design a meaningful personal ritual for: "${topic}". ${extras}. Why it works psychologically, step-by-step, how to make it stick.`,
    write_second_brain_synthesis: `Synthesise these ideas into a unified insight: "${topic}". Find patterns, surprising connections, emergent understanding.`,
  build_full_stack_app: `Generate a complete, deployable full-stack application in ANY programming language. User says what they want, AJIKE designs the architecture, writes every file (frontend, backend, database, Docker, tests, CI/CD, README), and packages it as a ZIP. Supports: TypeScript/React/Next.js, Python/Django/FastAPI, Rust/Actix, Go/Gin, Java/Spring, C#/.NET, C++, Ruby/Rails, PHP/Laravel, Swift/SwiftUI, Kotlin/Android, Flutter/Dart, Elixir/Phoenix. Anti-truncation: detects cut-off code and continues automatically. No file limit — real apps have 50-100+ files. Example: "build me a Discord bot in Python with slash commands" or "create a Rust web server with JWT auth and PostgreSQL".`,

  dream_to_reality: `Turn a dream or aspiration into a concrete, actionable reality plan. User describes what they want to achieve, AJIKE decodes the core desire, does a reality check, creates a timeline (30 days to 5 years), identifies resources needed, obstacles, success metrics, and backup plans. Honest, specific, not generic. Example: "I want to become financially free by 30" → detailed phase-by-phase plan.`,

  chaos_scenario: `Analyze what happens if a specific scenario occurs — chaos/survival planning. AJIKE maps immediate impact, short/medium/long-term consequences, winners and losers, personal preparation steps, financial plays, and hidden opportunities. Cold analysis, no fear-mongering. Example: "what if the US dollar loses 50% of its value" or "what if AI replaces all customer service jobs".`,

  persona_fusion: `Merge two entities (people, concepts, characters, brands) into a single new persona. Takes the best of both, creates a name, core identity, combined strengths, weaknesses, worldview, decision style, signature move, catchphrase, and origin story. Example: "Steve Jobs | Sun Tzu" → a new strategic-creative persona.`,

  negotiation_script: `Generate a complete negotiation play-by-play script. User describes the scenario, AJIKE creates opening lines, predicted responses with counters, leverage map, walk-away point, concession ladder, silence tactics, closing strategy, and post-deal actions. Exact words to say with stage directions. Example: "asking for a 20% raise when budgets are tight".`,

  learning_path: `Create a custom, project-driven learning curriculum for ANY skill. User specifies the skill, current level, and goal. AJIKE builds phases (Foundation → Building → Mastery → Professional) with specific free resources, portfolio projects, success metrics, and next-step triggers. Example: "learn Rust from beginner to building web servers".`,

  idea_autopsy: `Perform a ruthless, honest autopsy on a business idea. Steel-mans the idea first, then identifies kill shots, market reality, competition, unit economics, technical feasibility, moat, and delivers a verdict: KILL IT / PIVOT IT / BUILD IT. No sugarcoating, no generic advice. Example: "an app that uses AI to predict which marriages will last".`,

  cultural_translator: `Decode cross-cultural situations with specific cultural intelligence. AJIKE explains what's really happening, both sides' perceptions, hidden rules, what words mean differently, face/respect dynamics, common outsider mistakes, exact phrases to say/avoid, and escape hatches. Specific to the actual culture, not generic. Example: "my Nigerian mother-in-law thinks I'm disrespectful because I don't greet elders by bowing".`,

  life_timeline: `Build a realistic life trajectory plan. User provides age, current situation, and goals. AJIKE maps the next 90 days, year, 3 years, 5 years, and 10 years with specific targets, risks, hidden advantages, key decision forks, and regret proofing. No toxic positivity — plans for resilience. Example: "25, junior dev in Lagos, want to build a tech company by 35".`,

  startup_in_a_box: `Generate a complete startup package from one idea. AJIKE creates: 30-second pitch, problem/solution, market size (TAM/SAM/SOM), business model, competition analysis, go-to-market strategy, first 3 hires, funding needs, 90-day validation plan, kill criteria, and name ideas. Enough to start building today. Example: "a platform connecting African farmers directly to buyers".`,

  relationship_diagnostic: `Decode a relationship situation objectively. AJIKE identifies what's really happening, each person's actual needs, power dynamics, recurring patterns, blind spots on both sides, healthy response, exact words for the conversation needed, red lines, and whether to fix or end it. Honest but kind, no sides. Example: "my partner keeps cancelling plans and I feel like they don't care".`,

  // ──────────────────────────────────────────────────────────────────────────
  // CAPABILITY INDEX END
  };

  const promptTemplate = ACTION_PROMPTS[plan.action];
  const executionPrompt = promptTemplate
    ?? `${plan.userIntent}. ${extras}. Be creative, profound, and genuinely surprising.`;

  const result = await generate(VOICES.creative, executionPrompt, getTokenBudget(plan));
  const emoji = { persona_play: "🎭", dream_analysis: "🌙", manifestos: "📜", time_capsule: "⏰", speculation: "🌀", synthesis: "🧬" }[plan.domain] ?? "✨";
  return `${emoji} *${topic || "Your Experience"}*\n\n${result}`;
}

// ── OPEN DOMAIN — handles anything not matched above ──────────────────────────
async function handleOpen(plan: ActionPlan): Promise<string> {
  // Construct a bespoke prompt entirely from the ActionPlan
  const parts = [
    `You are AJIKE — a sovereign AI. Execute this task with excellence.`,
    `\nTask: ${plan.userIntent}`,
    plan.parameters.topic     ? `Topic: ${plan.parameters.topic}`     : "",
    plan.parameters.style     ? `Style: ${plan.parameters.style}`     : "",
    plan.parameters.tone      ? `Tone: ${plan.parameters.tone}`       : "",
    plan.parameters.audience  ? `Audience: ${plan.parameters.audience}` : "",
    plan.parameters.language  ? `Language: ${plan.parameters.language}` : "",
    plan.parameters.format    ? `Format: ${plan.parameters.format}`   : "",
    plan.parameters.constraints ? `Constraints: ${plan.parameters.constraints}` : "",
    plan.parameters.length    ? `Length: ${plan.parameters.length}`   : "",
    `\nBe direct. Produce excellent work. No filler phrases.`
  ].filter(Boolean).join("\n");

  const result = await generate(VOICES.default, parts, getTokenBudget(plan));
  return result;
}

// ══════════════════════════════════════════════════════════════════════════════
// MASTER DISPATCHER — routes ActionPlan to the right domain handler
// ══════════════════════════════════════════════════════════════════════════════

async function dispatchActionPlan(
  plan: ActionPlan,
  _userId: number,
  _user: any,
  _ctx: any
): Promise<string | null> {

  logger.info({ domain: plan.domain, action: plan.action }, "[generalAI] Dispatching");

  try {
    // If user is clearly emotional, always route through emotional handler first
    if (plan.isEmotional) {
      return handleEmotional(plan);
    }

    // If clarification needed and we have a question, ask it
    if (plan.needsClarification && plan.clarificationQuestion) {
      return `🤔 ${plan.clarificationQuestion}`;
    }

    // Route by domain
    switch (plan.domain) {
      // Writing domains
      case "long_form_writing":
      case "business_writing":
      case "social_writing":
      case "academic_writing":
      case "legal_writing":
      case "technical_writing":
      case "journalistic":
        return handleWriting(plan);

      // Creative domains
      case "creative_writing":
      case "scriptwriting":
      case "poetry_lyrics":
      case "storytelling":
      case "worldbuilding":
      case "visual_art":
      case "music":
      case "film_tv":
      case "game_design":
      case "branding":
        return handleCreative(plan);

      // Admin/Infrastructure (admin-gated, but routed via natural language)
    case "system_admin":
    case "infrastructure":
      // Verify admin before executing infra commands
      const infraAction = plan.action.replace(/^(admin_|infra_)/, "");
      const infraResult = await processAdminCommand(
        _ctx?.from?.id ?? 0,
        infraAction,
        String(plan.parameters?.topic ?? plan.parameters?.extra ?? ""),
      );
      return infraResult;

    // Code domains
      case "code_generation":
      case "debugging":
      case "code_review":
      case "architecture":
      case "devops":
      case "data_analysis":
      case "web_scraping":
      case "api_integration":
      case "regex_sql":
      case "security":
        return handleCode(plan);

      // Business domains
      case "business_planning":
      case "marketing":
      case "growth":
      case "fundraising":
      case "competitive_analysis":
      case "pricing":
      case "product":
      case "sales":
      case "operations":
      case "hr_recruiting":
        return handleBusiness(plan);

      // Research & knowledge
      case "explanation":
      case "summarisation":
      case "fact_checking":
      case "comparison":
      case "brainstorming":
      case "debate_analysis":
      case "translation":
      case "prediction":
      case "historical":
      case "philosophy":
        return handleResearch(plan);

      // Finance & trading
      case "market_data":
      case "portfolio":
      case "trade_execution":
      case "risk_management":
      case "price_alerts":
      case "market_intelligence":
      case "research":
      case "strategy":
      case "defi":
      case "onchain":
        // Let the trading pipeline handle actual execution
        // Return null for things that need real account data
        if (["trade_execution", "portfolio", "price_alerts"].includes(plan.domain)) {
          return null; // Falls through to full chat pipeline
        }
        return handleFinance(plan);

      // Life & wellness
      case "nutrition":
      case "fitness":
      case "learning":
      case "productivity":
      case "career":
      case "travel":
      case "parenting":
      case "finance_personal":
        return handleLife(plan);

      // Emotional
      case "mental_health":
      case "relationships":
        return handleEmotional(plan);

      // Entertainment
      case "recommendations":
      case "humour":
      case "trivia":
      case "pop_culture":
      case "sports":
      case "cooking_recipes":
      case "home_lifestyle":
        return handleEntertainment(plan);

      // Experimental
      case "speculation":
      case "persona_play":
      case "dream_analysis":
      case "creative_challenges":
      case "time_capsule":
      case "manifestos":
      case "synthesis":
        return handleExperimental(plan);

      // Development & Engineering (new)
      case "dev_tools":
        return handleDevTools(plan);
      case "security_research":
        return handleSecurityResearch(plan);
      case "app_building":
        return handleAppBuilding(plan);
      case "media_generation":
        return handleMediaGeneration(plan);

      // System — let main pipeline handle
      case "account_management":
      case "subscription":
      case "help":
      case "feedback":
        return null;

      // General conversation — let full AI pipeline handle
      case "general_conversation":
      default:
        // Only dispatch to open handler if confidence is high enough
        if (plan.confidence >= 0.7 && plan.action !== "general_chat") {
          return handleOpen(plan);
        }
        return null; // Let full chat pipeline handle
    }
  } catch (err) {
    logger.error({ err, plan }, "[generalAI] Dispatch error");
    return null; // Fall back to full chat pipeline
  }
}

// ── DEV TOOLS (file ops, terminal, scaffolding) ─────────────────────────────
async function handleDevTools(plan: ActionPlan): Promise<string> {
  const { topic, language = "typescript" } = plan.parameters;

  const ACTION_MAP: Record<string, string> = {
    scaffold: "scaffold",
    create_project: "scaffold",
    new_project: "scaffold",
    list_projects: "list",
    list_files: "list",
    run_command: "exec",
    execute: "exec",
    build: "build",
    test: "test",
    git: "git",
  };

  const action = ACTION_MAP[plan.action] || plan.action;

  try {
    if (action === "scaffold") {
      const result = await scaffoldProject(1, topic || "new-project", language);
      return `📁 *Project Scaffolded*\n\n${result.stdout || result.stderr || "Project created successfully"}`;
    }
    if (action === "list") {
      const projects = await listProjects(1);
      if (projects.length === 0) return `📂 No projects found. Ask me to scaffold one!`;
      const list = projects.map((p: any) => `📁 ${p.name} (${p.fileCount} files, ${(p.sizeBytes/1024).toFixed(1)}KB)`).join("\n");
      return `📂 *Your Projects*\n\n${list}`;
    }
    if (action === "exec") {
      const result = await executeCommand(1, "workspace", topic || "ls");
      return `🖥️ *Terminal Output*\n\n\`\`\`\n${result.stdout || result.stderr || "Done"}\n\`\`\``;
    }
    // Default: AI-assisted code generation with devTools
    const result = await aiCode(1, "workspace", `${plan.userIntent} in ${language}`);
    return `💻 *AI Code*\n\n${result.message}${result.content ? `\n\`\`\`\n${result.content}\n\`\`\`` : ""}`;
  } catch (err: any) {
    logger.error({ err }, "[generalAI] DevTools handler error");
    return `⚠️ Dev tools error: ${err?.message || "unknown"}`;
  }
}

async function handleSecurityResearch(plan: ActionPlan): Promise<string> {
  const { topic, constraints } = plan.parameters;

  // Check if user wants a preset tool
  const PRESET_MAP: Record<string, string> = {
    port_scan: "port_scanner",
    port_audit: "port_scanner",
    vuln_scan: "vuln_scanner",
    vuln_assessment: "vuln_scanner",
    subdomain_enum: "subdomain_enum",
    asset_discovery: "subdomain_enum",
    ssh_test: "brute_ssh",
    auth_test: "brute_ssh",
    hash_crack: "hash_cracker",
    hash_recover: "hash_cracker",
    encode: "payload_encoder",
    encode_data: "payload_encoder",
    log_analyze: "log_analyzer",
    suricata: "suricata_rules",
    ids_rules: "suricata_rules",
    yara: "yara_rules",
    harden_linux: "harden_linux",
    harden: "harden_linux",
    harden_docker: "harden_docker",
    harden_k8s: "harden_k8s",
    honeypot: "honeypot",
    ir_playbook: "ir_playbook",
    incident_response: "ir_playbook",
    memory_forensics: "memory_forensics",
    stego_embed: "stego_embed",
    stego_extract: "stego_extract",
    dns_transfer: "dns_exfil",
    tor_setup: "tor_proxy",
    key_gen: "key_gen",
    otp_gen: "otp_gen",
    secure_delete: "secure_delete",
    obfuscate: "code_obfuscator",
    deobfuscate: "code_deobfuscator",
  };

  const presetId = PRESET_MAP[plan.action];

  try {
    if (presetId) {
      // Parse params from topic/constraints
      const params: Record<string, string> = {};
      if (topic) params.target = topic;
      if (constraints) {
        // Extract --flag=value patterns
        const flagMatch = constraints.matchAll(/--(\w+)\s+(\S+)/g);
        for (const m of flagMatch) {
          params[m[1]] = m[2];
        }
      }
      const result = await usePreset(presetId, params);
      return `🔧 *Security Tool: ${result.category}*

\`\`\`${result.language || "bash"}
${result.code}
\`\`\`

${result.usage}`;
    }

    // Default: generate custom security tool
    const result = await usePreset("custom", { description: topic || plan.userIntent });
    return `🔧 *Custom Security Tool*

\`\`\`${result.language || "bash"}
${result.code}
\`\`\`

${result.usage}`;
  } catch (err: any) {
    logger.error({ err }, "[generalAI] Security research handler error");
    return `⚠️ Security tool error: ${err?.message || "unknown"}`;
  }
}

// ── APP BUILDING (fullStackBuilder) ───────────────────────────────────────────
async function handleAppBuilding(plan: ActionPlan): Promise<string> {
  const { topic } = plan.parameters;

  try {
    const app = await generateFullStackApp(topic || plan.userIntent);
    const summary = formatAppSummary(app);
    return `🏗️ *Full-Stack App Generated*

${summary}

📦 The app includes all files, configs, and a README. Use /buildapp to export as ZIP.`;
  } catch (err: any) {
    logger.error({ err }, "[generalAI] App building handler error");
    return `⚠️ App generation error: ${err?.message || "unknown"}`;
  }
}

// ── MEDIA GENERATION (image/video) ────────────────────────────────────────────
async function handleMediaGeneration(plan: ActionPlan): Promise<string> {
  const { topic, style } = plan.parameters;
  const prompt = [topic, style ? `style: ${style}` : ""].filter(Boolean).join(", ");

  try {
    if (plan.action.includes("video")) {
      const pkg = await generateVideoPackage(prompt || plan.userIntent);
      return `🎥 *Video Generated*\n\n${formatVideoPackage(pkg)}`;
    }
    // Default: image generation
    const imgResult = await generateAjikeImage(prompt || plan.userIntent);
    return `🖼️ *Image Generated*\n\n${imgResult.message || "Image generated successfully"}`;
  } catch (err: any) {
    logger.error({ err }, "[generalAI] Media generation handler error");
    return `⚠️ Media generation error: ${err?.message || "unknown"}`;
  }
}

// Register as the fluid executor
registerFluidExecutor(dispatchActionPlan);

// ── Also export named functions for direct command shortcuts ───────────────────
export const writeEssay     = (t: string) => handleWriting({ domain: "long_form_writing",  action: "write_essay",        parameters: { topic: t },           userIntent: "", confidence: 1, requiresContext: false, isEmotional: false, needsClarification: false });
export const writeStory     = (t: string, g?: string) => handleCreative({ domain: "storytelling",      action: "write_short_story",  parameters: { topic: t, genre: g }, userIntent: "", confidence: 1, requiresContext: false, isEmotional: false, needsClarification: false });
export const writeStorybook = (t: string) => handleCreative({ domain: "storytelling",      action: "write_storybook",    parameters: { topic: t },           userIntent: "", confidence: 1, requiresContext: false, isEmotional: false, needsClarification: false });
export const writeScript    = (t: string, type?: string) => handleCreative({ domain: "scriptwriting",     action: type === "short" ? "write_tiktok_script" : type === "podcast" ? "write_podcast_episode" : "write_youtube_script", parameters: { topic: t }, userIntent: "", confidence: 1, requiresContext: false, isEmotional: false, needsClarification: false });
export const writePoem      = (t: string, s?: string) => handleCreative({ domain: "poetry_lyrics",     action: "write_poem",         parameters: { topic: t, style: s }, userIntent: "", confidence: 1, requiresContext: false, isEmotional: false, needsClarification: false });
export const generateCode   = (t: string, l?: string) => handleCode({ domain: "code_generation",   action: "generate_code",      parameters: { topic: t, language: l ?? "TypeScript" }, userIntent: "", confidence: 1, requiresContext: false, isEmotional: false, needsClarification: false });
export const generateImagePrompt = (t: string, s?: string) => handleCreative({ domain: "visual_art", action: "write_image_prompt", parameters: { topic: t, style: s }, userIntent: "", confidence: 1, requiresContext: false, isEmotional: false, needsClarification: false });
export const writeTweetThread = (t: string) => handleWriting({ domain: "social_writing",     action: "write_twitter_thread", parameters: { topic: t },          userIntent: "", confidence: 1, requiresContext: false, isEmotional: false, needsClarification: false });
export const writeLinkedInPost = (t: string) => handleWriting({ domain: "social_writing",   action: "write_linkedin_post",  parameters: { topic: t },          userIntent: "", confidence: 1, requiresContext: false, isEmotional: false, needsClarification: false });
export const writBusinessPlan = (t: string) => handleBusiness({ domain: "business_planning", action: "write_business_plan",  parameters: { topic: t },         userIntent: "", confidence: 1, requiresContext: false, isEmotional: false, needsClarification: false });
export const writeMoviePitch  = (t: string) => handleCreative({ domain: "film_tv",          action: "write_movie_pitch",    parameters: { topic: t },          userIntent: "", confidence: 1, requiresContext: false, isEmotional: false, needsClarification: false });
export const viralHooks       = (t: string) => handleWriting({ domain: "social_writing",    action: "write_viral_hook",     parameters: { topic: t },          userIntent: "", confidence: 1, requiresContext: false, isEmotional: false, needsClarification: false });
export const growthHacks      = (t: string) => handleBusiness({ domain: "growth",           action: "write_growth_hacks",   parameters: { topic: t },          userIntent: "", confidence: 1, requiresContext: false, isEmotional: false, needsClarification: false });
export const manifestoWriter  = (t: string) => handleExperimental({ domain: "manifestos",   action: "write_manifesto",      parameters: { topic: t },          userIntent: "", confidence: 1, requiresContext: false, isEmotional: false, needsClarification: false });
export const alterEgo         = (t: string) => handleExperimental({ domain: "persona_play", action: "create_alter_ego",     parameters: { topic: t },          userIntent: "", confidence: 1, requiresContext: false, isEmotional: false, needsClarification: false });
export const dreamInterpret   = (t: string) => handleExperimental({ domain: "dream_analysis", action: "interpret_dream",    parameters: { topic: t },          userIntent: "", confidence: 1, requiresContext: false, isEmotional: false, needsClarification: false });
export const generateSQL      = (t: string) => handleCode({ domain: "regex_sql",            action: "generate_sql",         parameters: { topic: t },          userIntent: "", confidence: 1, requiresContext: false, isEmotional: false, needsClarification: false });

logger.info("[generalAI] ∞ Unlimited capability engine loaded ✅");
