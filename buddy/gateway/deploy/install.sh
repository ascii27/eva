#!/usr/bin/env bash
# Runs on the board's machine as root, started by deploy.sh. Standard input: the keys, ---, the backups' public key, ---,
# the private words. Nothing here may print them.
set -euo pipefail
umask 077

keys="" recipient="" words="" part=0
while IFS= read -r line || [ -n "$line" ]; do
  if [ "$line" = "---" ] && [ $part -lt 2 ]; then part=$((part + 1)); continue; fi
  case $part in
    0) keys+="$line"$'\n' ;;
    1) recipient+="$line" ;;
    2) words+="$line"$'\n' ;;
  esac
done
[[ "$recipient" == age1* && -n "$words" && "$keys" == *OPENAI_API_KEY=?* ]] || { echo "what deploy.sh sent is incomplete" >&2; exit 1; }

STAGING="$(cd "$(dirname "$0")/.." && pwd)"
id buddy >/dev/null 2>&1 || useradd --system --home-dir /var/lib/buddy --shell /usr/sbin/nologin buddy
install -d -m 0700 -o buddy -g buddy /var/lib/buddy /var/backups/buddy
command -v age >/dev/null || { apt-get update -qq; apt-get install -y -qq age >/dev/null; }

# Made once and kept: with another one, OpenAI would see everyone as somebody new.
salt="$(sed -n 's/^ID_SALT=//p' /etc/buddy.env 2>/dev/null || true)"
[ -n "$salt" ] || salt="$(openssl rand -hex 32)"
printf '%sID_SALT=%s\nDATA_DIR=/var/lib/buddy\nPORT=8700\nLIVE_VOICE=on\nPRIVATE_WORDS_FILE=/etc/buddy-private-words\n' "$keys" "$salt" > /etc/buddy.env.new
printf '%s' "$words" > /etc/buddy-private-words.new
chown root:buddy /etc/buddy-private-words.new
chmod 0640 /etc/buddy-private-words.new
mv /etc/buddy.env.new /etc/buddy.env
mv /etc/buddy-private-words.new /etc/buddy-private-words
printf '%s\n' "$recipient" > /etc/buddy-backup.pub
chmod 0644 /etc/buddy-backup.pub

# Root owns the code, so that she cannot change her own.
install -d -m 0750 -o root -g buddy /opt/buddy
rsync -a --delete --exclude node_modules --chown=root:buddy --chmod=D750,F640 "$STAGING/" /opt/buddy/
(cd /opt/buddy && npm ci --omit=dev --ignore-scripts --no-audit --no-fund --loglevel=error)
chown -R root:buddy /opt/buddy/node_modules
chmod -R u=rwX,g=rX,o= /opt/buddy/node_modules

for unit in buddy.service buddy-backup.service buddy-backup.timer; do
  install -m 0644 "/opt/buddy/deploy/$unit" "/etc/systemd/system/$unit"
done
systemctl daemon-reload
systemctl enable --quiet buddy buddy-backup.timer
systemctl restart buddy
systemctl start buddy-backup.timer

install -m 0644 /opt/buddy/deploy/router.conf /etc/nginx/sites-available/buddy-router
ln -sfn /etc/nginx/sites-available/buddy-router /etc/nginx/sites-enabled/buddy-router
rm -f /etc/nginx/sites-enabled/default
nginx -t -q
systemctl enable --quiet nginx
systemctl reload-or-restart nginx

for _ in $(seq 20); do
  health="$(curl -fsS http://127.0.0.1:8700/buddy/healthz 2>/dev/null || true)"
  build="$(sed -n 's/.*"build":"\([0-9]*\)".*/\1/p' <<<"$health")"
  if [ -n "$build" ] && [ $(($(date +%s%3N) - build)) -lt 60000 ]; then echo "$health"; exit 0; fi
  sleep 0.5
done
echo "she did not start; see: sudo journalctl -u buddy -n 30" >&2
exit 1
