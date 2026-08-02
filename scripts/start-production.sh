#!/usr/bin/env bash
# ══════════════════════════════════════════════════════════════════════════════
# AJIKE PRODUCTION START
# llama.cpp → port 11434 (internal only)
# Node.js   → port ${PORT:-8080}  (Replit sets PORT for the API artifact)
# ══════════════════════════════════════════════════════════════════════════════

set -uo pipefail

LOG_FILE="$HOME/ajike-boot.log"
LLAMA_DIR="$HOME/llama.cpp"
MODEL_DIR="$HOME/models"
LLAMA_PORT=11434
NODE_PORT="${PORT:-8080}"
MAX_RESTARTS=5
RESTART_COOLDOWN=10

log() { echo "[$(date '+%H:%M:%S')] $1" | tee -a "$LOG_FILE"; }

# Detect llama-server binary (cmake: build/bin/llama-server, make legacy: server)
find_llama_binary() {
  for p in "$LLAMA_DIR/build/bin/llama-server" "$LLAMA_DIR/llama-server" "$LLAMA_DIR/server"; do
    [ -f "$p" ] && echo "$p" && return 0
  done
  return 1
}

echo "╔══════════════════════════════════════════════════════════════╗"
echo "║  AJIKE AUTONOMOUS BOOT SEQUENCE                              ║"
echo "║  Groq (trading) + Dolphin Mistral Q3 (everything else)      ║"
echo "╚══════════════════════════════════════════════════════════════╝"

LLAMA_RESTARTS=0
NODE_RESTARTS=0
LLAMA_PID=0
NODE_PID=0

start_llama() {
  BINARY=$(find_llama_binary 2>/dev/null) || {
    log "[BOOT] llama.cpp not compiled — running setup-llama.sh in background..."
    bash setup-llama.sh >> "$LOG_FILE" 2>&1 &
    return 1
  }
  MODEL_FILE=$(ls "$MODEL_DIR"/*.gguf 2>/dev/null | head -1)
  [ -z "$MODEL_FILE" ] && {
    log "[BOOT] No .gguf model — running setup-llama.sh in background..."
    bash setup-llama.sh >> "$LOG_FILE" 2>&1 &
    return 1
  }
  curl -s http://127.0.0.1:$LLAMA_PORT/health > /dev/null 2>&1 && {
    log "[BOOT] Dolphin Mistral already running — skipping"
    return 0
  }
  CORES=$(nproc 2>/dev/null || echo 4)
  log "[BOOT] Starting Dolphin Mistral (port $LLAMA_PORT, $CORES cores)..."
  "$BINARY" -m "$MODEL_FILE" --host 127.0.0.1 --port $LLAMA_PORT \
    -c 32768 -t $CORES --flash-attn --cont-batching --mlock \
    --temp 0.3 --top-p 0.85 --top-k 40 --repeat-penalty 1.1 \
    >> "$LOG_FILE" 2>&1 &
  LLAMA_PID=$!
  for i in $(seq 1 60); do
    curl -s http://127.0.0.1:$LLAMA_PORT/health > /dev/null 2>&1 && {
      log "[BOOT] ✅ Dolphin Mistral ONLINE (port $LLAMA_PORT)"
      return 0
    }
    sleep 1
  done
  log "[BOOT] ⚠️ Dolphin Mistral still loading..."
}

start_node() {
  log "[BOOT] Starting AJIKE Node.js server on port $NODE_PORT..."
  # Export LLAMA_HOST so Node.js AI fallback hits the correct port
  export LLAMA_HOST="http://127.0.0.1:$LLAMA_PORT"
  node --max-old-space-size=512 --enable-source-maps \
    artifacts/api-server/dist/index.mjs >> "$LOG_FILE" 2>&1 &
  NODE_PID=$!
  log "[BOOT] AJIKE server PID: $NODE_PID"
}

watchdog() {
  log "[WATCHDOG] Monitoring (60s interval, max $MAX_RESTARTS restarts)"
  while true; do
    sleep 60
    if ! curl -s http://127.0.0.1:$LLAMA_PORT/health > /dev/null 2>&1; then
      BINARY=$(find_llama_binary 2>/dev/null) && MODEL_FILE=$(ls "$MODEL_DIR"/*.gguf 2>/dev/null | head -1)
      if [ -n "${BINARY:-}" ] && [ -n "${MODEL_FILE:-}" ] && [ "$LLAMA_RESTARTS" -lt "$MAX_RESTARTS" ]; then
        LLAMA_RESTARTS=$((LLAMA_RESTARTS+1))
        log "[WATCHDOG] Dolphin Mistral down — restart $LLAMA_RESTARTS/$MAX_RESTARTS"
        sleep $RESTART_COOLDOWN; start_llama; LLAMA_RESTARTS=0
      fi
    fi
    NODE_ALIVE=false
    kill -0 ${NODE_PID:-0} 2>/dev/null && \
      curl -s http://127.0.0.1:$NODE_PORT/health > /dev/null 2>&1 && NODE_ALIVE=true
    if [ "$NODE_ALIVE" = false ] && [ "$NODE_RESTARTS" -lt "$MAX_RESTARTS" ]; then
      NODE_RESTARTS=$((NODE_RESTARTS+1))
      log "[WATCHDOG] AJIKE server down — restart $NODE_RESTARTS/$MAX_RESTARTS"
      sleep $RESTART_COOLDOWN; start_node; NODE_RESTARTS=0
    fi
  done
}

cleanup() {
  log "[SHUTDOWN] Graceful shutdown..."
  kill ${NODE_PID:-0} 2>/dev/null; kill ${LLAMA_PID:-0} 2>/dev/null
  exit 0
}
trap cleanup SIGTERM SIGINT

log "=== AJIKE BOOT $(date) ==="
export PORT="$NODE_PORT"
start_llama
sleep 2
start_node
sleep 2
watchdog &

echo ""
echo "╔══════════════════════════════════════════════════════════════╗"
echo "║  ✅ AJIKE IS LIVE  (Node: $NODE_PORT | llama.cpp: $LLAMA_PORT)"
echo "║  Groq → trading   Dolphin Mistral Q3 → chat/code/heal       ║"
echo "║  Boot log: ~/ajike-boot.log                                  ║"
echo "╚══════════════════════════════════════════════════════════════╝"
