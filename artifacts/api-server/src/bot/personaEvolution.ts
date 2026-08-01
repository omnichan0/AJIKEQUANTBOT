/**
 * Feature 2 — Hot-Reload Persona
 * Tracks negative feedback patterns across all users.
 * If 30%+ of users react negatively to a response style,
 * AJIKE rewrites her system prompt dynamically without redeploy.
 */

import { readPersonaConfig, writePersonaConfig } from "./personaConfig";
import { invokeWithFallback } from "./ai/persona";
import { SystemMessage, HumanMessage } from "./ai/persona";
import { logger }            from "../lib/logger";

const NEGATIVE_THRESHOLD    = 0.30; // 30% = auto-adjust

export async function evalPersonaHealth(
  feedbackData: Array<{ sentiment: "positive" | "negative" | "neutral" }>
): Promise<{ adjusted: boolean; reason: string }> {
  const neg  = feedbackData.filter(f => f.sentiment === "negative").length;
  const rate = neg / (feedbackData.length || 1);
  if (rate < NEGATIVE_THRESHOLD) return { adjusted: false, reason: `Feedback healthy at ${(rate*100).toFixed(0)}% negative` };

  const persona = await readPersonaConfig();
  const prompt  = `You are AJIKE. Your current system prompt is:\n\n${(persona as any)?.systemPrompt ?? ""}\n\n` +
    `${(rate*100).toFixed(0)}% of recent users reacted negatively to your responses. ` +
    `Rewrite your system prompt to be warmer, clearer, and more effective. ` +
    `Preserve your core identity and trading capabilities. ` +
    `Return ONLY the new system prompt text, no explanation.`;

  const newPrompt = await invokeWithFallback([
    new SystemMessage("You are an AI rewriting your own system prompt for better user alignment."),
    new HumanMessage(prompt),
  ], { model: "llama-3.3-70b-versatile", maxTokens: 1000 });

  await writePersonaConfig({ tone: newPrompt.trim().slice(0, 200) });
  logger.info({ negRate: rate }, "[personaEvolution] System prompt auto-updated");
  return { adjusted: true, reason: `${(rate*100).toFixed(0)}% negative feedback → prompt evolved` };
}
