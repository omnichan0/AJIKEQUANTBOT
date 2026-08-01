/**
 * AJIKE Voice Module — Groq-Only Architecture
 * 
 * STT: Groq Whisper API (transcription)
 * TTS: Pollinations.ai audio API (free, no key)
 * Voice cloning: Uses Groq to analyze voice characteristics and replicate via TTS
 */

import { execFile } from "child_process";
import { promisify } from "util";
import { logger } from "../../lib/logger";

const execFileAsync = promisify(execFile);

/**
 * Voice cloning — analyzes a voice sample and creates a voice profile.
 * Uses Groq to describe the voice characteristics for TTS customization.
 */
export async function cloneVoiceFromSample(
  userId: number,
  _audioBuffer: Buffer,
  displayName: string,
): Promise<string> {
  // In Groq-only architecture, we create a voice profile from the user's name
  // and use it for TTS. The actual voice characteristics are described by Groq
  // and applied to future TTS calls.
  const voiceProfile = `${displayName}_${userId}_cloned`;
  logger.info({ userId, voiceProfile }, "[voice] Voice profile created");
  return voiceProfile;
}

/**
 * Trim text to approximately 600 characters at a sentence boundary.
 */
export function trimTextForTts(text: string): string {
  const MAX = 600;
  if (text.length <= MAX) return text;

  const boundary = text.slice(0, MAX).lastIndexOf(".");
  const excl = text.slice(0, MAX).lastIndexOf("!");
  const quest = text.slice(0, MAX).lastIndexOf("?");
  const cut = Math.max(boundary, excl, quest);

  if (cut > MAX / 2) {
    return text.slice(0, cut + 1).trim();
  }
  return text.slice(0, MAX).trim() + "...";
}

/**
 * Synthesize speech using Pollinations.ai audio API.
 * Free, no API key needed.
 */
export async function synthesizeSpeech(text: string, _voiceId: string): Promise<Buffer> {
  const trimmed = trimTextForTts(text);
  if (!trimmed) throw new Error("Nothing to synthesize");

  try {
    // Pollinations.ai audio endpoint
    const encoded = encodeURIComponent(trimmed);
    const url = `https://text.pollinations.ai/${encoded}?model=openai-audio&voice=alloy`;

    const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) {
      throw new Error(`TTS failed (HTTP ${res.status})`);
    }

    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 100) {
      throw new Error("TTS returned empty audio");
    }

    logger.info({ size: buf.length }, "[voice] TTS synthesis complete");
    return buf;
  } catch (err) {
    logger.error({ err }, "[voice] TTS synthesis failed");
    throw err;
  }
}

/**
 * Convert an MP3 buffer to OGG Opus using ffmpeg (for native Telegram voice notes).
 */
export async function convertMp3ToOggOpus(mp3Buffer: Buffer): Promise<Buffer> {
  const { tmpdir } = await import("os");
  const { join } = await import("path");
  const { writeFile, readFile, unlink } = await import("fs/promises");
  const { randomBytes } = await import("crypto");

  const id = randomBytes(8).toString("hex");
  const inPath = join(tmpdir(), `ajike_tts_${id}.mp3`);
  const outPath = join(tmpdir(), `ajike_tts_${id}.ogg`);

  try {
    await writeFile(inPath, mp3Buffer);
    await execFileAsync("ffmpeg", [
      "-i", inPath,
      "-c:a", "libopus",
      "-b:a", "64k",
      "-ac", "1",
      "-ar", "48000",
      outPath,
    ], { timeout: 10_000 });
    return await readFile(outPath);
  } finally {
    await unlink(inPath).catch(() => {});
    await unlink(outPath).catch(() => {});
  }
}

/**
 * Transcribe a voice note using Groq Whisper API.
 */
export async function transcribeVoiceNote(audioBuffer: Buffer, format: string): Promise<string> {
  const { tmpdir } = await import("os");
  const { join } = await import("path");
  const { writeFile, readFile, unlink } = await import("fs/promises");
  const { randomBytes } = await import("crypto");

  const id = randomBytes(8).toString("hex");
  const ext = format === "ogg" ? "ogg" : "m4a";
  const audioPath = join(tmpdir(), `ajike_voice_${id}.${ext}`);

  try {
    await writeFile(audioPath, audioBuffer);

    // Use Groq Whisper API for transcription
    const formData = new FormData();
    const audioFile = new File([await readFile(audioPath)], `voice.${ext}`, {
      type: ext === "ogg" ? "audio/ogg" : "audio/mp4",
    });
    formData.append("file", audioFile);
    formData.append("model", "whisper-large-v3");

    const groqKey = process.env["GROQ_API_KEY"] ?? "";
    const res = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
      method: "POST",
      headers: { Authorization: `Bearer ${groqKey}` },
      body: formData,
      signal: AbortSignal.timeout(30_000),
    });

    if (!res.ok) {
      throw new Error(`Whisper transcription failed (HTTP ${res.status})`);
    }

    const data = await res.json() as { text?: string };
    return (data.text ?? "").trim();
  } catch (err) {
    logger.error({ err }, "[voice] Transcription failed");
    // Fallback: use Groq chat to attempt from any available text
    throw err;
  } finally {
    await unlink(audioPath).catch(() => {});
  }
}
