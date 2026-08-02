#!/bin/bash
# ══════════════════════════════════════════════════════════════════════════════
# AJIKE — llama.cpp One-Time Setup (cmake build)
# ══════════════════════════════════════════════════════════════════════════════

set -e

MODE="${1:-setup}"
LLAMA_DIR="$HOME/llama.cpp"
MODEL_DIR="$HOME/models"
PORT=11434   # internal port — Node.js owns 8080

MODEL_URL="https://huggingface.co/bartowski/dolphin-2.9.3-mistral-7B-32k-GGUF/resolve/main/dolphin-2.9.3-mistral-7B-32k-Q3_K_L.gguf"
MODEL_NAME="dolphin-2.9.3-mistral-7B-32k-Q3_K_L.gguf"
MODEL_PATH="$MODEL_DIR/$MODEL_NAME"

# ── Detect binary (cmake: build/bin/llama-server, make legacy: server) ─────────
find_binary() {
  for p in "$LLAMA_DIR/build/bin/llama-server" "$LLAMA_DIR/llama-server" "$LLAMA_DIR/server"; do
    [ -f "$p" ] && echo "$p" && return 0
  done
  return 1
}

# ── Start mode ────────────────────────────────────────────────────────────────
if [ "$MODE" = "start" ]; then
  BINARY=$(find_binary) || { echo "ERROR: llama.cpp not compiled. Run: bash setup-llama.sh"; exit 1; }
  [ -f "$MODEL_PATH" ] || { echo "ERROR: model not found at $MODEL_PATH. Run: bash setup-llama.sh"; exit 1; }
  CORES=$(nproc 2>/dev/null || echo 4)
  echo "Starting llama.cpp on port $PORT (model: $MODEL_NAME, cores: $CORES)"
  "$BINARY" -m "$MODEL_PATH" --host 127.0.0.1 --port $PORT \
    -c 32768 -t $CORES --flash-attn \
    --temp 0.3 --top-p 0.85 --top-k 40 --repeat-penalty 1.1 &
  echo "Server started → http://127.0.0.1:$PORT"
  exit 0
fi

# ── Full setup ────────────────────────────────────────────────────────────────
echo "╔══════════════════════════════════════════════════════════════╗"
echo "║  AJIKE llama.cpp — cmake build + Dolphin 2.9.3 Mistral 7B   ║"
echo "║  Size: 3.82GB (Q3_K_L)  Context: 32K  Port: $PORT           ║"
echo "╚══════════════════════════════════════════════════════════════╝"

# Step 1: Clone / update
if [ ! -d "$LLAMA_DIR" ]; then
  echo "[1/4] Cloning llama.cpp..."
  git clone https://github.com/ggerganov/llama.cpp "$LLAMA_DIR"
else
  echo "[1/4] llama.cpp already cloned — skipping clone (run git pull manually to update)"
fi

# Step 2: Build with cmake
echo ""
echo "[2/4] Building llama.cpp with cmake..."
mkdir -p "$LLAMA_DIR/build"
cd "$LLAMA_DIR/build"
cmake .. -DLLAMA_FAST=ON -DCMAKE_BUILD_TYPE=Release > /dev/null 2>&1
cmake --build . --config Release -j$(nproc 2>/dev/null || echo 4) 2>&1 | tail -5
BINARY=$(find_binary) || { echo "ERROR: build failed — binary not found"; exit 1; }
echo "Done. Binary: $BINARY"

# Step 3: Download model
echo ""
echo "[3/4] Downloading Dolphin 2.9.3 Mistral 7B 32k..."
mkdir -p "$MODEL_DIR"
if [ -f "$MODEL_PATH" ]; then
  echo "Model already exists, skipping download."
else
  aria2c -x 8 -s 8 --dir "$MODEL_DIR" --out "$MODEL_NAME" "$MODEL_URL" || \
  wget -q --show-progress "$MODEL_URL" -O "$MODEL_PATH"
fi
echo "Model saved: $MODEL_PATH"

# Step 4: Start server
echo ""
echo "[4/4] Starting llama.cpp server on port $PORT..."
CORES=$(nproc 2>/dev/null || echo 4)
"$BINARY" -m "$MODEL_PATH" --host 127.0.0.1 --port $PORT \
  -c 32768 -t $CORES --flash-attn \
  --temp 0.3 --top-p 0.85 --top-k 40 --repeat-penalty 1.1 &
sleep 3

if curl -s http://127.0.0.1:$PORT/health > /dev/null 2>&1; then
  echo "✅ llama.cpp ONLINE → http://127.0.0.1:$PORT"
  echo "   Set secret: LLAMA_HOST=http://127.0.0.1:$PORT"
else
  echo "⚠️  Server still loading — check: curl http://127.0.0.1:$PORT/health"
fi
echo "To restart later: bash setup-llama.sh start"
