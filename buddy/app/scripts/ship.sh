#!/usr/bin/env bash
# Publish an update of the app to the preview channel.   ./scripts/ship.sh "what changed"   (from buddy/app)
#
# The only way to publish: it stops at the first thing that is wrong. Run it on the computer that has her recordings
# (assets/spoken/README.md); from any other she would silently lose her own voice for her fixed lines.
set -euo pipefail
cd "$(dirname "$0")/.."
HOST="${BUDDY_HOST:-eva-board.exe.xyz}"
stop() { echo "STOPPED: $*" >&2; exit 1; }

[ -n "${1:-}" ] || stop 'say what changed: ./scripts/ship.sh "what changed"'
[ "$(node -p "require('./app.json').expo.slug")" = eva-buddy ] || stop "this is not Buddy's app"
[ ! -L node_modules ] || stop "node_modules is a link: the update would not fit the installed app"
[ -z "$(git status --porcelain)" ] || stop "there are uncommitted changes"
node scripts/recorded.mjs || stop "record the missing lines first (assets/spoken/README.md)"

npm test
npm run typecheck
npm run lint

# The app and the gateway must speak the same messages, and what is live must be what was tested.
(cd ../gateway && npm test && ./deploy/gate.sh)
differs="$(rsync -rcn --delete --itemize-changes --exclude node_modules --exclude .env --exclude .DS_Store --exclude scenarios --rsync-path='sudo rsync' ../gateway/ "$HOST:/opt/buddy/")"
[ -z "$differs" ] || { echo "$differs"; stop "the live gateway is not this checkout: npm run deploy in buddy/gateway first"; }

here="$(npx expo-updates fingerprint:generate --platform ios | node -p "JSON.parse(require('fs').readFileSync(0, 'utf8')).hash")"
build="$(npx eas-cli build:list --platform ios --build-profile preview --status finished --limit 1 --json --non-interactive 2>/dev/null \
  | node -p "const [b] = JSON.parse(require('fs').readFileSync(0, 'utf8')); b ? b.runtimeVersion ?? b.runtime?.version ?? '' : ''")"
[ -n "$build" ] || stop "no finished preview build was found"
[ "$here" = "$build" ] || stop "the newest build cannot take this update (it is ${build:0:8}, this is ${here:0:8}): make a new preview build first"

npx eas-cli update --channel preview --environment preview --platform ios --non-interactive --message "$1"
echo "Published. On the phone: open the app, close it, and open it again."
