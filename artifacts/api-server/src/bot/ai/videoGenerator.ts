/**
 * AJIKE VIDEO STORY GENERATOR
 * 
 * Full video pipeline: script → storyboard → shot list → image frames → production notes.
 * 
 * Since we can't render actual video (no ffmpeg in this architecture),
 * we produce a complete video PRODUCTION PACKAGE:
 * 
 * 1. Full script (scene-by-scene with dialogue/narration)
 * 2. Storyboard (image prompts for each scene — user generates with /image)
 * 3. Shot list (camera angles, duration, transitions)
 * 4. Music/ambient sound direction
 * 5. Voice-over script
 * 6. Production notes (budget, locations, props)
 * 
 * This is what real video producers use — a complete pre-production package.
 */

import { groqChat } from "./groqQueue";
import { generateAjikeImage } from "./media";
import { logger } from "../../lib/logger";

export interface VideoScene {
  sceneNumber: number;
  title: string;
  duration: string;        // e.g. "0:15-0:30"
  description: string;     // visual description
  narration: string;       // voice-over text
  dialogue: string;        // character dialogue (if any)
  cameraAngle: string;     // camera direction
  transition: string;      // transition to next scene
  imagePrompt: string;     // prompt for generating storyboard frame
  musicCue: string;        // music/sound direction
}

export interface VideoPackage {
  title: string;
  concept: string;
  totalDuration: string;
  format: "youtube_short" | "youtube_long" | "tiktok" | "instagram_reel" | "explainer" | "documentary" | "ad";
  scenes: VideoScene[];
  voiceOverScript: string;
  storyboardImages: string[];  // base64 images (generated for key scenes)
  productionNotes: string;
  callToAction: string;
}

export async function generateVideoPackage(
  topic: string,
  format: VideoPackage["format"] = "youtube_long",
): Promise<VideoPackage> {
  logger.info({ topic, format }, "[videoGen] Starting video package generation");

  // Step 1: Generate the full script with scene breakdown
  const scriptPrompt = `Create a complete video production package for: "${topic}"
Format: ${format}
${format === "tiktok" || format === "youtube_short" ? "Duration: 60 seconds" : ""}
${format === "instagram_reel" ? "Duration: 30 seconds" : ""}
${format === "explainer" ? "Duration: 2-3 minutes" : ""}
${format === "youtube_long" ? "Duration: 8-15 minutes" : ""}
${format === "documentary" ? "Duration: 10-20 minutes" : ""}
${format === "ad" ? "Duration: 30 or 60 seconds" : ""}

Break it into scenes. For EACH scene provide:
- sceneNumber, title, duration range, visual description, narration text, dialogue (if any),
- camera angle, transition to next, music/sound cue, and an image generation prompt for the storyboard frame.

Respond with ONLY raw JSON, no markdown:
{
  "title": "video title",
  "concept": "one sentence concept",
  "totalDuration": "estimated total",
  "voiceOverScript": "full voice-over script combined",
  "callToAction": "final CTA",
  "scenes": [
    {"sceneNumber": 1, "title": "...", "duration": "0:00-0:15", "description": "...", "narration": "...", "dialogue": "", "cameraAngle": "...", "transition": "...", "imagePrompt": "detailed prompt for storyboard frame", "musicCue": "..."}
  ],
  "productionNotes": "budget, locations, props, crew needs"
}`;

  const raw = await groqChat(
    [
      { role: "system", content: "You are AJIKE's video production engine. Create complete, professional video packages. Return JSON only." },
      { role: "user", content: scriptPrompt },
    ],
    { maxTokens: 3000, priority: 1 },
  );

  let parsed: VideoPackage;
  try {
    const cleaned = (raw ?? "").replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
    parsed = JSON.parse(cleaned) as VideoPackage;
    parsed.format = format;
    parsed.storyboardImages = [];
  } catch {
    // Fallback: simple structure
    parsed = {
      title: topic,
      concept: "Video about " + topic,
      totalDuration: format === "tiktok" ? "60s" : "5min",
      format,
      scenes: [{
        sceneNumber: 1,
        title: "Opening",
        duration: "0:00-0:30",
        description: "Opening shot",
        narration: raw ?? "Video about " + topic,
        dialogue: "",
        cameraAngle: "Wide shot",
        transition: "Cut",
        imagePrompt: `cinematic opening shot: ${topic}`,
        musicCue: "Ambient intro",
      }],
      voiceOverScript: raw ?? "",
      storyboardImages: [],
      productionNotes: "Generated as fallback",
      callToAction: "",
    };
  }

  // Step 2: Generate storyboard images for first 3 key scenes
  const keyScenes = parsed.scenes.slice(0, 3);
  for (const scene of keyScenes) {
    if (scene.imagePrompt) {
      const imgResult = await generateAjikeImage(scene.imagePrompt);
      if (imgResult.ok && imgResult.imageBase64) {
        parsed.storyboardImages.push(imgResult.imageBase64);
      }
    }
  }

  logger.info({ scenes: parsed.scenes.length, images: parsed.storyboardImages.length }, "[videoGen] Package complete");
  return parsed;
}

export function formatVideoPackage(pkg: VideoPackage): string {
  const sceneLines = pkg.scenes.map(s => {
    const lines = [
      `━━━ SCENE ${s.sceneNumber}: ${s.title} ━━━`,
      `Duration: ${s.duration}`,
      `Visual: ${s.description}`,
    ];
    if (s.narration) lines.push(`Narration: "${s.narration}"`);
    if (s.dialogue) lines.push(`Dialogue: "${s.dialogue}"`);
    lines.push(`Camera: ${s.cameraAngle}`);
    lines.push(`Transition: ${s.transition}`);
    lines.push(`Music: ${s.musicCue}`);
    lines.push(`Storyboard prompt: ${s.imagePrompt}`);
    return lines.join("\n");
  });

  return [
    `AJIKE VIDEO PRODUCTION PACKAGE`,
    `━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`,
    `Title: ${pkg.title}`,
    `Format: ${pkg.format.toUpperCase()}`,
    `Duration: ${pkg.totalDuration}`,
    `Concept: ${pkg.concept}`,
    ``,
    `━━━ VOICE-OVER SCRIPT ━━━`,
    pkg.voiceOverScript,
    ``,
    `━━━ SCENE BREAKDOWN ━━━`,
    sceneLines.join("\n\n"),
    ``,
    `━━━ PRODUCTION NOTES ━━━`,
    pkg.productionNotes,
    pkg.callToAction ? `\n━━━ CALL TO ACTION ━━━\n${pkg.callToAction}` : "",
    ``,
    `${pkg.storyboardImages.length > 0 ? `${pkg.storyboardImages.length} storyboard images generated.` : "Run /image with each scene's storyboard prompt to generate frames."}`,
  ].join("\n");
}
