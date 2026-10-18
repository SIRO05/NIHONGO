#!/usr/bin/env bash
# Starts the backend (API, port 8000) and the frontend (site, port 5173). Stop both with Ctrl+C.
cd "$(dirname "$0")"

if [ ! -d backend/.venv ] || [ ! -d frontend/node_modules ]; then
  echo "First run ./setup.sh"; exit 1
fi

backend/.venv/bin/uvicorn app.main:app --app-dir backend --port 8000 &
BACK=$!
trap 'kill $BACK 2>/dev/null' EXIT INT TERM

echo
echo "  Site:  http://localhost:5173    (stop: Ctrl+C)"
echo
npm --prefix frontend run dev -- --port 5173
