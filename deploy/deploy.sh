#!/usr/bin/env bash
# Updates the site on the server: new code from GitHub → dependencies → build → DB backup → restart.
# Run on the server:  ~/nihongo-app/deploy/deploy.sh   (GitHub Actions runs it automatically after a push)
set -euo pipefail
cd "$(dirname "$0")/.."
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"

echo "== code"
git pull --ff-only
echo "== backend dependencies"
backend/.venv/bin/pip install -q -r backend/requirements.txt
backend/.venv/bin/pip install -q -r backend/requirements-ai.txt || echo 'AI analysis not installed (optional)'
echo "== frontend build"
npm --prefix frontend ci --no-audit --no-fund --loglevel=error
NIHONGO_SKIP_CONTENT=1 npm --prefix frontend run build
echo "== database backup (last 14 kept in backend/backups)"
mkdir -p backend/backups
if [ -f backend/nihongo.db ]; then
  cp backend/nihongo.db "backend/backups/nihongo-$(date +%Y%m%d-%H%M%S).db"
  ls -1t backend/backups/*.db | tail -n +15 | xargs -r rm --
fi
echo "== restart"
systemctl --user restart nihongo
sleep 2
curl -fsS http://127.0.0.1:8000/api/health && echo " — backend OK"
