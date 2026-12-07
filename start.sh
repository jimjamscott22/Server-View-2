#!/usr/bin/env bash
# Starts Server-View.
#
# Default: builds the frontend and serves it from the FastAPI backend on
# http://127.0.0.1:8008 (one process).
#   --tray, -t  Same, but run the backend in the system tray.
#   --dev,  -d  Development mode: backend with --reload on 8008 plus the
#               Vite dev server (hot reload) on 5178.
set -e
cd "$(dirname "$0")"

# Load nvm-managed Node (the system /usr/bin/node is too old for Vite's crypto.hash usage,
# and non-interactive launches like the desktop entry don't source ~/.bashrc for it).
export NVM_DIR="$HOME/.nvm"
[ -s "$NVM_DIR/nvm.sh" ] && \. "$NVM_DIR/nvm.sh"

BACKEND_PID=""
FRONTEND_PID=""
MODE=serve

usage() {
  echo "Usage: $0 [--tray|-t] [--dev|-d]"
  echo "  (default)   Build the frontend and serve it from the backend on http://127.0.0.1:8008"
  echo "  --tray, -t  Build the frontend and run the backend in the system tray"
  echo "  --dev, -d   Run the backend (--reload) and the Vite dev server (http://127.0.0.1:5178)"
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --tray|-t) MODE=tray; shift ;;
    --dev|-d) MODE=dev; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown option: $1"; usage; exit 1 ;;
  esac
done

cleanup() {
  echo
  echo "Stopping Server-View..."
  [ -n "$BACKEND_PID" ] && kill "$BACKEND_PID" 2>/dev/null
  [ -n "$FRONTEND_PID" ] && kill "$FRONTEND_PID" 2>/dev/null
}
trap cleanup EXIT INT TERM

open_browser() {
  if command -v xdg-open >/dev/null 2>&1; then
    xdg-open "$1" >/dev/null 2>&1 || true
  elif command -v open >/dev/null 2>&1; then
    open "$1" >/dev/null 2>&1 || true
  fi
}

build_frontend() {
  if [ ! -d frontend/node_modules ]; then
    echo "Installing frontend dependencies..."
    (cd frontend && npm install)
  fi
  echo "Building frontend..."
  (cd frontend && npm run build)
}

case "$MODE" in
  dev)
    echo "Starting backend (uvicorn --reload) on http://127.0.0.1:8008 ..."
    (cd backend && uv run uvicorn app.main:app --reload --host 127.0.0.1 --port 8008) &
    BACKEND_PID=$!

    echo "Starting frontend (Vite) on http://127.0.0.1:5178 ..."
    (cd frontend && npm run dev) &
    FRONTEND_PID=$!

    sleep 2
    open_browser "http://127.0.0.1:5178"
    echo
    echo "Server-View (dev) is running. Press Ctrl+C to stop both servers."
    ;;
  tray)
    build_frontend
    echo "Starting backend in tray mode on http://127.0.0.1:8008 ..."
    echo "Use the tray icon to open the dashboard."
    (cd backend && uv run python -m app --tray) &
    BACKEND_PID=$!
    ;;
  serve)
    build_frontend
    echo "Starting Server-View on http://127.0.0.1:8008 ..."
    (cd backend && uv run uvicorn app.main:app --host 127.0.0.1 --port 8008) &
    BACKEND_PID=$!

    sleep 2
    open_browser "http://127.0.0.1:8008"
    echo
    echo "Server-View is running. Press Ctrl+C to stop."
    ;;
esac

wait
