#!/usr/bin/env bash
# Ship Buddy's gateway to the board's machine.   npm run deploy   (from buddy/gateway)
#
# Stops at the first thing that is wrong. It does not make her public: that is one command, printed at the end.
# From this Mac's home folder it reads .buddy-openai-key, .fish-audio-key, .buddy-fish-voice, .buddy-private-words and
# .buddy-backup-key (made with `age-keygen -pq=false -o`; only its public half leaves). They travel over ssh's standard input, never
# as an argument, and are never printed.
set -euo pipefail

HOST="${BUDDY_HOST:-eva-board.exe.xyz}"
DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$DIR"
stop() { echo "STOPPED: $*" >&2; exit 1; }

[ -z "$(git status --porcelain)" ] || stop "there are uncommitted changes"
git fetch --quiet origin
git merge-base --is-ancestor origin/main HEAD || stop "this branch does not contain origin/main"
for f in .buddy-openai-key .fish-audio-key .buddy-fish-voice .buddy-private-words .buddy-backup-key; do
  [ -s "$HOME/$f" ] || stop "~/$f is missing or empty"
done
command -v age-keygen >/dev/null || stop "age is not installed (brew install age)"
RECIPIENT="$(age-keygen -y "$HOME/.buddy-backup-key")"
[[ "$RECIPIENT" != age1pq* ]] || stop "the backup key is of the new kind, which the machine's older age cannot use: make it with age-keygen -pq=false"

npm test
npm run typecheck
# Michael may accept one run by hand: scenarios/ACCEPTED holds its commit and why. It counts only while what she is made of
# (src/, less its tests) is exactly what that run measured; after any change there the scenarios are run again.
accepted="$(cut -d' ' -f1 scenarios/ACCEPTED 2>/dev/null || true)"
if [ -n "$accepted" ] && git diff --quiet "$accepted" HEAD -- src package-lock.json ':(exclude,glob)src/**/*.test.ts'; then
  echo "Scenarios: using the run Michael accepted: $(cat scenarios/ACCEPTED)"
else
  npm run scenarios
fi

FILES=(--delete --exclude node_modules --exclude .env --exclude .DS_Store)
rsync -az "${FILES[@]}" ./ "$HOST:buddy-staging/"

one() { tr -d '\r\n' < "$HOME/$1"; }
{
  printf 'OPENAI_API_KEY=%s\n' "$(one .buddy-openai-key)"
  printf 'FISH_API_KEY=%s\n' "$(one .fish-audio-key)"
  printf 'FISH_VOICE=%s\n' "$(one .buddy-fish-voice)"
  printf -- '---\n%s\n---\n' "$RECIPIENT"
  cat "$HOME/.buddy-private-words"
} | ssh "$HOST" 'sudo bash buddy-staging/deploy/install.sh'

# What is live must be exactly this checkout.
differs="$(rsync -rcn --itemize-changes "${FILES[@]}" --rsync-path='sudo rsync' ./ "$HOST:/opt/buddy/")"
[ -z "$differs" ] || { echo "$differs"; stop "the live files differ from this checkout"; }

echo "Deployed $(git rev-parse --short HEAD) to $HOST. Next: ssh $HOST 'sudo bash /opt/buddy/deploy/check-live.sh'"
echo "Public only once the port is 8000:  ssh exe.dev share port ${HOST%%.*} 8000   (undo: 8080)"
