#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# AJIKE local GGUF model downloader
#
# Usage:
#   ./scripts/download-model.sh               # default: Phi-4 Mini Q4_K_M (2.4 GB)
#   ./scripts/download-model.sh hermes8b      # Hermes-3 8B Q4_K_M (5.0 GB)
#   ./scripts/download-model.sh qwen7b        # Qwen2.5 7B Q4_K_M (4.7 GB)
#   ./scripts/download-model.sh phi4mini      # Phi-4 Mini Q4_K_M (2.4 GB)
#   ./scripts/download-model.sh llama3b       # Llama 3.2 3B Q4_K_M (2.0 GB)
# ─────────────────────────────────────────────────────────────────────────────

MODEL="${1:-phi4mini}"
MODELS_DIR="$(cd "$(dirname "$0")/.." && pwd)/models"
mkdir -p "$MODELS_DIR"

case "$MODEL" in
  phi4mini)
    # Microsoft Phi-4 Mini — 3.8B, best quality/RAM tradeoff for Replit (4 GB free RAM)
    # ~2.4 GB file, ~2.6 GB RAM, ~6 tok/s on CPU
    URL="https://huggingface.co/bartowski/microsoft_Phi-4-mini-instruct-GGUF/resolve/main/microsoft_Phi-4-mini-instruct-Q4_K_M.gguf"
    FILE="phi-4-mini-Q4_K_M.gguf"
    ;;
  hermes8b)
    # Hermes-3 Llama 3.1 8B — uncensored, full trading persona, best for Docker/VPS
    # ~5.0 GB file, ~6 GB RAM — use on Oracle Cloud or any host with 8+ GB RAM
    URL="https://huggingface.co/NousResearch/Hermes-3-Llama-3.1-8B-GGUF/resolve/main/Hermes-3-Llama-3.1-8B.Q4_K_M.gguf"
    FILE="hermes-3-llama-3.1-8B-Q4_K_M.gguf"
    ;;
  qwen7b)
    # Qwen2.5 7B Instruct — very strong multilingual model
    # ~4.7 GB file, ~5.2 GB RAM
    URL="https://huggingface.co/Qwen/Qwen2.5-7B-Instruct-GGUF/resolve/main/qwen2.5-7b-instruct-q4_k_m.gguf"
    FILE="qwen2.5-7b-instruct-Q4_K_M.gguf"
    ;;
  llama3b)
    # Llama 3.2 3B — fastest on CPU, good for quick responses
    # ~2.0 GB file, ~2.2 GB RAM, ~10+ tok/s on CPU
    URL="https://huggingface.co/bartowski/Llama-3.2-3B-Instruct-GGUF/resolve/main/Llama-3.2-3B-Instruct-Q4_K_M.gguf"
    FILE="llama-3.2-3b-instruct-Q4_K_M.gguf"
    ;;
  *)
    echo "Unknown model: $MODEL"
    echo "Options: phi4mini (default), hermes8b, qwen7b, llama3b"
    exit 1
    ;;
esac

DEST="$MODELS_DIR/$FILE"

if [ -f "$DEST" ]; then
  SIZE=$(du -sh "$DEST" | cut -f1)
  echo "✓ Already downloaded: $DEST ($SIZE)"
  exit 0
fi

echo "Downloading $FILE…"
echo "URL: $URL"
echo "Destination: $DEST"
echo ""

# Use wget if available, else curl
if command -v wget &>/dev/null; then
  wget --show-progress -O "$DEST" "$URL"
else
  curl -L --progress-bar -o "$DEST" "$URL"
fi

if [ $? -eq 0 ]; then
  SIZE=$(du -sh "$DEST" | cut -f1)
  echo ""
  echo "✓ Downloaded: $DEST ($SIZE)"
  echo ""
  echo "Set LOCAL_MODEL_PATH=$DEST  (or just leave the file in models/ — auto-detected)"
  echo "Restart the API server to load the model."
else
  echo "Download failed — check your internet connection."
  rm -f "$DEST"
  exit 1
fi
