#!/usr/bin/env bash
# =============================================================================
# AJIKE vLLM Setup — one-time install + model download
# =============================================================================
# Installs pip (if missing), installs vLLM, then pre-downloads the model so
# the first server start doesn't block on a multi-GB HuggingFace pull.
#
# Prerequisites:
#   • Python 3.10+ installed
#   • CUDA 12.1+ + compatible GPU (A10G, A100, H100, RTX 3090/4090, etc.)
#   • At least 20 GB free disk space (model weights ~16 GB)
#   • For CPU-only (slow): set VLLM_CPU=1 before running this script
#
# Usage:
#   bash scripts/setup-vllm.sh
#   # Or for CPU-only inference (development / no GPU):
#   VLLM_CPU=1 bash scripts/setup-vllm.sh
# =============================================================================

set -euo pipefail

MODEL="${VLLM_MODEL:-NousResearch/Hermes-3-Llama-3.1-8B}"
VLLM_CPU="${VLLM_CPU:-0}"

echo "=== AJIKE vLLM Setup ==="
echo "Model : $MODEL"
echo "CPU   : $VLLM_CPU"
echo ""

# ── 1. Ensure pip ─────────────────────────────────────────────────────────────
if ! python3 -m pip --version &>/dev/null; then
  echo "[1/4] Installing pip..."
  curl -sSL https://bootstrap.pypa.io/get-pip.py | python3
  echo "      pip installed."
else
  echo "[1/4] pip already present: $(python3 -m pip --version)"
fi

# ── 2. Install vLLM ───────────────────────────────────────────────────────────
if python3 -c "import vllm" &>/dev/null; then
  echo "[2/4] vLLM already installed: $(python3 -c 'import vllm; print(vllm.__version__)')"
else
  echo "[2/4] Installing vLLM (this may take several minutes)..."
  if [ "$VLLM_CPU" = "1" ]; then
    # CPU-only build — slower inference but works without GPU
    python3 -m pip install "vllm[cpu]" --extra-index-url https://download.pytorch.org/whl/cpu
  else
    # GPU build — requires CUDA 12.1+
    python3 -m pip install vllm
  fi
  echo "      vLLM installed: $(python3 -c 'import vllm; print(vllm.__version__)')"
fi

# ── 3. Install huggingface_hub for model pre-download ─────────────────────────
echo "[3/4] Ensuring huggingface_hub is available..."
python3 -m pip install -q huggingface_hub

# ── 4. Pre-download the model weights ────────────────────────────────────────
echo "[4/4] Pre-downloading model: $MODEL"
echo "      This downloads the Safetensors shards (~16 GB for Hermes-3-8B)."
echo "      Progress will be shown below. Run time: 5-30 min depending on bandwidth."
echo ""

python3 - <<PYEOF
from huggingface_hub import snapshot_download
import os

model_id  = "$MODEL"
cache_dir = os.environ.get("HF_HOME", os.path.expanduser("~/.cache/huggingface"))

print(f"Downloading {model_id} to {cache_dir}/hub/...")
path = snapshot_download(
    repo_id=model_id,
    ignore_patterns=["*.bin", "*.pt"],   # Safetensors only — skip old .bin shards
    local_dir=None,                      # use HuggingFace cache layout
)
print(f"Model cached at: {path}")
PYEOF

echo ""
echo "=== Setup complete ==="
echo "Run the vLLM server with: bash scripts/start-vllm.sh"
echo ""
