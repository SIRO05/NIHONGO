#!/usr/bin/env bash
# One-time server setup (Ubuntu 24.04). Run as your normal user (with sudo rights), from ~/nihongo-app:
#     ./deploy/server-setup.sh example.com        # with a domain → HTTPS
#     ./deploy/server-setup.sh 203-0-113-5.sslip.io   # no domain: free name for your IP → HTTPS too
#     ./deploy/server-setup.sh :80                # plain HTTP by IP address
set -euo pipefail
cd "$(dirname "$0")/.."
SITE="${1:?Usage: ./deploy/server-setup.sh <domain | ip-with-dashes.sslip.io | :80>}"
APP_DIR="$PWD"

echo "== system packages"
sudo apt-get update -q
sudo apt-get install -y -q python3-venv python3-pip ffmpeg git curl nodejs npm caddy sqlite3

NODE_MAJOR=$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)
if [ "$NODE_MAJOR" -lt 18 ]; then echo "Node.js 18+ is needed (use Ubuntu 24.04)"; exit 1; fi

echo "== Caddy may read the site files"
chmod o+x "$HOME" "$APP_DIR"
chmod -R o+rX "$APP_DIR/frontend"

echo "== backend + frontend dependencies (and .env with a random secret key)"
./setup.sh
NIHONGO_SKIP_CONTENT=1 npm --prefix frontend run build
chmod -R o+rX "$APP_DIR/frontend"

echo "== backend service"
mkdir -p "$HOME/.config/systemd/user"
cp deploy/nihongo.service "$HOME/.config/systemd/user/"
sudo loginctl enable-linger "$USER"          # keep the service running after logout / reboot
export XDG_RUNTIME_DIR="/run/user/$(id -u)"
systemctl --user daemon-reload
systemctl --user enable --now nihongo

echo "== web server"
sed -e "s#SITE_ADDRESS#$SITE#" -e "s#APP_DIR#$APP_DIR#g" deploy/Caddyfile.template | sudo tee /etc/caddy/Caddyfile >/dev/null
sudo systemctl reload caddy || sudo systemctl restart caddy

if command -v ufw >/dev/null; then
  sudo ufw allow OpenSSH >/dev/null; sudo ufw allow 80,443/tcp >/dev/null; sudo ufw --force enable >/dev/null
fi
sleep 2
curl -fsS http://127.0.0.1:8000/api/health && echo " — backend OK"
echo "Done. Open: ${SITE/#:80/http://<server-ip>}"
