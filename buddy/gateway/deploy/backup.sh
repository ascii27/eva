#!/usr/bin/env bash
# One encrypted copy a night, the last 14 kept. Only the key on Michael's Mac opens them (README).
set -euo pipefail
umask 077
OUT="${BACKUP_DIR:-/var/backups/buddy}"
RECIPIENT="${BACKUP_RECIPIENT:-/etc/buddy-backup.pub}"
HERE="$(cd "$(dirname "$0")/.." && pwd)"

copy="$(mktemp -d)"
trap 'rm -rf "$copy" "$OUT/.unfinished"' EXIT
node "$HERE/src/backup.ts" "$copy/data"
tar -C "$copy" -cz data | age -R "$RECIPIENT" > "$OUT/.unfinished"
mv "$OUT/.unfinished" "$OUT/buddy-$(date -u +%Y%m%dT%H%M%SZ).tar.gz.age"

find "$OUT" -name 'buddy-*.tar.gz.age' -mtime +13 -delete
ls -1 "$OUT"/buddy-*.tar.gz.age | sort -r | tail -n +15 | while IFS= read -r old; do rm -f "$old"; done
echo "[backup] $(ls -1 "$OUT"/buddy-*.tar.gz.age | wc -l | tr -d ' ') kept"
