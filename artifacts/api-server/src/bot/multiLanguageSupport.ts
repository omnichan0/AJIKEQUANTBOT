/**
 * F147 — Multi-Language Support
 * AJIKE detects user language and responds in it.
 * 20 languages supported via Groq translation.
 */
import { groqChat } from "./groqQueue";


const SUPPORTED_LANGS: Record<string, string> = {
  "en":"English","es":"Spanish","fr":"French","de":"German","it":"Italian","pt":"Portuguese","ru":"Russian","zh":"Chinese","ja":"Japanese","ko":"Korean","ar":"Arabic","hi":"Hindi","yo":"Yoruba","ha":"Hausa","ig":"Igbo","sw":"Swahili","tr":"Turkish","nl":"Dutch","pl":"Polish","vi":"Vietnamese"
};

export function detectLanguage(text: string): string {
  // Simple heuristic — full detection via Groq
  if (/[一-鿿]/.test(text)) return "zh";
  if (/[ぁ-ん]/.test(text)) return "ja";
  if (/[가-힣]/.test(text)) return "ko";
  if (/[ا-ي]/.test(text)) return "ar";
  if (/[а-я]/i.test(text)) return "ru";
  return "en";
}

export async function translateToUserLanguage(text: string, targetLang: string): Promise<string> {
  if (targetLang === "en") return text;
  const langName = SUPPORTED_LANGS[targetLang] ?? "English";
  return groqChat([
    { role: "system", content: `Translate the following text to ${langName}. Keep all numbers, prices, and tickers unchanged.` },
    { role: "user", content: text }
  ], { maxTokens: 400, priority: 2 });
}

export function getSupportedLanguages(): string {
  return Object.entries(SUPPORTED_LANGS).map(([code, name]) => `${name} (${code})`).join(", ");
}
