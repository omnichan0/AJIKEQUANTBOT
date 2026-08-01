#!/usr/bin/env bash
# =============================================================================
# AJIKE vLLM Server — production GPU inference
# =============================================================================
# Starts the vLLM OpenAI-compatible server with PagedAttention + Flash Attention 2.
# Called by start-production.sh before the Node.js API server.
#
# Environment variables (all optional — sane defaults for single A10G/A100):
#   VLLM_MODEL           HuggingFace model ID          (default: NousResearch/Hermes-3-Llama-3.1-8B)
#   VLLM_PORT            API server port               (default: 8000)
#   VLLM_GPU_MEM_UTIL    Fraction of GPU VRAM to use   (default: 0.90)
#   VLLM_MAX_LEN         Max combined prompt+output    (default: 8192)
#   VLLM_TP              Tensor parallel size          (default: 1)
#   VLLM_DTYPE           Weight dtype                  (default: bfloat16)
#   VLLM_CPU             Set to 1 for CPU-only mode    (default: 0, GPU)
# =============================================================================

MODEL="${VLLM_MODEL:-NousResearch/Hermes-3-Llama-3.1-8B}"
PORT="${VLLM_PORT:-8000}"
GPU_MEM="${VLLM_GPU_MEM_UTIL:-0.90}"
MAX_LEN="${VLLM_MAX_LEN:-8192}"
TP="${VLLM_TP:-1}"
DTYPE="${VLLM_DTYPE:-bfloat16}"
CPU_MODE="${VLLM_CPU:-0}"

echo "[vLLM] Starting server"
echo "  Model  : $MODEL"
echo "  Port   : $PORT"
echo "  TP     : $TP"
echo "  dtype  : $DTYPE"
echo "  MaxLen : $MAX_LEN"
echo "  CPU    : $CPU_MODE"

# Verify vLLM is installed
if ! python3 -c "import vllm" &>/dev/null; then
  echo "[vLLM] vLLM not installed. Run: bash scripts/setup-vllm.sh"
  exit 1
fi

# Build vllm serve args
ARGS=(
  "$MODEL"
  --port "$PORT"
  --host "0.0.0.0"
  --max-model-len "$MAX_LEN"
  --tensor-parallel-size "$TP"
  # OpenAI-compatible chat completions
  --served-model-name "$MODEL"
  # Chatml stop tokens for Hermes-3
  --stop-token-ids "32000,32001"
  # Trust remote code for custom model types
  --trust-remote-code
)

if [ "$CPU_MODE" = "1" ]; then
  ARGS+=(--device cpu)
  echo "[vLLM] Running in CPU mode — inference will be slow"
else
  ARGS+=(
    --dtype "$DTYPE"
    --gpu-memory-utilization "$GPU_MEM"
    # Flash Attention 2 for GPU — PagedAttention + FA2 = full speed
    --enable-chunked-prefill
  )
fi

# Launch in background, capture PID
python3 -m vllm.entrypoints.openai.api_server "${ARGS[@]}" &
VLLM_PID=$!
echo "[vLLM] Server PID: $VLLM_PID"

# Wait up to 3 minutes for the server to be ready (model load takes time)
echo "[vLLM] Waiting for server to be ready (model load may take 1-3 min)..."
for i in $(seq 1 90); do
  if curl -sf "http://127.0.0.1:${PORT}/health" &>/dev/null; then
    echo "[vLLM] Server ready after ${i}×2s = $((i*2))s"
    break
  fi
  # Check if the process died
  if ! kill -0 "$VLLM_PID" 2>/dev/null; then
    echo "[vLLM] Server process died unexpectedly — check GPU memory / model config"
    exit 1
  fi
  sleep 2
done

# Final health check
if ! curl -sf "http://127.0.0.1:${PORT}/health" &>/dev/null; then
  echo "[vLLM] Timed out waiting for server — will continue without local inference"
  echo "[vLLM] AJIKE will use cloud fallback chain (Cloudflare → OpenRouter → Gemini)"
fi

export VLLM_PID
