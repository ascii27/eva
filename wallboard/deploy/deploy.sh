#!/usr/bin/env bash
# Ship the wallboard to its exe.dev VM. Idempotent: safe to run on every change.
#
#   ./deploy/deploy.sh            (or: npm run deploy)
#
# First run installs Node 24 and generates the board + hermes tokens into
# /etc/wallboard.env on the VM; CADENCE_TOKEN (ASC-90) is added on the first run
# that finds it missing. Give it to Cadence by hand (sudo cat /etc/wallboard.env),
# and set CADENCE_PEOPLE="michael=<cadence user id>,nozomi=<cadence user id>" there. Later runs copy files and restart; open boards
# notice the new build id over SSE and reload themselves.
set -euo pipefail

HOST="${WALLBOARD_HOST:-eva-board.exe.xyz}"
VM="${HOST%%.exe.xyz}"
DIR="$(cd "$(dirname "$0")/.." && pwd)"

rsync -az --delete \
  --exclude node_modules --exclude data --exclude .env \
  "$DIR/" "$HOST:wallboard/"

ssh "$HOST" 'bash -s' <<'REMOTE'
set -euo pipefail
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 24 ]; then
  curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash - >/dev/null
  sudo apt-get install -y nodejs >/dev/null
fi
# Runtime deps only (sharp, for photo resizing); it ships prebuilt linux binaries.
(cd ~/wallboard && npm ci --omit=dev --no-audit --no-fund --loglevel=error)
if [ ! -f /etc/wallboard.env ]; then
  {
    echo "PORT=8080"
    echo "BOARD_TOKEN=$(openssl rand -hex 24)"
    echo "HERMES_TOKEN=$(openssl rand -hex 24)"
  } | sudo tee /etc/wallboard.env >/dev/null
  sudo chmod 600 /etc/wallboard.env
fi
# Cadence's read-only token for GET /api/cadence/plan (ASC-90).
if ! sudo grep -q '^CADENCE_TOKEN=' /etc/wallboard.env; then
  echo "CADENCE_TOKEN=$(openssl rand -hex 24)" | sudo tee -a /etc/wallboard.env >/dev/null
  echo "Generated CADENCE_TOKEN in /etc/wallboard.env: give it to Cadence."
fi
sudo grep -q '^CADENCE_PEOPLE=' /etc/wallboard.env || echo "Note: CADENCE_PEOPLE is not set in /etc/wallboard.env (michael=<id>,nozomi=<id>); the plan endpoint lists nobody until it is."
sudo cp ~/wallboard/deploy/wallboard.service /etc/systemd/system/wallboard.service
sudo systemctl daemon-reload
sudo systemctl enable --now wallboard >/dev/null 2>&1
sudo systemctl restart wallboard
# Chores no longer come from Apple Reminders; retire the old sync unit if present.
sudo systemctl disable --now wallboard-reminders 2>/dev/null || true; sudo rm -f /etc/systemd/system/wallboard-reminders.service; sudo systemctl daemon-reload
sleep 1
curl -fsS localhost:8080/healthz && echo
REMOTE

echo "Deployed to https://$HOST/"
echo "The public port is 8000 once Buddy's router is live (buddy/gateway/deploy/router.conf); until then, or if the router"
echo "breaks, the board's own is 8080:  ssh exe.dev share port $VM 8080"
