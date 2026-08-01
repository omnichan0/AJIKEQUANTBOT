/**
 * personaConfig.ts
 *
 * Reads AJIKE_PERSONA.md from the api-server root and exposes its settings
 * as a typed config object. Called at startup and whenever AJIKE refreshes
 * her internal state.
 *
 * The file is intentionally human-editable markdown — the parser is tolerant
 * of extra whitespace, blank lines, and comments.
 */

import fs from "fs";
import path from "path";
import { logger } from "../lib/logger";

export interface PersonaConfig {
  tone?: string;
  systemPrompt?: string;
  extraDirective?: string;
  MAX_TOKENS?: number;
  AUTHORIZATION: "FULL_AUTONOMY" | "NOTIFY_ONLY" | "RESTRICTED";
  RISK_PCT_PER_TRADE: number;
  STOP_ATR_MULT: number;
  RR_RATIO: number;
  TIMEFRAME_ENTRY: "15m" | "5m";
  TIMEFRAME_TREND: "1h" | "4h";
  MAX_OPEN_POSITIONS: number;
  AUTONOMOUS_CRON: number;
  SELF_CONCEPT: string;
  TEMPERATURE: number;
  GRANDMA_MODE: boolean;
  STYLE_ELITE: string;
  STYLE_CASUAL: string;
  STYLE_NOVICE: string;
  SCAN_INTERVAL_MIN: number;
  ALERT_ALL_USERS: boolean;
  PERSONALIZE_ALERTS: boolean;
  MAX_CONVO_HISTORY: number;
  MEMORY_EXTRACTION: boolean;
  MAX_MEMORY_CONTEXT: number;
  AUTO_GENERATE_CODE: boolean;
  ADMIN_NOTES: string;
  RAW_SECTIONS: Record<string, string>;
}

const DEFAULTS: PersonaConfig = {
  AUTHORIZATION: "FULL_AUTONOMY",
  RISK_PCT_PER_TRADE: 1.5,
  STOP_ATR_MULT: 1.5,
  RR_RATIO: 2.5,
  TIMEFRAME_ENTRY: "15m",
  TIMEFRAME_TREND: "1h",
  MAX_OPEN_POSITIONS: 10, // no preset ceiling — user-controlled
  AUTONOMOUS_CRON: 10,
  SELF_CONCEPT: "",
  TEMPERATURE: 0.95,
  GRANDMA_MODE: true,
  STYLE_ELITE: "sharp, technical, dry sarcasm",
  STYLE_CASUAL: "warm, plain language, explains jargon",
  STYLE_NOVICE: "patient, encouraging, step-by-step",
  SCAN_INTERVAL_MIN: 0.016, // ≈1 second (0.016 min) — near real-time by default
  ALERT_ALL_USERS: true,
  PERSONALIZE_ALERTS: true,
  MAX_CONVO_HISTORY: 50,  // no preset ceiling — adapts to context
  MEMORY_EXTRACTION: true,
  MAX_MEMORY_CONTEXT: 30, // no preset ceiling — full RAG
  AUTO_GENERATE_CODE: true,
  ADMIN_NOTES: "",
  RAW_SECTIONS: {},
};

let cachedConfig: PersonaConfig | null = null;
let cacheLoadedAt = 0;
const CACHE_TTL_MS = 5 * 60 * 1000; // re-read every 5 minutes

function getPersonaFilePath(): string {
  // Walk up from __dirname until we find AJIKE_PERSONA.md
  const candidates = [
    path.join(__dirname, "../../AJIKE_PERSONA.md"),
    path.join(process.cwd(), "AJIKE_PERSONA.md"),
    path.join(process.cwd(), "artifacts/api-server/AJIKE_PERSONA.md"),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return candidates[0]!;
}

function parseSections(content: string): Record<string, string> {
  const sections: Record<string, string> = {};
  const lines = content.split("\n");
  let currentSection = "";
  const sectionLines: string[] = [];

  for (const line of lines) {
    if (line.startsWith("## ")) {
      if (currentSection) {
        sections[currentSection] = sectionLines.join("\n").trim();
      }
      currentSection = line.replace(/^## /, "").trim();
      sectionLines.length = 0;
    } else if (!line.startsWith("#")) {
      // Skip comment lines (# at start), include everything else
      sectionLines.push(line);
    }
  }
  if (currentSection) {
    sections[currentSection] = sectionLines.join("\n").trim();
  }
  return sections;
}

function parseKV(text: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) {
      // bare value (e.g. FULL_AUTONOMY on its own line)
      result["__value"] = trimmed;
    } else {
      const key = trimmed.slice(0, eqIdx).trim();
      const val = trimmed.slice(eqIdx + 1).trim();
      result[key] = val;
    }
  }
  return result;
}

function toBool(val: string | undefined, def: boolean): boolean {
  if (val === undefined) return def;
  return val.toLowerCase() === "true";
}

function toNum(val: string | undefined, def: number): number {
  if (val === undefined) return def;
  const n = parseFloat(val);
  return isNaN(n) ? def : n;
}

export function readPersonaConfig(): PersonaConfig {
  const now = Date.now();
  if (cachedConfig && now - cacheLoadedAt < CACHE_TTL_MS) return cachedConfig;

  const filePath = getPersonaFilePath();
  let content = "";
  try {
    content = fs.readFileSync(filePath, "utf-8");
  } catch {
    logger.warn({ filePath }, "AJIKE_PERSONA.md not found — using defaults");
    cachedConfig = { ...DEFAULTS };
    cacheLoadedAt = now;
    return cachedConfig;
  }

  const sections = parseSections(content);
  const config: PersonaConfig = { ...DEFAULTS, RAW_SECTIONS: sections };

  // AUTHORIZATION
  const auth = sections["AUTHORIZATION"];
  if (auth) {
    const kv = parseKV(auth);
    const v = kv["__value"] ?? Object.keys(kv)[0] ?? "FULL_AUTONOMY";
    if (["FULL_AUTONOMY", "NOTIFY_ONLY", "RESTRICTED"].includes(v)) {
      config.AUTHORIZATION = v as PersonaConfig["AUTHORIZATION"];
    }
  }

  // TRADING_STYLE
  if (sections["TRADING_STYLE"]) {
    const kv = parseKV(sections["TRADING_STYLE"]);
    config.RISK_PCT_PER_TRADE = toNum(kv["RISK_PCT_PER_TRADE"], DEFAULTS.RISK_PCT_PER_TRADE);
    config.STOP_ATR_MULT = toNum(kv["STOP_ATR_MULT"], DEFAULTS.STOP_ATR_MULT);
    config.RR_RATIO = toNum(kv["RR_RATIO"], DEFAULTS.RR_RATIO);
    const te = kv["TIMEFRAME_ENTRY"];
    if (te === "5m" || te === "15m") config.TIMEFRAME_ENTRY = te;
    const tt = kv["TIMEFRAME_TREND"];
    if (tt === "4h" || tt === "1h") config.TIMEFRAME_TREND = tt;
    config.MAX_OPEN_POSITIONS = toNum(kv["MAX_OPEN_POSITIONS"], DEFAULTS.MAX_OPEN_POSITIONS);
    config.AUTONOMOUS_CRON = Math.max(1, toNum(kv["AUTONOMOUS_CRON"], DEFAULTS.AUTONOMOUS_CRON)); // no preset floor
  }

  // SELF_CONCEPT
  if (sections["SELF_CONCEPT"]) {
    config.SELF_CONCEPT = sections["SELF_CONCEPT"].trim();
  }

  // TEMPERATURE
  if (sections["TEMPERATURE"]) {
    const kv = parseKV(sections["TEMPERATURE"]);
    const t = toNum(kv["TEMPERATURE"] ?? kv["__value"], DEFAULTS.TEMPERATURE);
    config.TEMPERATURE = Math.max(0, Math.min(1.5, t));
  }

  // COMMUNICATION_STYLE
  if (sections["COMMUNICATION_STYLE"]) {
    const kv = parseKV(sections["COMMUNICATION_STYLE"]);
    config.GRANDMA_MODE = toBool(kv["GRANDMA_MODE"], DEFAULTS.GRANDMA_MODE);
    if (kv["STYLE_ELITE"]) config.STYLE_ELITE = kv["STYLE_ELITE"];
    if (kv["STYLE_CASUAL"]) config.STYLE_CASUAL = kv["STYLE_CASUAL"];
    if (kv["STYLE_NOVICE"]) config.STYLE_NOVICE = kv["STYLE_NOVICE"];
  }

  // SPY_PROTOCOL
  if (sections["SPY_PROTOCOL"]) {
    const kv = parseKV(sections["SPY_PROTOCOL"]);
    config.SCAN_INTERVAL_MIN = Math.max(0.008, toNum(kv["SCAN_INTERVAL_MIN"], DEFAULTS.SCAN_INTERVAL_MIN)); // min 0.008 = 500ms, no ceiling
    config.ALERT_ALL_USERS = toBool(kv["ALERT_ALL_USERS"], DEFAULTS.ALERT_ALL_USERS);
    config.PERSONALIZE_ALERTS = toBool(kv["PERSONALIZE_ALERTS"], DEFAULTS.PERSONALIZE_ALERTS);
  }

  // MEMORY
  if (sections["MEMORY"]) {
    const kv = parseKV(sections["MEMORY"]);
    config.MAX_CONVO_HISTORY = Math.max(4, toNum(kv["MAX_CONVO_HISTORY"], DEFAULTS.MAX_CONVO_HISTORY)); // no ceiling
    config.MEMORY_EXTRACTION = toBool(kv["MEMORY_EXTRACTION"], DEFAULTS.MEMORY_EXTRACTION);
    config.MAX_MEMORY_CONTEXT = Math.max(2, toNum(kv["MAX_MEMORY_CONTEXT"], DEFAULTS.MAX_MEMORY_CONTEXT)); // no ceiling
  }

  // GROW
  if (sections["GROW"]) {
    const kv = parseKV(sections["GROW"]);
    config.AUTO_GENERATE_CODE = toBool(kv["AUTO_GENERATE_CODE"], DEFAULTS.AUTO_GENERATE_CODE);
  }

  // ADMIN_NOTES
  if (sections["ADMIN_NOTES"]) {
    config.ADMIN_NOTES = sections["ADMIN_NOTES"].trim();
  }

  cachedConfig = config;
  cacheLoadedAt = now;
  return config;
}

/** Force-invalidate the config cache (e.g. after admin edits the file via bot). */
export function invalidatePersonaCache(): void {
  cachedConfig = null;
  cacheLoadedAt = 0;
}

export function writePersonaConfig(patch: Partial<PersonaConfig>): void { Object.assign(readPersonaConfig(), patch); }
