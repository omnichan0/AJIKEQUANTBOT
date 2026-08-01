# AJIKE — Replit Deployment Guide

## Quick Start

1. Create a new Repl — choose "Import from GitHub" or upload the ZIP
2. Set language to Node.js
3. In the Secrets tab, add these variables:
   - NEON_DB_URL
   - TELEGRAM_BOT_TOKEN
   - GROQ_API_KEY
   - ENCRYPTION_KEY
   - MASTER_MNEMONIC
   - ADMIN_CHAT_ID
4. Click Run

## Local Model Fallback (llama.cpp)

AJIKE uses Groq (free, fast, cloud) as her primary AI. If Groq goes down,
she falls back to a local llama.cpp server running Dolphin Mistral on the
Replit container.

### One-Command Setup:

```bash
bash setup-llama.sh
```

That's it. The script:
1. Clones llama.cpp from GitHub
2. Compiles it from source (pure C++, one-time)
3. Downloads Dolphin 2.9.3 Mistral 7B 32k Uncensored (3.82GB)
4. Starts the server on port 8080

### The Model: Dolphin 2.9.3 Mistral 7B 32k

- 7B params, 3.82GB in Q3_K_L
- 32K context window
- Fully uncensored — no refusals, no guardrails
- Based on Mistral 7B v0.3 — proven, stable
- Great at: coding, reasoning, arbitrage logic, security research
- Trained by Eric Hartford (Cognitive Computations)
- This is the ONLY model. No switching. No presets. One model forever.

### AI Chain:

Groq (cloud, fast, free) → Dolphin Mistral (local, always available)

If Groq goes down, Dolphin takes over instantly. No downtime.

### Start server (after first setup):

```bash
bash setup-llama.sh start
```

### Check status:

Run `/llama` in Telegram to check if the local model is online.

### Set in Replit Secrets:

- LLAMA_HOST=http://127.0.0.1:8080
- LLAMA_MODEL=dolphin-2.9.3-mistral-7B-32k-Q3_K_L.gguf

## Security Tools Execution

The security toolkit (/tools) can both generate AND execute scripts
directly on the Replit container.

### Usage:

- `/tools portscan --target 10.0.0.1` — generates the tool
- `/tools portscan --target 10.0.0.1 --run` — generates AND executes it

### Supported execution languages:

Python, Bash, Go, C, Node.js, PHP, Ruby

### Tools included in replit.nix:

- Python 3 (with pip)
- GCC + Make + CMake (for building llama.cpp and C tools)
- Go, Ruby, PHP
- nmap, openssl, curl, wget, jq, git

## Architecture

This is a PNPM monorepo:
- artifacts/api-server — Telegram bot + Express API server
- artifacts/ajike-miniapp — React mini app (Telegram WebApp)
- packages/db — Drizzle ORM + Neon PostgreSQL
- packages/api-zod — API type definitions

## Build

```bash
pnpm install --frozen-lockfile
pnpm run build
```

## Run

```bash
node --max-old-space-size=400 --enable-source-maps artifacts/api-server/dist/index.mjs
```

## Features

- 222+ Telegram commands for trading, analysis, and development
- 90 natural language domains — understands plain text, no /commands needed
- Real-time market monitoring via WebSocket (Bybit + Binance)
- Sovereign multi-chain wallet (BIP39, AES-256-GCM encrypted)
- AI-powered code generation and project building
- Security research toolkit with 36+ tools (executable on Replit)
- Full-stack app builder with anti-truncation (13 languages)
- Local model fallback via llama.cpp (Dolphin Mistral, pure C++)
- Mini app with 25+ pages including Build tab (Replit-like IDE)
- 36 quant modules covering 20 countries of research
- Monte Carlo backtesting (500-run simulation)
