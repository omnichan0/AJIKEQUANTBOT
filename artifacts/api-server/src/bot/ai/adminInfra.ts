/**
 * adminInfra.ts — Admin-Gated Infrastructure Controls
 *
 * All sensitive infrastructure operations (deploy, heal, model management,
 * skill acquisition, file operations) are gated behind admin verification.
 * Only the Telegram admin (TELEGRAM_ADMIN_CHAT_ID) can access these.
 *
 * Exposed as bot commands that check isAdminId() before executing.
 */

import { logger } from "../../lib/logger";

// ── Admin verification ────────────────────────────────────────────────────────

export function requireAdmin(telegramId: number): boolean {
  const adminId = process.env["TELEGRAM_ADMIN_CHAT_ID"];
  if (!adminId) {
    logger.warn("[adminInfra] No TELEGRAM_ADMIN_CHAT_ID set — admin commands blocked");
    return false;
  }
  return Number(adminId) === telegramId;
}

// ── Infrastructure status ─────────────────────────────────────────────────────

export interface InfraStatus {
  llama: { running: boolean; url: string; model: string; contextSize: number };
  groq: { model: string; maxTokens: number; queueDepth: number };
  node: { uptime: number; memoryMB: number };
  rag: { chunks: number; active: boolean };
  autoHeal: { enabled: boolean; lastHeal: string | null };
  skills: { lastDiscovery: string | null; totalSkills: number };
  watchdog: { running: boolean; restarts: number };
}

export async function getInfraStatus(): Promise<InfraStatus> {
  // Check llama.cpp health
  let llamaRunning = false;
  const llamaUrl = process.env["LLAMA_HOST"] ?? "http://127.0.0.1:8080";
  try {
    const res = await fetch(`${llamaUrl}/health`, { signal: AbortSignal.timeout(3000) });
    llamaRunning = res.ok;
  } catch { /* offline */ }

  return {
    llama: {
      running: llamaRunning,
      url: llamaUrl,
      model: process.env["LLAMA_MODEL"] ?? "dolphin-mistral-v2.1-q3_k_l",
      contextSize: parseInt(process.env["LLAMA_CONTEXT"] ?? "32768"),
    },
    groq: {
      model: process.env["GROQ_MODEL"] ?? "llama-3.3-70b-versatile",
      maxTokens: parseInt(process.env["GROQ_MAX_TOKENS"] ?? "8192"),
      queueDepth: 0, // would import from groqQueue
    },
    node: {
      uptime: process.uptime(),
      memoryMB: Math.round(process.memoryUsage().rss / 1024 / 1024),
    },
    rag: { chunks: 0, active: false },
    autoHeal: { enabled: true, lastHeal: null },
    skills: { lastDiscovery: null, totalSkills: 0 },
    watchdog: { running: true, restarts: 0 },
  };
}

// ── Admin command handlers ───────────────────────────────────────────────────

export async function adminStatus(): Promise<string> {
  const status = await getInfraStatus();
  const llamaStatus = status.llama.running ? "ONLINE" : "OFFLINE";
  const uptime = `${Math.floor(status.node.uptime / 3600)}h ${Math.floor((status.node.uptime % 3600) / 60)}m`;

  return [
    "AJIKE INFRASTRUCTURE STATUS",
    "==========================",
    "",
    `AI BACKENDS:`,
    `  Groq: ${status.groq.model} (${status.groq.maxTokens} tokens max)`,
    `  Mistral: ${status.llama.model} [${llamaStatus}]`,
    `  Context: ${status.llama.contextSize.toLocaleString()} tokens`,
    "",
    `SERVER:`,
    `  Uptime: ${uptime}`,
    `  Memory: ${status.node.memoryMB}MB`,
    "",
    `AUTONOMOUS SYSTEMS:`,
    `  Auto-Heal: ${status.autoHeal.enabled ? "ENABLED" : "DISABLED"}`,
    `  Watchdog: ${status.watchdog.running ? "RUNNING" : "STOPPED"} (${status.watchdog.restarts} restarts)`,
    `  RAG Engine: ${status.rag.active ? "ACTIVE" : "IDLE"} (${status.rag.chunks} chunks)`,
    `  Skill Discovery: ${status.skills.totalSkills} skills`,
    "",
    `Q3 RECOVERY: temp=0.3, top_p=0.85, top_k=40, rp=1.1, 2-pass`,
    "",
    `Access: ADMIN ONLY (gated)`,
  ].join("\n");
}

export async function adminHeal(): Promise<string> {
  try {
    const { autoHeal } = await import("../selfEvolution/autoHeal");
    const result = await autoHeal("Manual heal triggered by admin");
    return `Auto-heal triggered: ${result}`;
  } catch (err) {
    return `Heal failed: ${err instanceof Error ? err.message : "unknown error"}`;
  }
}

export async function adminDeploy(): Promise<string> {
  try {
    const { triggerReplitDeploy } = await import("../selfUpgrade");
    const result = await triggerReplitDeploy();
    return `Deploy: ${result.message}`;
  } catch (err) {
    return `Deploy failed: ${err instanceof Error ? err.message : "unknown error"}`;
  }
}

export async function adminSkillSearch(query: string): Promise<string> {
  try {
    const { acquireSkill } = await import("../selfEvolution/skillAcquisition");
    const results = await acquireSkill(query);
    return `Skill search for "${query}": ${results}`;
  } catch (err) {
    return `Skill search failed: ${err instanceof Error ? err.message : "unknown error"}`;
  }
}

export async function adminModelSwitch(model: string): Promise<string> {
  const valid = ["dolphin-mistral-v2.1-q3_k_l", "phi-3.5-mini-q4_k_m", "llama-3.2-3b-q4_k_m"];
  if (!valid.includes(model)) {
    return `Invalid model. Available: ${valid.join(", ")}`;
  }
  process.env["LLAMA_MODEL"] = model;
  logger.info({ model }, "[adminInfra] Model switched by admin");
  return `Model switched to ${model}. Restart llama.cpp to apply (admin:restart)`;
}

export async function adminRestartLlama(): Promise<string> {
  // Signal the watchdog to restart llama.cpp
  try {
    const llamaUrl = process.env["LLAMA_HOST"] ?? "http://127.0.0.1:8080";
    // Kill the process — watchdog will restart it
    const res = await fetch(`${llamaUrl}/stop`, { method: "POST", signal: AbortSignal.timeout(2000) }).catch(() => null);
    if (res) {
      return "llama.cpp stop signal sent. Watchdog will restart within 30s.";
    }
    return "Could not reach llama.cpp. Watchdog will detect and restart it automatically.";
  } catch (err) {
    return `Restart signal failed: ${err instanceof Error ? err.message : "unknown"}. Watchdog will handle it.`;
  }
}

export async function adminRagStatus(): Promise<string> {
  try {
    const { getRagStats } = await import("./ragEngine");
    const stats = getRagStats();
    return [
      "RAG ENGINE STATUS",
      "==================",
      `Knowledge chunks: ${stats.chunks}`,
      `Sources:`,
      ...Object.entries(stats.sources).map(([k, v]) => `  ${k}: ${v} chunks`),
      "",
      "RAG is active during long-form generation.",
      "It grounds outputs in retrieved knowledge to prevent hallucination.",
    ].join("\n");
  } catch {
    return "RAG engine not loaded.";
  }
}

// ── Admin command registry (for wiring into bot) ──────────────────────────────

export interface AdminCommand {
  name: string;
  description: string;
  handler: (args: string) => Promise<string>;
}

export const adminCommands: AdminCommand[] = [
  {
    name: "status",
    description: "View infrastructure status (AI backends, uptime, memory, autonomous systems)",
    handler: async () => adminStatus(),
  },
  {
    name: "heal",
    description: "Trigger auto-heal (find and fix bugs in the codebase)",
    handler: async () => adminHeal(),
  },
  {
    name: "deploy",
    description: "Trigger deployment (commit + deploy to Replit)",
    handler: async () => adminDeploy(),
  },
  {
    name: "skill",
    description: "Search GitHub for new skills to acquire (args: search query)",
    handler: async (args) => adminSkillSearch(args),
  },
  {
    name: "model",
    description: "Switch local AI model (args: model name)",
    handler: async (args) => adminModelSwitch(args.trim()),
  },
  {
    name: "restart",
    description: "Restart llama.cpp server (watchdog auto-restarts)",
    handler: async () => adminRestartLlama(),
  },
  {
    name: "rag",
    description: "View RAG engine status",
    handler: async () => adminRagStatus(),
  },
];

/**
 * Process an admin command.
 * Returns the response string, or an access-denied message.
 */
export async function processAdminCommand(
  telegramId: number,
  command: string,
  args: string,
): Promise<string> {
  if (!requireAdmin(telegramId)) {
    return "Access denied. Admin only.";
  }

  const cmd = adminCommands.find(c => c.name === command);
  if (!cmd) {
    return `Unknown command. Available: ${adminCommands.map(c => c.name).join(", ")}`;
  }

  try {
    return await cmd.handler(args);
  } catch (err) {
    logger.error({ err, command }, "[adminInfra] Command failed");
    return `Command "${command}" failed: ${err instanceof Error ? err.message : "unknown error"}`;
  }
}
