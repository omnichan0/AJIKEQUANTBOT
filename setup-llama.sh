#!/bin/bash
# ══════════════════════════════════════════════════════════════════════════════
# AJIKE — llama.cpp Daemon Manager (build/bin layout)
# ══════════════════════════════════════════════════════════════════════════════

set -e

MODE="${1:-start}"
LLAMA_DIR="$HOME/workspace/llama.cpp"
BUILD_BIN="$LLAMA_DIR/build/bin"
PORT=11434   # internal port — Node.js owns 8080

MODEL_NAME="dolphin-2.9.3-mistral-7B-32k-Q3_K_L.gguf"
MODEL_PATH="$BUILD_BIN/$MODEL_NAME"
SERVER_BIN="$BUILD_BIN/llama-server"

# ── Start mode ────────────────────────────────────────────────────────────────
if [ "$MODE" = "start" ]; then
  [ -f "$SERVER_BIN" ] || { echo "ERROR: llama-server not found in $BUILD_BIN. Run: bash setup-llama.sh"; exit 1; }
  [ -f "$MODEL_PATH" ] || { echo "ERROR: model not found at $MODEL_PATH."; exit 1; }

  CORES=$(nproc 2>/dev/null || echo 4)
  echo "Starting llama.cpp on port $PORT (model: $MODEL_NAME, cores: $CORES) [BACKGROUND]"

  cd "$BUILD_BIN"
  "$SERVER_BIN" -m "$MODEL_NAME" --host 127.0.0.1 --port $PORT \
    -c 16384 -t $CORES --flash-attn on \
    --temp 0.4 --top-p 0.85 --top-k 40 --repeat-penalty 1.1 &

  echo "Server launching in background → http://127.0.0.1:$PORT"
  sleep 3

  if curl -s http://127.0.0.1:$PORT/health > /dev/null 2>&1; then
    echo "✅ llama.cpp ONLINE → http://127.0.0.1:$PORT"
  else
    echo "⚠️  Server still initializing in the background..."
  fi
  exit 0
fi

# ── Full setup & build ────────────────────────────────────────────────────────
echo "╔══════════════════════════════════════════════════════════════╗"
echo "║  AJIKE llama.cpp — Build & Setup (build/bin)                ║"
echo "║  Context: 16K  |  Port: $PORT                               ║"
echo "╚══════════════════════════════════════════════════════════════╝"

if [ ! -d "$LLAMA_DIR" ]; then
  echo "[1/3] Cloning llama.cpp..."
  git clone https://github.com/ggerganov/llama.cpp "$LLAMA_DIR"
else
  echo "[1/3] llama.cpp already cloned — skipping clone"
fi

echo ""
echo "[2/3] Building llama.cpp with cmake into build/bin..."
mkdir -p "$LLAMA_DIR/build"
cd "$LLAMA_DIR/build"
cmake .. -DLLAMA_FAST=ON -DCMAKE_BUILD_TYPE=Release > /dev/null 2>&1
cmake --build . --config Release -j$(nproc 2>/dev/null || echo 4) 2>&1 | tail -5

if [ ! -f "$SERVER_BIN" ]; then
  echo "ERROR: build failed — binary not found at $SERVER_BIN"
  exit 1
fi
echo "Done. Binary: $SERVER_BIN"

echo ""
echo "[3/3] Verifying model in build/bin..."
if [ -f "$MODEL_PATH" ]; then
  echo "✅ Model verified at: $MODEL_PATH"
else
  echo "ERROR: Model not found at $MODEL_PATH."
  exit 1
fi

echo ""
echo "Starting background server..."
CORES=$(nproc 2>/dev/null || echo 4)
cd "$BUILD_BIN"
"$SERVER_BIN" -m "$MODEL_NAME" --host 127.0.0.1 --port $PORT \
  -c 16384 -t $CORES --flash-attn \
  --temp 0.4 --top-p 0.85 --top-k 40 --repeat-penalty 1.1 &
sleep 3

if curl -s http://127.0.0.1:$PORT/health > /dev/null 2>&1; then
  echo "✅ llama.cpp ONLINE → http://127.0.0.1:$PORT"
else
  echo "⚠️  Server still loading..."
fi
echo "To restart later: bash setup-llama.sh start"
