export interface Env {
  // CF Workers AI binding
  AI: Ai;
  // KV for emergency queue + session state
  KV: KVNamespace;
  // Secrets (set via wrangler secret put)
  TELEGRAM_BOT_TOKEN: string;
  BOT_BACKEND_URL: string;           // e.g. https://your-tunnel.your-domain.com
  AJIKE_EMERGENCY_KEY: string;       // shared secret for worker→backend auth
  // Vars (from wrangler.toml)
  BACKEND_TIMEOUT_MS: string;
  EMERGENCY_MODEL: string;
}

export interface TelegramUpdate {
  update_id: number;
  message?: TelegramMessage;
  callback_query?: { id: string; from: TelegramUser; message?: TelegramMessage; data?: string };
  edited_message?: TelegramMessage;
  channel_post?: TelegramMessage;
}

export interface TelegramMessage {
  message_id: number;
  from?: TelegramUser;
  chat: { id: number; type: string; first_name?: string; username?: string };
  date: number;
  text?: string;
  caption?: string;
  photo?: unknown[];
  document?: unknown;
  voice?: unknown;
}

export interface TelegramUser {
  id: number;
  is_bot: boolean;
  first_name: string;
  username?: string;
  language_code?: string;
}

export interface AiMessage {
  role: "system" | "user" | "assistant";
  content: string;
}
