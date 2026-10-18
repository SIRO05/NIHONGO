#!/usr/bin/env bash
# Starts the backend (API, port 8000) and the frontend (site, port 5173). Stop both with Ctrl+C.
#   ./start.sh         only this computer:            http://localhost:5173
#   ./start.sh --lan   also other devices in your Wi-Fi/LAN: http://<this-pc-ip>:5173
cd "$(dirname "$0")"

if [ ! -d backend/.venv ] || [ ! -d frontend/node_modules ]; then
  echo "First run ./setup.sh"; exit 1
fi

HOST=localhost
[ "${1:-}" = "--lan" ] && HOST=0.0.0.0

# The backend always listens only on this computer; the site forwards /api to it.
backend/.venv/bin/uvicorn app.main:app --app-dir backend --port 8000 &
BACK=$!
trap 'kill $BACK 2>/dev/null' EXIT INT TERM

echo
echo "  Site:  http://localhost:5173    (stop: Ctrl+C)"
if [ "$HOST" = 0.0.0.0 ]; then
  for ip in $(hostname -I 2>/dev/null); do
    case "$ip" in 192.168.*|10.*|172.1[6-9].*|172.2[0-9].*|172.3[01].*) [ "${ip#172.1[78].}" = "$ip" ] && echo "  Other devices in your network:  http://$ip:5173";; esac
  done
fi
echo
npm --prefix frontend run dev -- --port 5173 --strictPort --host "$HOST"
