#!/bin/bash
# ══════════════════════════════════════════════════════════════════════════════
# AJIKE — llama.cpp One-Time Setup
# Pure C++ build. One model. No switching. No bloat.
# ══════════════════════════════════════════════════════════════════════════════
#
# MODEL: Dolphin 2.9.3 Mistral 7B 32k (Uncensored)
#   7B params, 3.82GB Q3_K_L, ~6GB RAM needed
#   32K context window, fully uncensored
#   Great at coding, reasoning, arbitrage logic, security research
#   Based on Mistral 7B v0.3 — proven, stable, production-grade
#   Trained by Eric Hartford (Cognitive Computations)
#
# This is the ONLY model you need. Paired with Groq (cloud, fast),
# it's the permanent fallback that never changes.
#
# Usage:
#   bash setup-llama.sh        — first time: clone, compile, download, start
#   bash setup-llama.sh start   — restart server after reboot
#
# ══════════════════════════════════════════════════════════════════════════════

set -e

MODE="${1:-setup}"
LLAMA_DIR="$HOME/llama.cpp"
MODEL_DIR="$HOME/models"
PORT=8080

# ── The one model ──────────────────────────────────────────────────────────────

MODEL_URL="https://huggingface.co/bartowski/dolphin-2.9.3-mistral-7B-32k-GGUF/resolve/main/dolphin-2.9.3-mistral-7B-32k-Q3_K_L.gguf"
MODEL_NAME="dolphin-2.9.3-mistral-7B-32k-Q3_K_L.gguf"
MODEL_PATH="$MODEL_DIR/$MODEL_NAME"

# ── Start mode ────────────────────────────────────────────────────────────────

if [ "$MODE" = "start" ]; then
  echo "Starting llama.cpp server..."
  if [ ! -f "$MODEL_PATH" ]; then
    echo "ERROR: Model not found at $MODEL_PATH"
    echo "Run: bash setup-llama.sh"
    exit 1
  fi
  if [ ! -f "$LLAMA_DIR/server" ]; then
    echo "ERROR: llama.cpp not compiled at $LLAMA_DIR"
    echo "Run: bash setup-llama.sh"
    exit 1
  fi
  CORES=$(nproc 2>/dev/null || echo 4)
  echo "Model: $MODEL_NAME"
  echo "Cores: $CORES"
  echo "Port: $PORT"
  echo ""
  $LLAMA_DIR/server -m "$MODEL_PATH" \
    --host 127.0.0.1 --port $PORT \
    -c 32768 -t $CORES --flash-attn \
    --temp 0.3 --top-p 0.85 --top-k 40 --repeat-penalty 1.1 &
  echo ""
  echo "Server started on http://127.0.0.1:$PORT"
  echo "Test: curl http://127.0.0.1:$PORT/health"
  exit 0
fi

# ── Full setup mode ────────────────────────────────────────────────────────────

echo "╔══════════════════════════════════════════════════════════════╗"
echo "║  AJIKE llama.cpp — Pure C++ One-Time Compile                 ║"
echo "║  Model: Dolphin 2.9.3 Mistral 7B 32k (Uncensored)            ║"
echo "║  Size: 3.82GB (Q3_K_L) — needs ~6GB RAM                      ║"
echo "║  Context: 32K window                                          ║"
echo "║  This is the ONLY model. No switching needed.                 ║"
echo "╚══════════════════════════════════════════════════════════════╝"
echo ""

# Step 1: Clone llama.cpp
if [ ! -d "$LLAMA_DIR" ]; then
  echo "[1/4] Cloning llama.cpp..."
  git clone https://github.com/ggerganov/llama.cpp "$LLAMA_DIR"
else
  echo "[1/4] llama.cpp already cloned, pulling latest..."
  cd "$LLAMA_DIR" && git pull --rebase origin master || git pull --rebase origin main || true
fi

# Step 2: Compile (pure C++, one time)
echo ""
echo "[2/4] Compiling llama.cpp (pure C++, one-time)..."
cd "$LLAMA_DIR"
make LLAMA_FAST=1 -j$(nproc 2>/dev/null || echo 4) 2>&1 | tail -5
echo "Done. Binary: $LLAMA_DIR/server"

# Step 3: Download the model
echo ""
echo "[3/4] Downloading Dolphin 2.9.3 Mistral 7B 32k (Uncensored)..."
echo "      Size: 3.82GB — this will take a few minutes..."
mkdir -p "$MODEL_DIR"

if [ -f "$MODEL_PATH" ]; then
  echo "Model already exists, skipping download."
else
  wget -q --show-progress "$MODEL_URL" -O "$MODEL_PATH"
fi

echo "Model saved: $MODEL_PATH"

# Step 4: Start server
echo ""
echo "[4/4] Starting llama.cpp server..."
CORES=$(nproc 2>/dev/null || echo 4)
$LLAMA_DIR/server -m "$MODEL_PATH" \
  --host 127.0.0.1 --port $PORT \
  -c 32768 -t $CORES --flash-attn \
    --temp 0.3 --top-p 0.85 --top-k 40 --repeat-penalty 1.1 &
SERVER_PID=$!
sleep 2

# Verify
if curl -s http://127.0.0.1:$PORT/health > /dev/null 2>&1; then
  echo ""
  echo "╔══════════════════════════════════════════════════════════════╗"
  echo "║  ✅ llama.cpp server is ONLINE                               ║"
  echo "║  URL: http://127.0.0.1:$PORT                                  "
  echo "║  Model: Dolphin 2.9.3 Mistral 7B 32k (Uncensored)           ║"
  echo "║  API: OpenAI-compatible (/v1/chat/completions)               ║"
  echo "║                                                              ║"
  echo "║  Set in Replit Secrets:                                      ║"
  echo "║    LLAMA_HOST=http://127.0.0.1:$PORT                          "
  echo "║    LLAMA_MODEL=dolphin-2.9.3-mistral-7B-32k-Q3_K_L.gguf       "
  echo "║                                                              ║"
  echo "║  AI CHAIN: Groq (cloud, fast) → Dolphin Mistral (local)     ║"
  echo "║  If Groq goes down, Dolphin takes over. No downtime.        ║"
  echo "╚══════════════════════════════════════════════════════════════╝"
else
  echo ""
  echo "⚠️  Server may need a few more seconds to load the model."
  echo "   Check: curl http://127.0.0.1:$PORT/health"
fi

echo ""
echo "To restart later: bash setup-llama.sh start"
