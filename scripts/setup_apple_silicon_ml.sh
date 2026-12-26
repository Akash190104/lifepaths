#!/usr/bin/env bash
# =============================================================================
# lifepaths — Turnkey macOS Apple Silicon (M1–M4) ML & Environment Setup
# =============================================================================
# Usage:
#   ./scripts/setup_apple_silicon_ml.sh
#   ./scripts/setup_apple_silicon_ml.sh --with-liveportrait
#   INSTALL_LIVEPORTRAIT=1 ./scripts/setup_apple_silicon_ml.sh
#
# Options:
#   --with-liveportrait          Clone KwaiVGI/LivePortrait into vendor/LivePortrait,
#                                build an isolated Python 3.10 venv (with Apple Silicon
#                                tokenizers wheel handling), and download weights.
#   --skip-liveportrait-weights  Install LivePortrait venv without downloading weights yet.
#   --skip-frontend              Skip checking/installing frontend npm dependencies.
#   -h, --help                   Show this help text.
# =============================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
BACKEND_DIR="${PROJECT_ROOT}/backend"
FRONTEND_DIR="${PROJECT_ROOT}/frontend"
VENDOR_DIR="${PROJECT_ROOT}/vendor"
LP_DIR="${VENDOR_DIR}/LivePortrait"
LP_VENV="${LP_DIR}/.venv"

WITH_LIVEPORTRAIT="${INSTALL_LIVEPORTRAIT:-0}"
SKIP_LP_WEIGHTS=0
SKIP_FRONTEND=0

usage() {
  cat <<'EOF'
Usage: ./scripts/setup_apple_silicon_ml.sh [OPTIONS]

Turnkey Apple Silicon (M1–M4) setup for lifepaths:
  1. Verifies uv, ffmpeg, gemini CLI, ollama, and node/npm
  2. Creates backend/.venv (Python 3.12) and installs FastAPI + f5-tts-mlx
  3. Optionally installs KwaiVGI/LivePortrait into vendor/LivePortrait (.venv Python 3.10)

Options:
  --with-liveportrait          Install LivePortrait + Python 3.10 venv + weights
  --skip-liveportrait-weights  With --with-liveportrait, skip HuggingFace weight download
  --skip-frontend              Skip installing frontend/node_modules
  -h, --help                   Show this message and exit

Environment variables:
  INSTALL_LIVEPORTRAIT=1       Equivalent to passing --with-liveportrait
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --with-liveportrait)
      WITH_LIVEPORTRAIT=1
      shift
      ;;
    --skip-liveportrait-weights)
      SKIP_LP_WEIGHTS=1
      shift
      ;;
    --skip-frontend)
      SKIP_FRONTEND=1
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "[error] Unknown option: $1" >&2
      echo >&2
      usage >&2
      exit 1
      ;;
  esac
done

log_step() {
  printf '\n==> %s\n' "$1"
}

log_ok() {
  printf '  [ok]   %s\n' "$1"
}

log_warn() {
  printf '  [warn] %s\n' "$1"
}

log_err() {
  printf '  [err]  %s\n' "$1" >&2
}

OS_NAME="$(uname -s)"
ARCH_NAME="$(uname -m)"
IS_APPLE_SILICON=0
if [ "${OS_NAME}" = "Darwin" ] && [ "${ARCH_NAME}" = "arm64" ]; then
  IS_APPLE_SILICON=1
fi

log_step "Checking host platform & prerequisites"
if [ "${IS_APPLE_SILICON}" -eq 1 ]; then
  log_ok "macOS Apple Silicon detected (${OS_NAME} ${ARCH_NAME})"
else
  log_warn "Detected ${OS_NAME} ${ARCH_NAME} (not macOS Apple Silicon). MLX voice cloning (f5-tts-mlx) requires Apple Silicon; backend will still install cleanly."
fi

# 1. Required: uv
if command -v uv >/dev/null 2>&1; then
  log_ok "uv found: $(uv --version)"
else
  log_err "uv is required to manage isolated Python 3.12 / 3.10 environments."
  echo "         Install with: brew install uv" >&2
  echo "         Or visit:     https://docs.astral.sh/uv/getting-started/installation/" >&2
  exit 1
fi

# 2. Recommended: ffmpeg
if command -v ffmpeg >/dev/null 2>&1; then
  FFMPEG_VER="$(ffmpeg -version 2>/dev/null | head -n 1 || true)"
  log_ok "ffmpeg found: ${FFMPEG_VER}"
else
  log_warn "ffmpeg not found. Audio normalization (24kHz WAV) and fallback dual-loop MP4 avatars require ffmpeg."
  echo "         Install with: brew install ffmpeg"
fi

# 3. $0 Default LLM: Gemini CLI
if command -v gemini >/dev/null 2>&1; then
  log_ok "gemini CLI found: $(command -v gemini) (default \$0 LLM_PROVIDER=gemini_cli)"
else
  log_warn "gemini CLI not found. For \$0 Google-login LLM usage, install & sign in with:"
  echo "         npm install -g @google/gemini-cli && gemini"
fi

# 4. $0 Offline LLM: Ollama
if command -v ollama >/dev/null 2>&1; then
  log_ok "ollama found: $(command -v ollama)"
  if command -v curl >/dev/null 2>&1 && curl -fsS --max-time 2 http://127.0.0.1:11434/api/tags >/dev/null 2>&1; then
    log_ok "ollama daemon is reachable at http://127.0.0.1:11434"
  else
    log_warn "ollama is installed, but daemon is not running yet (start with 'ollama serve' or open Ollama.app, then 'ollama pull gemma3:12b')."
  fi
else
  log_warn "ollama not found (optional 100% offline LLM). Install with:"
  echo "         brew install ollama && ollama pull gemma3:12b"
fi

# 5. Bootstrap .env & data directories
log_step "Preparing workspace config & data directories"
mkdir -p "${PROJECT_ROOT}/data/media/reference" "${PROJECT_ROOT}/data/media/twins"
if [ ! -f "${PROJECT_ROOT}/.env" ] && [ -f "${PROJECT_ROOT}/.env.example" ]; then
  cp "${PROJECT_ROOT}/.env.example" "${PROJECT_ROOT}/.env"
  log_ok "Created .env from .env.example (defaults to \$0 local gemini_cli + f5_tts)"
elif [ -f "${PROJECT_ROOT}/.env" ]; then
  log_ok "Existing .env preserved"
fi

# 6. Backend Python 3.12 venv + f5-tts-mlx
log_step "Setting up backend Python 3.12 environment (${BACKEND_DIR}/.venv)"
uv venv --python 3.12 --allow-existing "${BACKEND_DIR}/.venv"

if [ "${IS_APPLE_SILICON}" -eq 1 ]; then
  echo "  Installing backend dependencies + dev + mlx-tts (f5-tts-mlx)..."
  uv pip install \
    --python "${BACKEND_DIR}/.venv/bin/python" \
    -r "${BACKEND_DIR}/pyproject.toml" \
    --extra mlx-tts \
    --extra dev

  if "${BACKEND_DIR}/.venv/bin/python" -c "import f5_tts_mlx" >/dev/null 2>&1; then
    log_ok "f5-tts-mlx verified in backend/.venv (native Apple Silicon MLX voice cloning ready)"
  else
    log_warn "f5-tts-mlx did not import cleanly. You can retry with:"
    echo "         uv pip install --python ${BACKEND_DIR}/.venv/bin/python f5-tts-mlx"
  fi
else
  echo "  Installing backend dependencies + dev (skipping Apple-only mlx-tts)..."
  uv pip install \
    --python "${BACKEND_DIR}/.venv/bin/python" \
    -r "${BACKEND_DIR}/pyproject.toml" \
    --extra dev
  log_warn "Set TTS_PROVIDER=disabled (or elevenlabs) in .env on non-Apple-Silicon hosts."
fi

# 7. Frontend dependencies (optional convenience)
if [ "${SKIP_FRONTEND}" -eq 0 ] && [ -f "${FRONTEND_DIR}/package.json" ]; then
  log_step "Checking frontend dependencies (${FRONTEND_DIR})"
  if [ -d "${FRONTEND_DIR}/node_modules" ]; then
    log_ok "frontend/node_modules already present"
  elif command -v npm >/dev/null 2>&1; then
    echo "  Installing frontend npm packages..."
    (cd "${FRONTEND_DIR}" && npm install)
    log_ok "frontend dependencies installed"
  else
    log_warn "npm not found; install Node.js 20+ and run 'cd frontend && npm install'."
  fi
fi

# 8. Optional KwaiVGI/LivePortrait isolated Python 3.10 setup
if [ "${WITH_LIVEPORTRAIT}" = "1" ] || [ "${WITH_LIVEPORTRAIT}" = "true" ]; then
  log_step "Installing optional KwaiVGI/LivePortrait (isolated Python 3.10 venv)"

  if ! command -v git >/dev/null 2>&1; then
    log_err "git is required to clone KwaiVGI/LivePortrait."
    exit 1
  fi

  mkdir -p "${VENDOR_DIR}"
  if [ -d "${LP_DIR}/.git" ]; then
    log_ok "LivePortrait repo already present at ${LP_DIR}"
  else
    echo "  Cloning https://github.com/KwaiVGI/LivePortrait.git -> ${LP_DIR}"
    git clone --depth 1 https://github.com/KwaiVGI/LivePortrait.git "${LP_DIR}"
    log_ok "Cloned LivePortrait"
  fi

  echo "  Creating isolated Python 3.10 venv at ${LP_VENV}..."
  uv venv --python 3.10 --allow-existing "${LP_VENV}"

  export PYTORCH_ENABLE_MPS_FALLBACK=1

  # Pre-install binary wheels for tokenizers + huggingface_hub CLI so Apple Silicon
  # avoids compiling Rust `tokenizers` from source when installing requirements_macOS.txt.
  echo "  Pre-installing binary tokenizers wheel and huggingface_hub[cli]..."
  uv pip install \
    --python "${LP_VENV}/bin/python" \
    --only-binary tokenizers \
    "tokenizers>=0.15.2,<0.19" \
    "huggingface_hub[cli]"

  REQ_FILE="${LP_DIR}/requirements_macOS.txt"
  if [ ! -f "${REQ_FILE}" ]; then
    REQ_FILE="${LP_DIR}/requirements.txt"
  fi

  if [ -f "${REQ_FILE}" ]; then
    echo "  Installing LivePortrait dependencies from $(basename "${REQ_FILE}")..."
    OVERRIDES_FILE="$(mktemp)"
    printf 'tokenizers>=0.15.2,<0.19\n' > "${OVERRIDES_FILE}"

    if uv pip install \
      --python "${LP_VENV}/bin/python" \
      --only-binary tokenizers \
      --overrides "${OVERRIDES_FILE}" \
      -r "${REQ_FILE}"; then
      log_ok "LivePortrait Python 3.10 dependencies installed cleanly"
    else
      log_warn "Retrying LivePortrait requirements without upper tokenizers bound (still forcing binary wheel)..."
      uv pip install \
        --python "${LP_VENV}/bin/python" \
        --only-binary tokenizers \
        -r "${REQ_FILE}"
      log_ok "LivePortrait Python 3.10 dependencies installed"
    fi
    rm -f "${OVERRIDES_FILE}"
  else
    log_warn "Could not find requirements_macOS.txt or requirements.txt inside ${LP_DIR}."
  fi

  if [ "${SKIP_LP_WEIGHTS}" -eq 0 ]; then
    echo "  Downloading KlingTeam/LivePortrait pretrained weights into ${LP_DIR}/pretrained_weights ..."
    mkdir -p "${LP_DIR}/pretrained_weights"
    if [ -x "${LP_VENV}/bin/huggingface-cli" ]; then
      "${LP_VENV}/bin/huggingface-cli" download KlingTeam/LivePortrait \
        --local-dir "${LP_DIR}/pretrained_weights" \
        --exclude "*.git*" "README.md" "docs"
    elif [ -x "${LP_VENV}/bin/hf" ]; then
      "${LP_VENV}/bin/hf" download KlingTeam/LivePortrait \
        --local-dir "${LP_DIR}/pretrained_weights" \
        --exclude "*.git*" "README.md" "docs"
    else
      "${LP_VENV}/bin/python" -c '
import sys
from huggingface_hub import snapshot_download
snapshot_download(
    repo_id="KlingTeam/LivePortrait",
    local_dir=sys.argv[1],
    ignore_patterns=["*.git*", "README.md", "docs/*"],
)
' "${LP_DIR}/pretrained_weights"
    fi
    log_ok "LivePortrait weights ready at ${LP_DIR}/pretrained_weights"
  else
    log_warn "Skipped weight download (--skip-liveportrait-weights). Download later with:"
    echo "         ${LP_VENV}/bin/huggingface-cli download KlingTeam/LivePortrait --local-dir ${LP_DIR}/pretrained_weights --exclude '*.git*' 'README.md' 'docs'"
  fi

  printf '\n  Add this line to %s/.env to enable neural LivePortrait dual-loop avatars:\n\n' "${PROJECT_ROOT}"
  printf '    LIVEPORTRAIT_PYTHON=%s/bin/python\n\n' "${LP_VENV}"
else
  log_step "Optional LivePortrait neural avatar setup skipped"
  echo "  lifepaths works immediately with built-in ffmpeg breathing/speaking loops."
  echo "  To install neural LivePortrait (MPS) later, run:"
  echo "    ./scripts/setup_apple_silicon_ml.sh --with-liveportrait"
fi

log_step "Setup complete"
echo "  Next steps:"
echo "    1. Review .env (default is \$0 local Gemini CLI or Ollama + local f5-tts-mlx)"
echo "    2. Start backend + frontend together: ./scripts/dev.sh"
echo "    3. Open http://localhost:3000 (API docs at http://127.0.0.1:8000/docs)"
