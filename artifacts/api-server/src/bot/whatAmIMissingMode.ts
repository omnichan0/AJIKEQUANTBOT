/** F119-WhatAmIMissing */
import { groqChat } from "./groqQueue";
export const MODULE = "F119-WhatAmIMissing";
export async function run(input: string, context: string = ""): Promise<string> {
  return groqChat([
    { role: "system", content: "You are AJIKE's F119-WhatAmIMissing module. Be concise, specific, and actionable. Max 5 sentences." },
    { role: "user",   content: input + (context ? "\nContext: " + context : "") }
  ], { maxTokens: 900, priority: 2 }).then(r => "*F119-WhatAmIMissing*\n\n" + r).catch(() => "*F119-WhatAmIMissing*\n\nUnavailable — try again shortly.");
}
