#!/usr/bin/env bash
# =============================================================================
# lifepaths — Local Development Runner (FastAPI Backend + Next.js Frontend)
# =============================================================================
# Starts both servers together and tears them down cleanly on Ctrl+C (INT/TERM).
# Usage:
#   ./scripts/dev.sh
# =============================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
BACKEND_DIR="${PROJECT_ROOT}/backend"
FRONTEND_DIR="${PROJECT_ROOT}/frontend"
UVICORN_BIN="${BACKEND_DIR}/.venv/bin/uvicorn"

# Defaults matching backend/config.py (can be overridden in .env or shell env)
BACKEND_HOST="${HOST:-127.0.0.1}"
BACKEND_PORT="${PORT:-8000}"

if [ -f "${PROJECT_ROOT}/.env" ]; then
  ENV_HOST="$(grep -E '^[[:space:]]*HOST=' "${PROJECT_ROOT}/.env" | tail -n 1 | cut -d '=' -f 2- | sed 's/#.*//' | tr -d '[:space:]\"'\''' || true)"
  ENV_PORT="$(grep -E '^[[:space:]]*PORT=' "${PROJECT_ROOT}/.env" | tail -n 1 | cut -d '=' -f 2- | sed 's/#.*//' | tr -d '[:space:]\"'\''' || true)"
  if [ -n "${ENV_HOST}" ]; then
    BACKEND_HOST="${ENV_HOST}"
  fi
  if [ -n "${ENV_PORT}" ]; then
    BACKEND_PORT="${ENV_PORT}"
  fi
else
  echo "[info] No .env file found; using built-in \$0 local defaults (cp .env.example .env to customize)."
fi

if [ ! -x "${UVICORN_BIN}" ]; then
  echo "[error] Backend virtualenv not found at ${BACKEND_DIR}/.venv" >&2
  echo "        Run ./scripts/setup_apple_silicon_ml.sh first." >&2
  exit 1
fi

if [ ! -f "${FRONTEND_DIR}/package.json" ]; then
  echo "[error] Frontend package.json not found at ${FRONTEND_DIR}/package.json" >&2
  exit 1
fi

if [ ! -d "${FRONTEND_DIR}/node_modules" ]; then
  echo "[error] Frontend dependencies are not installed (${FRONTEND_DIR}/node_modules missing)." >&2
  echo "        Run: cd frontend && npm install" >&2
  exit 1
fi

if ! command -v npm >/dev/null 2>&1; then
  echo "[error] npm is required to run the Next.js frontend." >&2
  exit 1
fi

# Enable PyTorch MPS fallback for Apple Silicon neural avatar operators
export PYTORCH_ENABLE_MPS_FALLBACK=1

BACKEND_PID=""
FRONTEND_PID=""
CLEANING_UP=0

stop_tree() {
  local pid="$1"
  if [ -z "${pid}" ]; then
    return
  fi
  if kill -0 "${pid}" 2>/dev/null; then
    pkill -TERM -P "${pid}" 2>/dev/null || true
    kill -TERM "${pid}" 2>/dev/null || true
  fi
}

cleanup() {
  if [ "${CLEANING_UP}" -eq 1 ]; then
    return
  fi
  CLEANING_UP=1
  echo ""
  echo "Stopping lifepaths dev servers..."
  stop_tree "${FRONTEND_PID}"
  stop_tree "${BACKEND_PID}"
  wait "${FRONTEND_PID}" 2>/dev/null || true
  wait "${BACKEND_PID}" 2>/dev/null || true
  echo "Stopped cleanly."
}

trap cleanup INT TERM EXIT

echo "====================================================================="
echo "  lifepaths — Multi-Path Future Self Digital Twins"
echo "====================================================================="
echo "  Frontend UI : http://localhost:3000"
echo "  Backend API : http://${BACKEND_HOST}:${BACKEND_PORT}"
echo "  API Docs    : http://${BACKEND_HOST}:${BACKEND_PORT}/docs"
echo "  Health      : http://${BACKEND_HOST}:${BACKEND_PORT}/api/health"
echo "---------------------------------------------------------------------"
echo "  Press Ctrl+C to stop both servers."
echo "====================================================================="
echo ""

(
  cd "${BACKEND_DIR}"
  exec "${UVICORN_BIN}" main:app --reload --host "${BACKEND_HOST}" --port "${BACKEND_PORT}"
) &
BACKEND_PID=$!

(
  cd "${FRONTEND_DIR}"
  export NEXT_PUBLIC_API_BASE_URL="${NEXT_PUBLIC_API_BASE_URL:-http://${BACKEND_HOST}:${BACKEND_PORT}}"
  exec npm run dev
) &
FRONTEND_PID=$!

# Bash 3.2-compatible supervisor loop: stop both if either server exits early
while kill -0 "${BACKEND_PID}" 2>/dev/null && kill -0 "${FRONTEND_PID}" 2>/dev/null; do
  sleep 1
done

EXIT_CODE=0
if ! kill -0 "${BACKEND_PID}" 2>/dev/null; then
  wait "${BACKEND_PID}" || EXIT_CODE=$?
  echo "[warn] Backend server exited (code ${EXIT_CODE}). Shutting down frontend..." >&2
elif ! kill -0 "${FRONTEND_PID}" 2>/dev/null; then
  wait "${FRONTEND_PID}" || EXIT_CODE=$?
  echo "[warn] Frontend server exited (code ${EXIT_CODE}). Shutting down backend..." >&2
fi

exit "${EXIT_CODE}"
