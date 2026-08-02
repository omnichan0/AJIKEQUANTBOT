---
name: llama-boot-port
description: llama.cpp cmake binary path, port layout, and once-only boot logic
---

## Rule
- llama.cpp builds with cmake → binary at `$HOME/llama.cpp/build/bin/llama-server`; fallbacks: `llama-server`, `server` (make legacy)
- llama.cpp runs on port **11434** (internal); Node.js runs on `${PORT:-8080}` (Replit sets PORT for API artifact)
- `LLAMA_HOST=http://127.0.0.1:11434` exported by `scripts/start-production.sh` before starting Node
- `setup-llama.sh` clones once, builds with cmake, downloads model to `~/models/`; skips if binary/model already present

**Why:** Old scripts used `make` and port 8080 for llama.cpp, conflicting with the API artifact's `localPort=8080` in deployment.

**How to apply:** Any new shell script or AI-tier code that references llama.cpp should use port 11434 and the cmake binary path.
