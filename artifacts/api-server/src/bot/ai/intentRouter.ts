
export const MARKET_TYPE_HINTS: Record<string, string> = {
  "spot":       "Direct coin purchase — no leverage, actual BTC/ETH ownership",
  "perp":       "USDT perpetual futures — leverage, no expiry",
  "linear":     "USDT perpetual futures — same as perp",
  "inverse":    "Coin-margined perpetuals — settled in BTC/ETH, not USDT",
  "option":     "Options contracts — buy calls/puts with expiry and strike",
  "future":     "Quarterly delivery futures — expires on a date",
  "margin":     "Leveraged spot trading — borrow to amplify spot position",
  "prediction": "Polymarket YES/NO binary contracts — real-world event outcomes",
};
/**
 * intentRouter.ts — AJIKE Fluid Intelligence Router (v25)
 *
 * THIS IS NOT A FIXED COMMAND LIST.
 *
 * The old system had 60 hardcoded intents. This new system is open-ended.
 * AJIKE uses a two-pass AI classification:
 *
 * Pass 1 — Semantic Domain Detection
 *   Classifies the user's message into one of N semantic domains.
 *   N is not fixed — the AI can identify ANY domain it recognises.
 *
 * Pass 2 — Fine-grained Action Extraction
 *   Within that domain, extracts exactly what the user wants,
 *   including all parameters, tone, constraints, context.
 *
 * The result is a structured ActionPlan that the execution engine
 * can directly call without any if/else branching on fixed intents.
 *
 * This means AJIKE can understand and route:
 * - "Write a horror story set on Mars told from the villain's POV" 
 * - "Backtest a mean reversion strategy on SOL with 2% stop for 90 days"
 * - "I'm feeling really anxious about my portfolio, can you help me think?"
 * - "Translate this contract clause to plain English and flag any red flags"
 * - "Make me a 4-week Nigerian meal plan under 2000 calories per day"
 * - "Debug this Python script and rewrite it in TypeScript"
 * - "What would happen if the SEC banned all crypto trading?"
 * All without being explicitly programmed for any of those.
 */

import { groqChat } from "./groqQueue";
import { preprocessInput } from "./autoCorrect";
import { logger } from "../../lib/logger";

// ── Semantic Domains — open-ended, AI adds new ones as needed ──────────────────
// These are CATEGORIES, not fixed commands. Each domain has infinite sub-actions.
export const SEMANTIC_DOMAINS = [
  // Trading & Finance
  "market_data",         // prices, charts, spreads, volumes
  "portfolio",           // account overview, positions, equity
  "trade_execution",     // open/close/modify trades
  "risk_management",     // stop-loss, position sizing, exposure
  "price_alerts",        // create/list/cancel price alerts
  "market_intelligence", // whale activity, funding rates, fear/greed, regime
  "research",            // deep token/protocol/company research
  "strategy",            // backtesting, strategy building, signal analysis
  "defi",               // yield farming, liquidity, protocol analysis
  "onchain",            // wallet analysis, transactions, blockchain data

  // Writing & Content
  "long_form_writing",   // essays, articles, reports, theses
  "creative_writing",    // stories, fiction, worldbuilding, character design
  "scriptwriting",       // video scripts, podcasts, film, ad copy
  "poetry_lyrics",       // poems, songs, rap, spoken word
  "business_writing",    // emails, proposals, pitch decks, memos
  "social_writing",      // tweets, LinkedIn, captions, threads, hooks
  "academic_writing",    // research papers, literature reviews, citations
  "legal_writing",       // contracts, NDAs, terms, privacy policies
  "technical_writing",   // documentation, READMEs, API docs, manuals
  "journalistic",        // news articles, investigative pieces, interviews

  // Creative & Artistic
  "storytelling",        // plot, characters, narrative structure
  "worldbuilding",       // lore, geography, factions, magic systems
  "visual_art",          // image prompts, art direction, moodboards
  "music",               // lyrics, song structure, music prompts, playlists
  "film_tv",             // movie pitches, scene writing, show bibles
  "game_design",         // mechanics, lore, quests, dialogue systems
  "branding",            // brand voice, logos, identity, slogans

  // Technical & Code
  "code_generation",     // write new code in any language
  "debugging",           // find and fix bugs
  "code_review",         // improve, optimise, secure existing code
  "architecture",        // system design, database schema, API design
  "devops",              // deployment scripts, CI/CD, infrastructure
  "data_analysis",       // pandas, SQL, visualisation, statistics
  "web_scraping",        // scraping logic, parsers, automation
  "api_integration",     // connecting third-party services
  "regex_sql",           // regex patterns, SQL queries, data transforms
  "security",            // vulnerability analysis, auth, encryption

  // Business & Strategy
  "business_planning",   // business plans, canvas, SWOT, roadmaps
  "marketing",           // funnels, campaigns, copy, strategy
  "growth",              // growth hacking, viral loops, retention
  "fundraising",         // pitch decks, investor memos, term sheets
  "competitive_analysis",// competitor maps, positioning, differentiation
  "pricing",             // pricing strategy, tiers, psychology
  "product",             // product roadmaps, user stories, feature spec
  "sales",               // cold outreach, CRM, proposals, closing tactics
  "operations",          // SOPs, process design, automation
  "hr_recruiting",       // job descriptions, interview questions, culture

  // Research & Knowledge
  "explanation",         // explain any concept at any depth
  "summarisation",       // summarise any text, document, topic
  "fact_checking",       // verify claims, debunk misinformation
  "comparison",          // compare options, pros/cons, decision matrices
  "brainstorming",       // generate ideas, think creatively
  "debate_analysis",     // argue both sides, Socratic method
  "translation",         // translate text, preserve tone and nuance
  "prediction",          // forecast trends, scenarios, future states
  "historical",          // historical analysis, timelines, context
  "philosophy",          // ethics, logic, thought experiments

  // Life & Wellness
  "nutrition",           // meal plans, calorie tracking, food analysis
  "fitness",             // workout plans, form tips, recovery
  "mental_health",       // journaling, therapy support, stress management
  "relationships",       // communication advice, conflict resolution
  "productivity",        // time management, systems, focus
  "learning",            // study plans, flashcards, skill acquisition
  "career",              // CV, cover letters, interview prep, career path
  "travel",              // trip planning, itineraries, packing lists
  "parenting",           // child development, activities, education
  "finance_personal",    // budgeting, saving, debt management

  // Entertainment & Culture
  "recommendations",     // movies, books, music, games, shows
  "trivia",              // facts, quizzes, knowledge games
  "humour",              // jokes, roasts, satire, wit
  "pop_culture",         // analysis, opinions, trends, fandom
  "sports",              // analysis, stats, betting logic
  "cooking_recipes",     // recipes, techniques, substitutions
  "home_lifestyle",      // interior design, DIY, organisation

  // Experimental & Wild
  "speculation",         // what-if, alternate history, future scenarios
  "persona_play",        // alter egos, roleplay, character voices
  "dream_analysis",      // dream interpretation, symbolism
  "creative_challenges", // writing prompts, creative constraints
  "time_capsule",        // messages to future self
  "manifestos",          // bold declarations, belief systems
  "synthesis",           // connect disparate ideas, second brain

  // Development & Engineering (new — route to devTools/codeEngine/secToolkit)
  "dev_tools",            // file system ops, terminal, project scaffolding, build/test
  "security_research",    // security toolkit: network audit, vuln testing, hardening, forensics
  "app_building",         // full-stack app generation from natural language
  "media_generation",    // image generation, video generation, image editing

  // System & Meta
  "account_management",  // profile, settings, exchange linking
  "subscription",        // plans, upgrades, billing
  "help",               // what can you do, how does X work
  "feedback",            // user feedback, feature requests
  "system_admin",        // infrastructure, status, admin controls
  "infrastructure",       // deployment, model switching, system health
  "general_conversation",// everything else — just talk
] as const;

export type SemanticDomain = typeof SEMANTIC_DOMAINS[number];

// ── The full extracted action plan ─────────────────────────────────────────────
export interface ActionPlan {
  domain: SemanticDomain;
  action: string;         // e.g. "write_horror_story", "backtest_strategy", "explain_defi"
  parameters: {
    topic?: string;
    symbol?: string;
    price?: number;
    amount?: number;
    language?: string;
    style?: string;
    tone?: string;
    length?: string;
    timeframe?: string;
    platform?: string;
    genre?: string;
    audience?: string;
    format?: string;
    constraints?: string;
    targetDate?: string;
    direction?: string;
    mood?: string;
    extra?: Record<string, string>;
  };
  userIntent: string;     // plain english: "The user wants to..."
  confidence: number;     // 0-1
  requiresContext: boolean; // true if needs prior message context to answer well
  isEmotional: boolean;   // true if user seems to be venting/emotional
  needsClarification: boolean; // true if genuinely can't proceed without more info
  clarificationQuestion?: string; // if needsClarification, what to ask
}

// ── Two-pass intelligent classifier ───────────────────────────────────────────
export async function classifyIntent(
  userMessage: string,
  conversationHistory: { role: string; content: string }[] = []
): Promise<ActionPlan> {
  // Pre-process: auto-correct typos + resolve references from conversation history
  const { text: cleanedMessage } = preprocessInput(userMessage, conversationHistory);

  const recentHistory = conversationHistory
    .slice(-6)
    .map(h => `${h.role === "user" ? "User" : "AJIKE"}: ${h.content}`)
    .join("\n");

  const domainList = SEMANTIC_DOMAINS.join(", ");

  const prompt = `You are AJIKE's fluid intelligence router. Your job is to understand EXACTLY what the user wants and extract a complete action plan so AJIKE can execute it perfectly — without the user ever needing to know a command.

Be extremely generous in your interpretation. Handle:
- Typos and bad grammar
- Vague or indirect requests
- Emotional messages
- Mixed intents (pick the PRIMARY one)
- Context-dependent requests (use conversation history)
- Slang, code-switching, informal language

Recent conversation:
${recentHistory || "(new conversation)"}

User's message: "${userMessage}"

Available domains: ${domainList}

Extract the full action plan. Return ONLY raw JSON — no markdown, no explanation:
{
  "domain": "<domain from the list above, or your best match>",
  "action": "<specific_snake_case_action_name — be specific, e.g. write_horror_story, backtest_rsi_strategy, explain_amm_mechanism, generate_linkedin_hook>",
  "parameters": {
    "topic": "<main topic if any>",
    "symbol": "<crypto/stock symbol if any>",
    "price": <number or null>,
    "amount": <number or null>,
    "language": "<target language if translation>",
    "style": "<writing style, art style, code style if any>",
    "tone": "<tone: formal/casual/funny/empathetic/aggressive/etc>",
    "length": "<short/medium/long/word count if specified>",
    "timeframe": "<time period if any>",
    "platform": "<target platform if any: twitter/linkedin/youtube/etc>",
    "genre": "<genre if creative: horror/sci-fi/romance/etc>",
    "audience": "<target audience if specified>",
    "format": "<output format if specified>",
    "constraints": "<any constraints the user mentioned>",
    "targetDate": "<date if time-sensitive>",
    "direction": "<above/below for alerts, buy/sell for trades>",
    "extra": {}
  },
  "userIntent": "<one clear sentence: The user wants to...>",
  "confidence": <0.0-1.0>,
  "requiresContext": <true if prior conversation is needed>,
  "isEmotional": <true if user seems stressed/anxious/venting>,
  "needsClarification": <true ONLY if you literally cannot proceed — be very reluctant to ask>,
  "clarificationQuestion": "<single most important question if needed, otherwise null>"
}`;

  try {
    const raw = await groqChat([{ role: "user", content: prompt }], { maxTokens: 400, priority: 1 });
    const cleaned = raw
      .replace(/^```(?:json)?/im, "")
      .replace(/```$/m, "")
      .trim();
    const parsed = JSON.parse(cleaned) as ActionPlan;

    // Validate domain — if AI hallucinated a new one, keep it (we allow open domains)
    if (!parsed.domain) parsed.domain = "general_conversation";
    if (!parsed.action) parsed.action = "general_chat";
    if (!parsed.parameters) parsed.parameters = {};
    if (typeof parsed.confidence !== "number") parsed.confidence = 0.7;

    logger.info(
      { domain: parsed.domain, action: parsed.action, conf: parsed.confidence },
      "[AJIKE Router] Intent classified"
    );
    return parsed;

  } catch (err) {
    logger.warn({ err, msg: cleanedMessage }, "[AJIKE Router] Classification failed — general_conversation fallback");
    return {
      domain: "general_conversation",
      action: "general_chat",
      parameters: { topic: cleanedMessage },
      userIntent: `The user sent: "${cleanedMessage.slice(0, 100)}"`,
      confidence: 0.4,
      requiresContext: true,
      isEmotional: false,
      needsClarification: false,
    };
  }
}

// ── Execution dispatcher ────────────────────────────────────────────────────────
// Instead of a fixed registry, the executor calls generalAI.executeAny()
// with the full ActionPlan — it handles everything dynamically.
export type FluidHandler = (
  plan: ActionPlan,
  userId: number,
  user: any,
  ctx: any
) => Promise<string | null>;

let _fluidExecutor: FluidHandler | null = null;

export function registerFluidExecutor(fn: FluidHandler): void {
  _fluidExecutor = fn;
}

export async function executeActionPlan(
  plan: ActionPlan,
  userId: number,
  user: any,
  ctx: any
): Promise<string | null> {
  if (!_fluidExecutor) return null;
  return _fluidExecutor(plan, userId, user, ctx);
}

export function describeIntent(plan: ActionPlan): string {
  return `[${plan.domain}::${plan.action}] conf=${(plan.confidence * 100).toFixed(0)}% | ${plan.userIntent}`;
}

export function registerIntentHandler(_intent: string, _fn: Function) {}
export type RouterResult = { intent: string; confidence: number };
