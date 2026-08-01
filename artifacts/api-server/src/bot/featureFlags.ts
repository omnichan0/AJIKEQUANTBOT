/**
 * featureFlags.ts — Feature Flag System (expanded)
 *
 * All toggleable features. Admin can toggle any feature on/off
 * per-user or globally. Users can toggle non-admin features for themselves.
 * The MiniApp settings page reads and writes these flags.
 */

import { logger } from "../lib/logger";

// ── All toggleable features ───────────────────────────────────────────────────
// Admin-only features: only admin can toggle these
// User features: any user can toggle these for themselves

export interface FeatureDef {
  key: string;
  label: string;
  description: string;
  adminOnly: boolean;
  category: string;
  icon: string;
}

export const ALL_FEATURES: FeatureDef[] = [
  // ── AI & Generation ──
  { key: "long_form_generation", label: "Long-Form Generation", description: "Generate essays, papers, textbooks up to 200K tokens with RAG grounding", adminOnly: false, category: "AI & Writing", icon: "📖" },
  { key: "movie_screenplay", label: "Movie & Screenplay Generator", description: "Full screenplays, show bibles, and film pitches with RAG", adminOnly: false, category: "AI & Writing", icon: "🎬" },
  { key: "rag_grounding", label: "RAG Knowledge Grounding", description: "Ground all long-form output in retrieved knowledge to prevent hallucination", adminOnly: false, category: "AI & Writing", icon: "🧠" },
  { key: "auto_correct", label: "Auto-Correct Typos", description: "Automatically fix common misspellings before processing", adminOnly: false, category: "AI & Writing", icon: "✏️" },
  { key: "intent_discernment", label: "Smart Intent Detection", description: "Context-aware intent classification with pronoun resolution", adminOnly: false, category: "AI & Writing", icon: "🎯" },
  { key: "continue_generation", label: "Continue Generation", description: "Let users say 'continue' to extend long-form output beyond 200K tokens", adminOnly: false, category: "AI & Writing", icon: "⏭️" },
  { key: "project_workspace", label: "Project Workspace", description: "Full project library — generate, browse, edit & download in multiple formats", adminOnly: false, category: "AI & Writing", icon: "📁" },
  { key: "download_formats", label: "Multi-Format Downloads", description: "Download projects as PDF, Word, Excel, Markdown, HTML, or TXT", adminOnly: false, category: "AI & Writing", icon: "📥" },
  { key: "natural_language_router", label: "Natural Language Router", description: "Route all commands via natural language — no slash commands needed", adminOnly: false, category: "AI & Writing", icon: "🗺️" },

  // ── Trading ──
  { key: "copy_trading", label: "Copy Trading", description: "Mirror trades from configured leaders", adminOnly: true, category: "Trading", icon: "📋" },
  { key: "backtester", label: "Monte Carlo Backtester", description: "500-run statistical backtesting on 10-year historical data", adminOnly: true, category: "Trading", icon: "📊" },
  { key: "auto_trading", label: "Autonomous Trading", description: "AJIKE executes trades autonomously without human approval", adminOnly: true, category: "Trading", icon: "🤖" },
  { key: "whale_alerts", label: "Whale Alerts", description: "Real-time whale transaction monitoring and alerts", adminOnly: false, category: "Trading", icon: "🐋" },
  { key: "instinct_mode", label: "Soul Engine Instinct", description: "Emotional state drives position sizing (0.25x to 1.5x)", adminOnly: true, category: "Trading", icon: "💭" },
  { key: "dca_orders", label: "DCA Orders", description: "Dollar-cost averaging automation", adminOnly: false, category: "Trading", icon: "💰" },
  { key: "news_to_trade", label: "News → Trade Pipeline", description: "Trade signals generated from news sentiment analysis", adminOnly: true, category: "Trading", icon: "📰" },

  // ── Infrastructure ──
  { key: "self_healing", label: "Self-Healing", description: "Auto-detect crashes and fix broken code files", adminOnly: true, category: "Infrastructure", icon: "🔧" },
  { key: "skill_acquisition", label: "Skill Acquisition", description: "Autonomously search GitHub for new skills and integrate them", adminOnly: true, category: "Infrastructure", icon: "🎓" },
  { key: "local_model_fallback", label: "Local Model Fallback", description: "Fall back to Phi-3.5-mini when Groq limits are reached", adminOnly: true, category: "Infrastructure", icon: "💾" },
  { key: "admin_infra", label: "Admin Infrastructure Panel", description: "Infrastructure controls (heal, deploy, restart, model switch)", adminOnly: true, category: "Infrastructure", icon: "⚙️" },
  { key: "autonomous_mode", label: "Fully Autonomous Mode", description: "Zero human-triggered bot commands — AJIKE runs everything herself", adminOnly: true, category: "Infrastructure", icon: "🧬" },

  // ── Platform ──
  { key: "api_access", label: "External API Access", description: "Allow external API calls to AJIKE endpoints", adminOnly: true, category: "Platform", icon: "🔌" },
  { key: "ab_testing", label: "A/B Testing", description: "Split-test different AI responses", adminOnly: true, category: "Platform", icon: "🧪" },
  { key: "white_label", label: "White Label Mode", description: "Remove AJIKE branding for white-label deployment", adminOnly: true, category: "Platform", icon: "🏷️" },
  { key: "subscription_billing", label: "Subscription Billing", description: "Process subscription payments and enforce tier limits", adminOnly: true, category: "Platform", icon: "💳" },
];

// ── Default values ──
const DEFAULTS: Record<string, boolean> = {
  long_form_generation: true,
  movie_screenplay: true,
  rag_grounding: true,
  auto_correct: true,
  intent_discernment: true,
  continue_generation: true,
  copy_trading: true,
  backtester: true,
  auto_trading: true,
  whale_alerts: true,
  instinct_mode: true,
  dca_orders: true,
  news_to_trade: true,
  self_healing: true,
  skill_acquisition: true,
  local_model_fallback: true,
  admin_infra: true,
  autonomous_mode: true,
  api_access: true,
  ab_testing: false,
  white_label: false,
  subscription_billing: true,
};

// Global flags
const globalFlags = new Map<string, boolean>(Object.entries(DEFAULTS));
// Per-user overrides: `${userId}:${feature}` → boolean
const userOverrides = new Map<string, boolean>();

export function isEnabled(feature: string, userId?: number): boolean {
  if (userId !== undefined) {
    const key = `${userId}:${feature}`;
    if (userOverrides.has(key)) return userOverrides.get(key)!;
  }
  return globalFlags.get(feature) ?? true;
}

export function setFlag(feature: string, enabled: boolean, target: "all" | number): void {
  if (target === "all") {
    globalFlags.set(feature, enabled);
    logger.info({ feature, enabled }, "[featureFlags] Global flag set");
  } else {
    userOverrides.set(`${target}:${feature}`, enabled);
    logger.info({ feature, enabled, userId: target }, "[featureFlags] User flag set");
  }
}

export function getAllFlags(): Record<string, boolean> {
  return Object.fromEntries(globalFlags.entries());
}

export function getUserFlags(userId: number): Record<string, boolean> {
  const result: Record<string, boolean> = {};
  for (const [key, def] of Object.entries(DEFAULTS)) {
    const override = userOverrides.get(`${userId}:${key}`);
    result[key] = override !== undefined ? override : def;
  }
  return result;
}

export function formatFlags(): string {
  const lines = [...globalFlags.entries()].map(([f, v]) => `${v ? "✅" : "❌"} ${f}`);
  return `Feature Flags\n\n${lines.join("\n")}\n\nChange: /flag <feature> <on|off> [userId|all]`;
}

/**
 * Get all features grouped by category for the MiniApp settings page.
 */
export function getFeaturesByCategory(userId?: number): Record<string, FeatureDef[]> {
  const grouped: Record<string, FeatureDef[]> = {};
  for (const feat of ALL_FEATURES) {
    if (!grouped[feat.category]) grouped[feat.category] = [];
    grouped[feat.category].push(feat);
  }
  return grouped;
}

/**
 * Get current state of all features with their definitions for the MiniApp.
 */
export function getFeatureStates(userId?: number) {
  return ALL_FEATURES.map(feat => ({
    ...feat,
    enabled: isEnabled(feat.key, userId),
  }));
}

/**
 * Check if a feature can be toggled by a given user (admin or not).
 */
export function canToggle(featureKey: string, isAdmin: boolean): boolean {
  const feat = ALL_FEATURES.find(f => f.key === featureKey);
  if (!feat) return false;
  if (feat.adminOnly && !isAdmin) return false;
  return true;
}
