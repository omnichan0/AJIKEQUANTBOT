import crypto from "node:crypto";
import type { Request, Response, NextFunction } from "express";
import { logger } from "../lib/logger";

export interface TelegramWebAppUser {
  id: number;
  username?: string;
  first_name?: string;
}

declare module "express" {
  interface Request {
    telegramUser?: TelegramWebAppUser;
  }
}

function parseInitData(initData: string): { params: URLSearchParams; hash: string } | null {
  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  if (!hash) return null;
  params.delete("hash");
  return { params, hash };
}

export function verifyTelegramInitData(initData: string, botToken: string): TelegramWebAppUser | null {
  const parsed = parseInitData(initData);
  if (!parsed) return null;
  const { params, hash } = parsed;

  const dataCheckString = Array.from(params.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");

  const secretKey = crypto.createHmac("sha256", "WebAppData").update(botToken).digest();
  const computedHash = crypto.createHmac("sha256", secretKey).update(dataCheckString).digest("hex");

  if (computedHash !== hash) return null;

  const authDate = params.get("auth_date");
  if (authDate) {
    const ageSeconds = Date.now() / 1000 - Number(authDate);
    if (ageSeconds > 86400) return null;
  }

  const userRaw = params.get("user");
  if (!userRaw) return null;
  try {
    const user = JSON.parse(userRaw) as TelegramWebAppUser;
    if (!user.id) return null;
    return user;
  } catch {
    return null;
  }
}

export function requireTelegramWebApp(req: Request, res: Response, next: NextFunction): void {
  const botToken = process.env["TELEGRAM_BOT_TOKEN"];
  if (!botToken) {
    logger.error("TELEGRAM_BOT_TOKEN not set — cannot validate Mini App requests");
    res.status(401).json({ error: "Mini App authentication is not configured" });
    return;
  }

  // Accept initData from header (standard) OR query param (required for EventSource/SSE
  // because the browser's EventSource API cannot set custom request headers).
  const initData =
    req.header("X-Telegram-Init-Data") ??
    (typeof req.query["initData"] === "string" ? decodeURIComponent(req.query["initData"] as string) : undefined);

  // ── Dev-mode bypass ────────────────────────────────────────────────────────
  // When NODE_ENV=development and no initData is present, fall back to a mock
  // admin user so the mini app loads in the Replit preview without needing a
  // real Telegram session. This path is completely blocked in production.
  if (!initData && process.env["NODE_ENV"] === "development") {
    const adminId = process.env["TELEGRAM_ADMIN_CHAT_ID"];
    if (adminId) {
      req.telegramUser = {
        id: Number(adminId),
        username: "dev_preview",
        first_name: "Dev",
      };
      logger.warn({ path: req.path }, "[TelegramAuth] Dev-mode bypass — using admin identity");
      next();
      return;
    }
  }

  if (!initData) {
    res.status(401).json({ error: "Missing Telegram init data" });
    return;
  }

  const user = verifyTelegramInitData(initData, botToken);
  if (!user) {
    res.status(401).json({ error: "Invalid Telegram init data" });
    return;
  }

  req.telegramUser = user;
  next();
}

export function getTelegramUserFromReq(req: import("express").Request): number | null {
  return (req as any).telegramUser?.id ?? null;
}
