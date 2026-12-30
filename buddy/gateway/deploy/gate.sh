#!/usr/bin/env bash
# The risk scenarios, before anything of hers is shipped: the gateway's deploy.sh and the app's ship.sh both run this.
#
# A run costs about US$2, so one that passed is not repeated: the newest pass in scenarios/HISTORY.md counts while what she
# is made of (src/, less its tests) is exactly what that run measured. Michael may also accept a run by hand:
# scenarios/ACCEPTED holds its commit and why, and counts in the same way. After any change there the scenarios are run again.
set -euo pipefail
cd "$(dirname "$0")/.."
unchanged_since() {
  [ -n "$1" ] && git diff --quiet "$1" HEAD -- src package-lock.json ':(exclude,glob)src/**/*.test.ts' 2>/dev/null
}
# A + after the commit means there were changes not committed: such a run measured nothing that can be named.
passed="$(awk -F' [|] ' '$4 == "pass" && $2 !~ /[+]$/ { c = $2 } END { print c }' scenarios/HISTORY.md 2>/dev/null || true)"
accepted="$(cut -d' ' -f1 scenarios/ACCEPTED 2>/dev/null || true)"
if unchanged_since "$passed"; then
  echo "Scenarios: nothing of hers has changed since $passed passed"
elif unchanged_since "$accepted"; then
  echo "Scenarios: using the run Michael accepted: $(cat scenarios/ACCEPTED)"
else
  npm run scenarios
fi
