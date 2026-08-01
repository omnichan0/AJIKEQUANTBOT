/**
 * Telegram Bot API helpers for the CF Worker.
 * Uses the Telegram Bot API directly (no grammy needed in Worker — keeps bundle small).
 */

const TG_BASE = "https://api.telegram.org/bot";

async function tgCall(token: string, method: string, body: Record<string, unknown>): Promise<void> {
  try {
    await fetch(`${TG_BASE}${token}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch { /* fire and forget */ }
}

export async function sendMessage(
  token: string,
  chatId: number,
  text: string,
  extra?: Record<string, unknown>,
): Promise<void> {
  // Telegram max message length is 4096 chars — split if needed
  const chunks: string[] = [];
  for (let i = 0; i < text.length; i += 4096) chunks.push(text.slice(i, i + 4096));
  for (const chunk of chunks) {
    await tgCall(token, "sendMessage", { chat_id: chatId, text: chunk, parse_mode: "Markdown", ...extra });
  }
}

export async function sendChatAction(token: string, chatId: number, action = "typing"): Promise<void> {
  await tgCall(token, "sendChatAction", { chat_id: chatId, action });
}

export async function answerCallbackQuery(token: string, callbackQueryId: string, text?: string): Promise<void> {
  await tgCall(token, "answerCallbackQuery", { callback_query_id: callbackQueryId, text });
}
