/**
 * autoCorrect.ts — Lightweight typo correction + context resolution.
 *
 * Pre-processes user input before intent classification:
 * 1. Auto-corrects common misspellings (crypto, trading, general)
 * 2. Resolves pronouns/references using conversation history
 * 3. Normalizes spacing, punctuation, capitalization
 */

import { logger } from "../../lib/logger";

// ── Common misspellings → corrections ──────────────────────────────────────────
const CORRECTIONS: Record<string, string> = {
  // Crypto
  "bitc0in": "bitcoin", "bitcin": "bitcoin", "bticoin": "bitcoin",
  "etherum": "ethereum", "etherium": "ethereum", "etheurem": "ethereum",
  "solna": "solana", "slana": "solana",
  "binace": "binance", "binence": "binance",
  "bybit": "bybit", "bybt": "bybit",
  "cripto": "crypto", "crytpo": "crypto", "crpyto": "crypto",
  "deif": "defi", "difi": "defi",
  "ntf": "nft",
  "blockchian": "blockchain", "blockchin": "blockchain",
  "smartcontract": "smart contract", "smart contrat": "smart contract",
  "stabelcoin": "stablecoin", "stablcoin": "stablecoin",
  "perpituall": "perpetual", "perpitual": "perpetual",
  "leaverage": "leverage", "leverge": "leverage",
  "liquidaton": "liquidation", "liqidation": "liquidation",
  "futuress": "futures", "futres": "futures",
  "trding": "trading", "traidng": "trading",
  "proft": "profit",
  "portoflio": "portfolio", "portfoilo": "portfolio",
  "backesting": "backtesting",
  "volatity": "volatility",
  "momentun": "momentum",
  "oscialtor": "oscillator", "oscilator": "oscillator",
  "stoploss": "stop loss",
  "takeprofit": "take profit",

  // General
  "teh": "the", "adn": "and", "nad": "and", "recieve": "receive",
  "occured": "occurred", "occurence": "occurrence", "seperate": "separate",
  "definately": "definitely", "beleive": "believe", "acheive": "achieve",
  "buisness": "business", "buissness": "business", 
   "independant": "independent",
   "priviledge": "privilege",
  "wirting": "writing", "writting": "writing",
  "movei": "movie",
  "screenply": "screenplay",
  "textbok": "textbook",
  "esay": "essay",
  "reasearch": "research", "reseach": "research",
  "documnet": "document",
  "scrip": "script",
  "contniue": "continue",
  "infrastucture": "infrastructure",
  "restard": "restart",
  "deployement": "deployment",
};

// ── Pronouns / reference words to resolve ────────────────────────────────────
const REFERENCE_WORDS = ["that", "this", "it", "those", "these", "the same", "the above", "what you just wrote", "the last one", "the previous"];

interface ConversationTurn {
  role: string;
  content: string;
}

/**
 * Auto-correct typos in user text.
 * Only corrects whole words — never substrings inside other words.
 */
export function autoCorrectText(text: string): string {
  const words = text.split(/(\s+|[.,!?;:])/);
  let corrected = 0;

  const fixed = words.map(w => {
    const lower = w.toLowerCase().trim();
    if (CORRECTIONS[lower]) {
      corrected++;
      // Preserve capitalization
      const replacement = CORRECTIONS[lower];
      if (w[0] === w[0]?.toUpperCase()) {
        return replacement[0].toUpperCase() + replacement.slice(1);
      }
      return replacement;
    }
    return w;
  });

  if (corrected > 0) {
    logger.debug({ corrected, original: text.slice(0, 100) }, "[autoCorrect] Fixed typos");
  }

  return fixed.join("");
}

/**
 * Resolve pronouns/references using conversation history.
 * If the user says "continue that" or "write more about it", resolve "that"/"it"
 * to the most recent topic from conversation history.
 */
export function resolveReferences(
  text: string,
  history: ConversationTurn[],
): { resolved: string; wasResolved: boolean; resolvedFrom: string | null } {
  const normalized = text.trim().toLowerCase();

  // Check if this is a reference-only message or contains a reference
  const hasReference = REFERENCE_WORDS.some(ref =>
    normalized.includes(ref) && normalized.length < 80
  );

  if (!hasReference || history.length === 0) {
    return { resolved: text, wasResolved: false, resolvedFrom: null };
  }

  // Find the most recent user message that had a topic
  let resolvedFrom: string | null = null;
  for (let i = history.length - 1; i >= 0; i--) {
    const turn = history[i];
    if (turn.role === "user" && turn.content.length > 5) {
      // Skip if this IS the current message
      if (turn.content.trim() === text.trim()) continue;
      resolvedFrom = turn.content;
      break;
    }
  }

  if (!resolvedFrom) {
    return { resolved: text, wasResolved: false, resolvedFrom: null };
  }

  // Simple replacement: "continue that" → "continue [resolvedFrom]"
  // "more about it" → "more about [resolvedFrom]"
  let resolved = text;
  for (const ref of REFERENCE_WORDS) {
    const regex = new RegExp(`\\b${ref}\\b`, "i");
    if (regex.test(resolved) && resolvedFrom) {
      resolved = resolved.replace(regex, `"${resolvedFrom.slice(0, 100)}"`);
      break;
    }
  }

  return { resolved, wasResolved: resolved !== text, resolvedFrom };
}

/**
 * Normalize input — fix spacing, trim, basic cleanup.
 */
export function normalizeInput(text: string): string {
  return text
    .replace(/\s+/g, " ")  // collapse multiple spaces
    .replace(/\n{3,}/g, "\n\n")  // collapse multiple newlines
    .trim();
}

/**
 * Full pre-processing pipeline:
 * 1. Normalize
 * 2. Auto-correct typos
 * 3. Resolve references
 * Returns the cleaned text ready for intent classification.
 */
export function preprocessInput(
  text: string,
  history?: ConversationTurn[],
): { text: string; corrections: number; references: boolean } {
  let cleaned = normalizeInput(text);
  cleaned = autoCorrectText(cleaned);

  let references = false;
  if (history && history.length > 0) {
    const result = resolveReferences(cleaned, history);
    if (result.wasResolved) {
      cleaned = result.resolved;
      references = true;
    }
  }

  return { text: cleaned, corrections: 0, references };
}
