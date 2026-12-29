#!/usr/bin/env bash
# On the board's machine, as root, before the public port is changed: is the router good for the board, and are the girls'
# chats out of the board's reach? Changes nothing on the board. Prints no token.
set -uo pipefail
bad=0
check() { if [ "$2" = "$3" ]; then echo "ok    $1"; else echo "WRONG $1 (got: ${2:0:80})"; bad=1; fi; }

token="$(sed -n 's/^BOARD_TOKEN=//p' /etc/wallboard.env)"
board() { curl -sS -m "${3:-10}" -K - "http://127.0.0.1:$1$2" <<<"header = \"Cookie: wallboard=$token\"" 2>/dev/null; }

check "the board's health is the same through the router" "$(curl -sS -m 10 127.0.0.1:8000/healthz | grep -o '"build":"[0-9]*"')" "$(curl -sS -m 10 127.0.0.1:8080/healthz | grep -o '"build":"[0-9]*"')"
page="$(board 8080 / | sha256sum)"
check "the board's page arrives" "$([ "$(board 8080 / | wc -c)" -gt 500 ] && echo yes)" yes
check "the board's page is the same through the router" "$(board 8000 / | sha256sum)" "$page"
check "a stranger is still refused the board" "$(curl -sS -m 10 -o /dev/null -w '%{http_code}' 127.0.0.1:8000/api/state)" 401
# The line stays open, so whatever arrives within a second was not held back.
check "the board's live updates are not held back" "$(board 8000 /api/events 1 | grep -c '^event: hello')" 1
check "Buddy answers through the router" "$(curl -sS -m 10 127.0.0.1:8000/buddy/healthz | grep -o '"ok":true')" '"ok":true'
check "a phone without a token is refused" "$(curl -sS -m 10 -o /dev/null -w '%{http_code}' -H 'Connection: Upgrade' -H 'Upgrade: websocket' -H 'Sec-WebSocket-Version: 13' -H 'Sec-WebSocket-Key: AAAAAAAAAAAAAAAAAAAAAA==' 127.0.0.1:8000/buddy/talk)" 401

# As the board's service: its own process, its own user, its own view of the disk.
pid="$(systemctl show -p MainPID --value wallboard)"
as_board() { nsenter -t "$pid" -m setpriv --reuid exedev --regid exedev --init-groups --no-new-privs "$@"; }
check "this can act as the board at all" "$(as_board cat /etc/hostname 2>/dev/null)" "$(cat /etc/hostname)"
check "the board's service cannot gain rights" "$(sed -n 's/^NoNewPrivs:\s*//p' "/proc/$pid/status")" 1
for p in /var/lib/buddy /opt/buddy /var/backups/buddy; do
  check "the board cannot look into $p" "$(as_board ls "$p" >/dev/null 2>&1 && echo readable || echo refused)" refused
done
for p in /etc/buddy.env /etc/buddy-private-words; do
  check "the board cannot read $p" "$(as_board cat "$p" >/dev/null 2>&1 && echo readable || echo refused)" refused
done
check "the board cannot use Docker" "$(as_board test -w /run/docker.sock && echo usable || echo refused)" refused
exit $bad
