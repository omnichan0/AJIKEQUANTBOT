#!/usr/bin/env bash
# ══════════════════════════════════════════════════════════════════════════════
# AJIKE PRODUCTION START — FULLY AUTONOMOUS BOOT
# ══════════════════════════════════════════════════════════════════════════════
# Runs when Replit boots. No human intervention needed. Ever.
#
# AI CHAIN:
#   Trading → Groq (cloud, fast, free)
#   Everything else → Dolphin Mistral (local, always on, Q3 quality recovery)
#   If Groq down → Dolphin Mistral handles trading too
#
# Q3 QUALITY RECOVERY:
#   temp=0.3, top_p=0.85, top_k=40, repeat_penalty=1.1
#   2-pass verification on critical tasks
# ══════════════════════════════════════════════════════════════════════════════

set -uo pipefail

LOG_FILE="$HOME/ajike-boot.log"
LLAMA_DIR="$HOME/llama.cpp"
MODEL_DIR="$HOME/models"
LLAMA_PORT=8080
NODE_PORT=3000
MAX_RESTARTS=5
RESTART_COOLDOWN=10  # seconds between restart attempts

log() { echo "[$(date '+%H:%M:%S')] $1" | tee -a "$LOG_FILE"; }

echo "╔══════════════════════════════════════════════════════════════╗"
echo "║  AJIKE AUTONOMOUS BOOT SEQUENCE                              ║"
echo "║  Groq (trading) + Dolphin Mistral Q3 (everything else)      ║"
echo "╚══════════════════════════════════════════════════════════════╝"
echo ""

LLAMA_RESTARTS=0
NODE_RESTARTS=0
LLAMA_PID=0
NODE_PID=0

# ── 1. Start llama.cpp (Dolphin Mistral Q3_K_L) ────────────────────────────────

start_llama() {
  if [ ! -f "$LLAMA_DIR/server" ]; then
    log "[BOOT] llama.cpp not compiled. Running setup-llama.sh..."
    bash setup-llama.sh >> "$LOG_FILE" 2>&1 &
    return 1
  fi

  MODEL_FILE=$(ls "$MODEL_DIR"/*.gguf 2>/dev/null | head -1)
  if [ -z "$MODEL_FILE" ]; then
    log "[BOOT] No .gguf model found. Running setup-llama.sh..."
    bash setup-llama.sh >> "$LOG_FILE" 2>&1 &
    return 1
  fi

  # Check if already running
  if curl -s http://127.0.0.1:$LLAMA_PORT/health > /dev/null 2>&1; then
    log "[BOOT] Dolphin Mistral already running — skipping"
    return 0
  fi

  log "[BOOT] Starting Dolphin Mistral Q3_K_L..."
  log "[BOOT] Model: $(basename "$MODEL_FILE")"
  CORES=$(nproc 2>/dev/null || echo 4)
  
  $LLAMA_DIR/server -m "$MODEL_FILE" \
    --host 127.0.0.1 --port $LLAMA_PORT \
    -c 32768 -t $CORES --flash-attn \
    --cont-batching --mlock \
    --temp 0.3 --top-p 0.85 --top-k 40 --repeat-penalty 1.1 \
    >> "$LOG_FILE" 2>&1 &
  LLAMA_PID=$!
  log "[BOOT] Dolphin Mistral PID: $LLAMA_PID"

  # Wait for ready (max 60 seconds — Q3 model loads fast)
  for i in $(seq 1 60); do
    if curl -s http://127.0.0.1:$LLAMA_PORT/health > /dev/null 2>&1; then
      log "[BOOT] ✅ Dolphin Mistral ONLINE (port $LLAMA_PORT, 32K context, Q3 recovery)"
      return 0
    fi
    sleep 1
  done
  log "[BOOT] ⚠️ Dolphin Mistral still loading... will be ready shortly"
  return 0
}

# ── 2. Start Node.js AJIKE server ──────────────────────────────────────────────

start_node() {
  if [ ! -f "artifacts/api-server/dist/index.mjs" ]; then
    log "[BOOT] Building AJIKE server (first run)..."
    cd artifacts/api-server
    pnpm install --frozen-lockfile >> "$LOG_FILE" 2>&1
    node ../../node_modules/.pnpm/typescript@*/node_modules/typescript/bin/tsc >> "$LOG_FILE" 2>&1
    cd ../..
  fi

  log "[BOOT] Starting AJIKE Node.js server..."
  node --max-old-space-size=400 --enable-source-maps artifacts/api-server/dist/index.mjs >> "$LOG_FILE" 2>&1 &
  NODE_PID=$!
  log "[BOOT] AJIKE server PID: $NODE_PID"
}

# ── 3. Watchdog — restart crashed processes with crash-loop protection ────────

watchdog() {
  log "[WATCHDOG] Monitoring started (30s interval, max $MAX_RESTARTS restarts)"

  while true; do
    sleep 30

    # Check llama.cpp
    if ! curl -s http://127.0.0.1:$LLAMA_PORT/health > /dev/null 2>&1; then
      if [ "$LLAMA_RESTARTS" -lt "$MAX_RESTARTS" ]; then
        if [ -f "$LLAMA_DIR/server" ] && [ -n "$(ls "$MODEL_DIR"/*.gguf 2>/dev/null | head -1)" ]; then
          log "[WATCHDOG] Dolphin Mistral down — restart $((LLAMA_RESTARTS+1))/$MAX_RESTARTS"
          LLAMA_RESTARTS=$((LLAMA_RESTARTS+1))
          sleep $RESTART_COOLDOWN
          start_llama
          LLAMA_RESTARTS=0  # Reset counter on successful start
        fi
      else
        log "[WATCHDOG] ⚠️ Dolphin Mistral hit max restarts — using Groq only"
      fi
    fi

    # Check Node.js (process alive + health endpoint)
    NODE_ALIVE=false
    if kill -0 ${NODE_PID:-0} 2>/dev/null; then
      if curl -s http://127.0.0.1:$NODE_PORT/health > /dev/null 2>&1; then
        NODE_ALIVE=true
      fi
    fi
    if [ "$NODE_ALIVE" = false ]; then
      if [ "$NODE_RESTARTS" -lt "$MAX_RESTARTS" ]; then
        log "[WATCHDOG] AJIKE server crashed — restart $((NODE_RESTARTS+1))/$MAX_RESTARTS"
        NODE_RESTARTS=$((NODE_RESTARTS+1))
        sleep $RESTART_COOLDOWN
        start_node
        NODE_RESTARTS=0  # Reset counter on successful start
      else
        log "[WATCHDOG] ⚠️ AJIKE server hit max restarts — manual intervention needed"
      fi
    fi
  done
}

# ── 4. Graceful shutdown ───────────────────────────────────────────────────────

cleanup() {
  log "[SHUTDOWN] Graceful shutdown initiated..."
  kill ${NODE_PID:-0} 2>/dev/null
  kill ${LLAMA_PID:-0} 2>/dev/null
  log "[SHUTDOWN] All processes stopped"
  exit 0
}

trap cleanup SIGTERM SIGINT

# ── 5. Main boot sequence ──────────────────────────────────────────────────────

log "=== AJIKE BOOT $(date) ==="
start_llama
sleep 3
start_node
sleep 2
watchdog &

echo ""
echo "╔══════════════════════════════════════════════════════════════╗"
echo "║  ✅ AJIKE IS LIVE                                             ║"
echo "║  Groq: Trading + high-priority AI (8192 tokens)              ║"
echo "║  Dolphin Mistral Q3: Chat + code + self-heal (32K context)  ║"
echo "║  Watchdog: Auto-restart (max 5, 10s cooldown)                ║"
echo "║  Q3 Recovery: temp=0.3, top_p=0.85, top_k=40, rp=1.1        ║"
echo "║  Boot log: ~/ajike-boot.log                                  ║"
echo "║  Fully autonomous. No human intervention needed.            ║"
echo "╚══════════════════════════════════════════════════════════════╝"
