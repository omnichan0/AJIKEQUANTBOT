/**
 * AJIKE IMAGE EDITOR
 * 
 * While we can't do pixel-level editing (no OpenCV/Photoshop API),
 * we CAN do AI-driven image transformation:
 * 
 * 1. Style transfer: "make this look like a watercolor"
 * 2. Composition edit: "add a sunset background"
 * 3. Color/mood shift: "make it darker and more dramatic"
 * 4. Content modification: "replace the person with a robot"
 * 5. Format conversion: resize, crop descriptions
 * 
 * This works by taking the original image description + edit instructions
 * and generating a new image that incorporates the changes.
 */

import { generateAjikeImage } from "./media";
import { groqChat } from "./groqQueue";
import { logger } from "../../lib/logger";

export interface EditResult {
  ok: boolean;
  imageBase64?: string;
  message: string;
  editDescription: string;
}

export async function editImage(
  originalPrompt: string,
  editInstructions: string,
): Promise<EditResult> {
  // Use Groq to synthesize the edit into a new image prompt
  const synthPrompt = `Original image: "${originalPrompt}"
Requested edit: "${editInstructions}"

Synthesize these into a single, detailed image generation prompt that produces the edited version.
Be specific about: subject, style, lighting, composition, mood, colors.
Output ONLY the prompt, no explanation.`;

  let combinedPrompt: string;
  try {
    const raw = await groqChat(
      [
        { role: "system", content: "You are AJIKE's image edit synthesizer. Combine an original image description with edit instructions into one detailed prompt." },
        { role: "user", content: synthPrompt },
      ],
      { maxTokens: 200, priority: 1 },
    );
    combinedPrompt = (raw ?? originalPrompt + " " + editInstructions).trim();
  } catch {
    combinedPrompt = `${originalPrompt}. ${editInstructions}`;
  }

  // Generate the edited image
  const result = await generateAjikeImage(combinedPrompt);
  
  if (result.ok && result.imageBase64) {
    logger.info({ editInstructions: editInstructions.slice(0, 50) }, "[imageEditor] Edit successful");
    return {
      ok: true,
      imageBase64: result.imageBase64,
      message: "Edited image ready",
      editDescription: combinedPrompt,
    };
  }

  return {
    ok: false,
    message: result.message,
    editDescription: combinedPrompt,
  };
}

/**
 * Batch edit: apply multiple edits in sequence
 */
export async function batchEdit(
  originalPrompt: string,
  edits: string[],
): Promise<EditResult[]> {
  let currentPrompt = originalPrompt;
  const results: EditResult[] = [];
  
  for (const edit of edits) {
    const result = await editImage(currentPrompt, edit);
    results.push(result);
    if (result.ok) {
      currentPrompt = result.editDescription;
    }
  }
  
  return results;
}
