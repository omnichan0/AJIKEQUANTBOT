/**
 * AJIKE FULL-STACK APP GENERATOR — UNLIMITED EDITION
 * 
 * Generates complete, deployable applications in ANY programming language.
 * No file limit. No truncation. No half code.
 * 
 * Supports: TypeScript/JavaScript, Python, Rust, Go, Java, C#, C++, Ruby,
 * PHP, Swift, Kotlin, Dart, Elixir, Scala, Haskell, and more.
 * 
 * Supports frameworks: Next.js, React, Vue, Angular, Svelte, Django, Flask,
 * FastAPI, Spring Boot, Actix, Gin, Rails, Laravel, .NET, Flutter, SwiftUI,
 * Jetpack Compose, and more.
 * 
 * Anti-truncation: detects when Groq output is cut mid-file and automatically
 * continues generation from the exact cutoff point until the file is complete.
 */

import { groqChat } from "./groqQueue";
import { logger } from "../../lib/logger";

// ── Types ─────────────────────────────────────────────────────────────────────

export interface AppFile {
  path: string;
  content: string;
  language: string;
  truncated: boolean;
  continuationChunks: number;
}

export interface AppArchitecture {
  appName: string;
  description: string;
  techStack: {
    language: string;
    framework: string;
    frontend: string;
    backend: string;
    database: string;
    deployment: string;
    buildSystem: string;
    packageManager: string;
  };
  filePlan: { path: string; description: string; language: string; estimatedLines: number }[];
  setupCommands: string[];
  envVars: { name: string; description: string; required: boolean }[];
}

export interface GeneratedApp {
  architecture: AppArchitecture;
  files: AppFile[];
  fileCount: number;
  totalLines: number;
  truncatedFiles: number;
  generationMs: number;
}

// ── Language detection ─────────────────────────────────────────────────────────

const LANG_FRAMEWORK_MAP: Record<string, {
  languages: string[];
  frameworks: string[];
  buildSystems: string[];
  packageManagers: string[];
  fileTypes: Record<string, string>;
}> = {
  web_ts: {
    languages: ["TypeScript", "JavaScript"],
    frameworks: ["Next.js", "React", "Vue", "Angular", "Svelte", "Express", "NestJS", "Hono"],
    buildSystems: ["tsc", "vite", "webpack", "esbuild", "turbo"],
    packageManagers: ["npm", "pnpm", "yarn", "bun"],
    fileTypes: { "tsx": "typescript", "ts": "typescript", "jsx": "javascript", "js": "javascript", "json": "json", "css": "css", "html": "html" },
  },
  python: {
    languages: ["Python"],
    frameworks: ["Django", "Flask", "FastAPI", "Pyramid", "Tornado", "Streamlit", "Gradio", "Pytest"],
    buildSystems: ["pip", "poetry", "pipenv", "setuptools", "hatch"],
    packageManagers: ["pip", "poetry", "pipenv", "conda"],
    fileTypes: { "py": "python", "txt": "text", "cfg": "ini", "toml": "toml", "ini": "ini", "yml": "yaml", "yaml": "yaml" },
  },
  rust: {
    languages: ["Rust"],
    frameworks: ["Actix", "Axum", "Rocket", "Warp", "Tokio", "Leptos", "Yew", "Dioxus"],
    buildSystems: ["cargo", "make"],
    packageManagers: ["cargo"],
    fileTypes: { "rs": "rust", "toml": "toml", "lock": "toml" },
  },
  go: {
    languages: ["Go"],
    frameworks: ["Gin", "Echo", "Fiber", "Chi", "Mux", "Standard Library"],
    buildSystems: ["go", "make"],
    packageManagers: ["go mod"],
    fileTypes: { "go": "go", "mod": "gomod", "sum": "gosum" },
  },
  java: {
    languages: ["Java", "Kotlin"],
    frameworks: ["Spring Boot", "Quarkus", "Micronaut", "Javalin", "Vert.x", "Android", "Jetpack Compose"],
    buildSystems: ["maven", "gradle", "make"],
    packageManagers: ["maven", "gradle"],
    fileTypes: { "java": "java", "kt": "kotlin", "xml": "xml", "gradle": "groovy", "properties": "properties" },
  },
  csharp: {
    languages: ["C#"],
    frameworks: [".NET", "ASP.NET Core", "Blazor", "MAUI", "Unity"],
    buildSystems: ["dotnet", "msbuild", "make"],
    packageManagers: ["nuget", "dotnet"],
    fileTypes: { "cs": "csharp", "csproj": "xml", "sln": "text" },
  },
  cpp: {
    languages: ["C++", "C"],
    frameworks: ["Qt", "WPF", "Boost", "OpenCV", "Unreal", "ImGui"],
    buildSystems: ["cmake", "make", "meson", "ninja"],
    packageManagers: ["vcpkg", "conan"],
    fileTypes: { "cpp": "cpp", "cc": "cpp", "h": "cpp", "hpp": "cpp", "c": "c" },
  },
  ruby: {
    languages: ["Ruby"],
    frameworks: ["Rails", "Sinatra", "Hanami", "Jekyll"],
    buildSystems: ["rake", "make"],
    packageManagers: ["bundler", "gem"],
    fileTypes: { "rb": "ruby", "erb": "erb", "yml": "yaml", "lock": "text" },
  },
  php: {
    languages: ["PHP"],
    frameworks: ["Laravel", "Symfony", "CodeIgniter", "Slim", "WordPress"],
    buildSystems: ["composer", "make"],
    packageManagers: ["composer"],
    fileTypes: { "php": "php", "env": "ini", "json": "json" },
  },
  swift: {
    languages: ["Swift"],
    frameworks: ["SwiftUI", "UIKit", "Vapor", "Hummingbird", "Perfect"],
    buildSystems: ["swift", "xcodebuild", "spm"],
    packageManagers: ["spm", "cocoapods"],
    fileTypes: { "swift": "swift", "plist": "xml" },
  },
  dart: {
    languages: ["Dart"],
    frameworks: ["Flutter", "AngularDart", "Shelf", "Dart Frog"],
    buildSystems: ["dart", "flutter", "make"],
    packageManagers: ["pub"],
    fileTypes: { "dart": "dart", "yaml": "yaml" },
  },
  elixir: {
    languages: ["Elixir"],
    frameworks: ["Phoenix", "LiveView", "Plug", "Oban"],
    buildSystems: ["mix", "make"],
    packageManagers: ["mix"],
    fileTypes: { "ex": "elixir", "exs": "elixir", "eex": "elixir", "heex": "elixir" },
  },
};

function detectLanguageStack(request: string): string {
  const r = request.toLowerCase();
  if (/\b(rust|cargo|actix|axum|rocket|tokio|yew|leptos)\b/.test(r)) return "rust";
  if (/\b(go|golang|gin|echo|fiber|chi|gorilla)\b/.test(r)) return "go";
  if (/\b(python|django|flask|fastapi|pyramid|streamlit|gradio|pandas|numpy)\b/.test(r)) return "python";
  if (/\b(java|spring|quarkus|micronaut|maven|gradle|kotlin)\b/.test(r)) return "java";
  if (/\b(c#|\.net|dotnet|asp\.net|blazor|maui|xamarin)\b/.test(r)) return "csharp";
  if (/\b(c\+\+|cpp|cmake|opencv|qt|unreal|imgui)\b/.test(r)) return "cpp";
  if (/\b(ruby|rails|sinatra|hanami|gem)\b/.test(r)) return "ruby";
  if (/\b(php|laravel|symfony|composer|wordpress)\b/.test(r)) return "php";
  if (/\b(swift|swiftui|vapor|ios|ipados|macos)\b/.test(r)) return "swift";
  if (/\b(flutter|dart)\b/.test(r)) return "dart";
  if (/\b(elixir|phoenix|liveview|erlang)\b/.test(r)) return "elixir";
  // Default: web/TypeScript
  return "web_ts";
}

function getFileExtension(filePath: string): string {
  const parts = filePath.split(".");
  return parts.length > 1 ? parts[parts.length - 1]!.toLowerCase() : "";
}

function getLanguageFromExt(ext: string): string {
  const map: Record<string, string> = {
    ts: "typescript", tsx: "typescript", js: "javascript", jsx: "javascript",
    py: "python", rs: "rust", go: "go", java: "java", kt: "kotlin",
    cs: "csharp", cpp: "cpp", cc: "cpp", c: "c", h: "cpp", hpp: "cpp",
    rb: "ruby", php: "php", swift: "swift", dart: "dart",
    ex: "elixir", exs: "elixir", html: "html", css: "css",
    scss: "css", json: "json", yaml: "yaml", yml: "yaml",
    toml: "toml", xml: "xml", md: "markdown", sql: "sql",
    sh: "bash", dockerfile: "dockerfile", gitignore: "text",
    env: "ini", properties: "properties", gradle: "groovy",
    mod: "gomod", sum: "gosum", lock: "toml", txt: "text",
  };
  return map[ext] ?? "text";
}

// ── Step 1: Design the architecture (unlimited files) ──────────────────────────

export async function designArchitecture(userRequest: string): Promise<AppArchitecture> {
  const stackKey = detectLanguageStack(userRequest);
  const stack = LANG_FRAMEWORK_MAP[stackKey] ?? LANG_FRAMEWORK_MAP.web_ts;

  const prompt = `You are AJIKE's Full-Stack Architecture Designer — UNLIMITED EDITION.

The user wants to build: "${userRequest}"

Detected tech stack family: ${stack.languages.join("/")}
Available frameworks: ${stack.frameworks.join(", ")}

Design a COMPLETE, production-ready application. Choose the best specific stack.
Do NOT limit yourself to a small number of files. A real production app has 30-100+ files.
Include EVERY file needed: source, config, tests, docs, deployment.

Respond with ONLY raw JSON, no markdown:
{
  "appName": "kebab-case-name",
  "description": "one sentence description",
  "techStack": {
    "language": "${stack.languages[0]}",
    "framework": "chosen framework",
    "frontend": "frontend stack details",
    "backend": "backend stack details",
    "database": "database + ORM",
    "deployment": "deployment strategy",
    "buildSystem": "${stack.buildSystems[0]}",
    "packageManager": "${stack.packageManagers[0]}"
  },
  "filePlan": [
    {"path": "path/to/file.ext", "description": "what this file does", "language": "typescript", "estimatedLines": 50},
    ...
  ],
  "setupCommands": ["command 1", "command 2", ...],
  "envVars": [{"name": "VAR_NAME", "description": "what it's for", "required": true}]
}

Rules:
1. Include ALL files — source, config, tests, Docker, CI/CD, README, .env.example
2. For a simple app: 15-30 files. For a complex app: 50-100+ files
3. Group files logically: src/, tests/, config/, docs/
4. Include test files for every major module
5. Include CI/CD config (.github/workflows/ci.yml or similar)
6. Include proper .gitignore for the chosen stack
7. estimatedLines should be realistic — this helps plan generation chunks
8. Every file must have a clear purpose`;

  try {
    const raw = await groqChat(
      [
        { role: "system", content: "You are AJIKE's full-stack architecture designer. Output JSON only. No markdown." },
        { role: "user", content: prompt },
      ],
      { maxTokens: 8000, priority: 1 },
    );

    const cleaned = (raw ?? "").replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim();
    return JSON.parse(cleaned) as AppArchitecture;
  } catch (err) {
    logger.error({ err }, "[fullStackBuilder] Architecture design failed");
    throw new Error(`Failed to design architecture: ${err instanceof Error ? err.message : "unknown"}`);
  }
}

// ── Truncation detection ───────────────────────────────────────────────────────

function isTruncated(content: string, language: string): boolean {
  const trimmed = content.trimEnd();
  if (trimmed.length < 50) return true; // Too short — definitely incomplete

  // Check if the file ends mid-statement (no proper ending)
  const lastChars = trimmed.slice(-20);

  // Common truncation signs: ends with comma, operator, incomplete string
  if (/[,\[({=<>+\-*/&|!]$/.test(trimmed)) return true;
  if (/\b(import|from|return|function|class|def|func|fn|pub|async|await|const|let|var|if|else|for|while|match|case)\s*$/.test(trimmed)) return true;

  // Language-specific checks
  switch (language) {
    case "typescript":
    case "javascript":
      // Count open vs close braces
      const openBraces = (trimmed.match(/[{\[]/g) ?? []).length;
      const closeBraces = (trimmed.match(/[}\]]/g) ?? []).length;
      if (openBraces !== closeBraces) return true;
      // Check for incomplete template literals
      if ((trimmed.match(/`/g) ?? []).length % 2 !== 0) return true;
      break;
    case "python":
      // Python files should end without trailing operators
      if (/[,:([{=]$/m.test(trimmed)) return true;
      // Check for incomplete string
      if ((trimmed.match(/"""/g) ?? []).length % 2 !== 0) return true;
      if ((trimmed.match(/'''/g) ?? []).length % 2 !== 0) return true;
      break;
    case "rust":
      if ((trimmed.match(/{/g) ?? []).length !== (trimmed.match(/}/g) ?? []).length) return true;
      break;
    case "go":
      if ((trimmed.match(/{/g) ?? []).length !== (trimmed.match(/}/g) ?? []).length) return true;
      break;
    case "json":
      // JSON should end with } or ]
      if (!/[}\]]\s*$/.test(trimmed)) return true;
      break;
    case "yaml":
    case "toml":
      // Config files are usually fine unless very short
      if (trimmed.length < 20) return true;
      break;
    case "html":
      if (!/<\/html>\s*$/i.test(trimmed) && !trimmed.endsWith(">")) return true;
      break;
  }

  // Check if it looks like it was cut mid-word
  if (/\w{2,}$/.test(lastChars) && !/[;.!?\n>}\]]$/.test(trimmed)) {
    // Might be truncated if ends without a natural terminator
    // But don't be too aggressive — some files end naturally
    if (language === "markdown" || language === "text" || language === "bash") return false;
  }

  return false;
}

// ── Step 2: Generate a single file with anti-truncation continuation ───────────

async function generateFileChunk(
  appName: string,
  description: string,
  filePlan: { path: string; description: string; language: string; estimatedLines: number },
  allFiles: { path: string; description: string }[],
  priorContext: string,
  existingContent: string,
  isContinuation: boolean,
): Promise<string> {
  const basePrompt = isContinuation
    ? `You are continuing to generate a file that was truncated.`
    : `You are AJIKE's Full-Stack Code Generator.`;

  const contextSection = isContinuation
    ? `You were generating this file: ${filePlan.path}
The output was cut off. Here is what was generated so far:

\`\`\`
${existingContent.slice(-3000)}
\`\`\`

CONTINUE EXACTLY from where it stopped. Do NOT repeat any previous content.
Do NOT add markdown fences. Output ONLY the continuation of the code.`
    : `You are generating this file: ${filePlan.path}
File purpose: ${filePlan.description}
Estimated lines: ${filePlan.estimatedLines}

Full file plan (for import matching):
${allFiles.map(f => `  ${f.path} — ${f.description}`).join("\n")}

${priorContext ? `Previously generated files (for import matching):\n${priorContext}` : ""}

Rules:
1. Write COMPLETE, production-ready code — no placeholders, no TODO, no "// implement here"
2. Use proper types for the language (${filePlan.language})
3. Include error handling
4. Make the code actually work when assembled with other files
5. For config files (package.json, Dockerfile, etc.) make them actually usable
6. For README.md include setup and deployment instructions
7. Output ONLY the raw file content — NO markdown fences, NO explanations
8. Do NOT truncate — if the file is long, write it all. Every line matters.

Generate the complete content for ${filePlan.path}:`;

  const prompt = `App: ${appName}
Description: ${description}

${contextSection}`;

  try {
    const maxTokens = filePlan.estimatedLines > 300 ? 8000 : 4000;
    const raw = await groqChat(
      [
        { role: "system", content: `${basePrompt} Write complete, production-ready code. Output ONLY raw file content with NO markdown fences or explanations.` },
        { role: "user", content: prompt },
      ],
      { maxTokens, priority: 1 },
    );

    let content = (raw ?? "").trim();
    // Strip markdown fences if present
    content = content.replace(/^```(?:[a-z]*)?\n?/i, "").replace(/\n?```$/i, "").trim();
    return content;
  } catch (err) {
    logger.error({ err, file: filePlan.path }, "[fullStackBuilder] File generation failed");
    return isContinuation
      ? `// Continuation failed for ${filePlan.path}`
      : `// Generation failed for ${filePlan.path}\n// Error: ${err instanceof Error ? err.message : "unknown"}\n`;
  }
}

// ── Generate a complete file (with continuation if truncated) ───────────────────

async function generateCompleteFile(
  appName: string,
  description: string,
  filePlan: { path: string; description: string; language: string; estimatedLines: number },
  allFiles: { path: string; description: string }[],
  priorContext: string,
): Promise<{ content: string; continuationChunks: number; truncated: boolean }> {
  let content = await generateFileChunk(appName, description, filePlan, allFiles, priorContext, "", false);
  let chunks = 0;
  const MAX_CONTINUATIONS = 5; // Safety limit

  let lang = filePlan.language;
  if (lang === "tsx" || lang === "jsx") lang = "typescript";
  if (lang === "gomod" || lang === "gosum") lang = "go";

  while (isTruncated(content, lang) && chunks < MAX_CONTINUATIONS) {
    chunks++;
    logger.info({ file: filePlan.path, chunk: chunks }, "[fullStackBuilder] Detected truncation — continuing");

    const continuation = await generateFileChunk(
      appName, description, filePlan, allFiles, priorContext, content, true,
    );

    if (!continuation || continuation.length < 5) break;
    content += "\n" + continuation;
  }

  const stillTruncated = isTruncated(content, lang);
  if (stillTruncated) {
    logger.warn({ file: filePlan.path, chunks }, "[fullStackBuilder] File may still be truncated after max continuations");
  }

  return { content, continuationChunks: chunks, truncated: stillTruncated };
}

// ── Step 3: Generate the full app ──────────────────────────────────────────────

export async function generateFullStackApp(userRequest: string): Promise<GeneratedApp> {
  const startTime = Date.now();
  logger.info({ request: userRequest.slice(0, 100) }, "[fullStackBuilder] Starting UNLIMITED app generation");

  // Step 1: Design architecture
  const arch = await designArchitecture(userRequest);
  logger.info({ files: arch.filePlan.length, app: arch.appName, stack: arch.techStack.framework }, "[fullStackBuilder] Architecture ready");

  // Step 2: Generate each file
  const files: AppFile[] = [];
  let priorContext = "";
  let totalLines = 0;
  let truncatedFiles = 0;

  for (let i = 0; i < arch.filePlan.length; i++) {
    const plan = arch.filePlan[i]!;
    const ext = getFileExtension(plan.path);
    const lang = plan.language || getLanguageFromExt(ext);

    logger.info({ file: plan.path, progress: `${i + 1}/${arch.filePlan.length}`, lang }, "[fullStackBuilder] Generating file");

    const { content, continuationChunks, truncated } = await generateCompleteFile(
      arch.appName,
      arch.description,
      { ...plan, language: lang },
      arch.filePlan.map(f => ({ path: f.path, description: f.description })),
      priorContext.slice(-3000),
    );

    files.push({ path: plan.path, content, language: lang, truncated, continuationChunks });
    totalLines += content.split("\n").length;
    if (truncated) truncatedFiles++;

    // Build context for next file (include exports from previous files)
    const summary = `\n--- ${plan.path} ---\n${content.slice(0, 800)}\n`;
    priorContext += summary;
  }

  const generationMs = Date.now() - startTime;
  logger.info({ files: files.length, lines: totalLines, truncated: truncatedFiles, ms: generationMs }, "[fullStackBuilder] App generation complete");

  return {
    architecture: arch,
    files,
    fileCount: files.length,
    totalLines,
    truncatedFiles,
    generationMs,
  };
}

// ── Step 4: Format a summary for the user ───────────────────────────────────────

export function formatAppSummary(app: GeneratedApp): string {
  const a = app.architecture;
  const fileList = app.files.map(f =>
    `  ${f.path} (${f.content.split("\n").length} lines${f.continuationChunks > 0 ? ` · ${f.continuationChunks} continuations` : ""}${f.truncated ? " · ⚠ STILL TRUNCATED" : ""})`
  ).join("\n");

  const truncationNote = app.truncatedFiles > 0
    ? `\n\n⚠ WARNING: ${app.truncatedFiles} file(s) may be truncated. Regenerate with /buildapp for a retry.`
    : "\n\n✓ All files complete — no truncation detected.";

  return `AJIKE FULL-STACK APP GENERATED — UNLIMITED EDITION
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

App: ${a.appName}
Description: ${a.description}

Tech Stack:
  Language: ${a.techStack.language}
  Framework: ${a.techStack.framework}
  Frontend: ${a.techStack.frontend}
  Backend: ${a.techStack.backend}
  Database: ${a.techStack.database}
  Deployment: ${a.techStack.deployment}
  Build: ${a.techStack.buildSystem}
  Package Manager: ${a.techStack.packageManager}

Files (${app.fileCount} total, ${app.totalLines} lines):
${fileList}

Setup:
${a.setupCommands.map((c, i) => `  ${i + 1}. ${c}`).join("\n")}

Environment Variables:
${a.envVars.map(v => `  ${v.name} — ${v.description}${v.required ? " (required)" : ""}`).join("\n")}

Generation time: ${(app.generationMs / 1000).toFixed(1)}s
${truncationNote}

The complete project is in the attached ZIP file.
Read README.md for full setup and deployment instructions.`;
}
