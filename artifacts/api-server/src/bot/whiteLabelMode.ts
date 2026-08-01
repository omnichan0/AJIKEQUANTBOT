/**
 * White-Label Mode (Feature 30)
 * Admin can deploy a second AJIKE instance under a different persona/brand
 * Reads from env vars: WL_BOT_NAME, WL_BOT_TOKEN, WL_PERSONA_FILE
 * Everything else (wallets, Groq, DB) stays identical — just different persona
 */
export function getWhiteLabelConfig() {
  return {
    enabled:     !!process.env["WL_BOT_TOKEN"],
    botName:     process.env["WL_BOT_NAME"]    ?? "AJIKE",
    botToken:    process.env["WL_BOT_TOKEN"]   ?? "",
    personaFile: process.env["WL_PERSONA_FILE"] ?? null,
    primaryColor:process.env["WL_PRIMARY_COLOR"] ?? "#00ff88",
  };
}

export function isWhiteLabel(): boolean {
  return !!process.env["WL_BOT_TOKEN"];
}
