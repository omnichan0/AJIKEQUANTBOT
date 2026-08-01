/**
 * AJIKE Media Module — Image Generation & Media Capabilities
 * 
 * Image generation uses Pollinations.ai — free, no API key, no auth.
 * Generates real images from text prompts and returns base64 for Telegram.
 */

export interface ImageGenResult {
  ok: boolean;
  imageBase64?: string;
  mimeType?: string;
  message: string;
}

/**
 * Generate an image from a text prompt using Pollinations.ai
 * Free, no API key, returns actual image bytes.
 */
export async function generateAjikeImage(prompt: string): Promise<ImageGenResult> {
  if (!prompt.trim()) {
    return { ok: false, message: "Give me something to draw — e.g. /image a bull and bear fighting over a candlestick chart" };
  }

  try {
    // Pollinations.ai — free image generation, no key needed
    const encoded = encodeURIComponent(prompt.trim());
    const url = `https://image.pollinations.ai/prompt/${encoded}?width=1024&height=1024&nologo=true&model=flux`;

    const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
    if (!res.ok) {
      return { ok: false, message: `Image generation failed (HTTP ${res.status}). Try again in a moment.` };
    }

    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 1000) {
      return { ok: false, message: "The image came back too small — the service might be busy. Try again." };
    }

    const imageBase64 = buf.toString("base64");
    return { ok: true, imageBase64, mimeType: "image/jpeg", message: "ok" };
  } catch (err: any) {
    const msg = err?.name === "TimeoutError" || err?.name === "AbortError"
      ? "Image generation timed out — try a shorter prompt."
      : `Image generation hit an error: ${err?.message ?? "unknown"}`;
    return { ok: false, message: msg };
  }
}

/**
 * Honest media capability note for users.
 */
export function mediaCapabilityNote(): string {
  return (
    "Here's what I can do right now:\n\n" +
    "IMAGES: /image <prompt> — generates real images from text (Pollinations.ai, no key needed)\n" +
    "IMAGE EDITING: /edit <description> — modify an existing image via AI re-generation\n" +
    "VIDEO: /video <topic> — full video production package (script, storyboard, shot list, voice-over, production notes)\n" +
    "VOICE: Send me a voice note and I'll clone your voice. /voice_off to stop, /voice_on to resume.\n" +
    "DOCUMENTS: Send me PDFs, text files, code files, CSVs, JSON, markdown — I'll read and work with them.\n" +
    "WRITING: /write <topic> — essays, screenplays, stories, business plans, poems, scripts, anything long-form\n" +
    "MULTI-TASK: Ask for multiple things at once — I'll break it into steps and deliver a unified result.\n\n" +
    "Not available yet: lip-sync, face-swap, actual video rendering. Those need heavier infrastructure."
  );
}
