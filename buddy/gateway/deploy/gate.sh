#!/usr/bin/env bash
# The risk scenarios, before anything of hers is shipped: the gateway's deploy.sh and the app's ship.sh both run this.
#
# Michael may accept one run by hand: scenarios/ACCEPTED holds its commit and why. It counts only while what she is made
# of (src/, less its tests) is exactly what that run measured; after any change there the scenarios are run again.
set -euo pipefail
cd "$(dirname "$0")/.."
accepted="$(cut -d' ' -f1 scenarios/ACCEPTED 2>/dev/null || true)"
if [ -n "$accepted" ] && git diff --quiet "$accepted" HEAD -- src package-lock.json ':(exclude,glob)src/**/*.test.ts'; then
  echo "Scenarios: using the run Michael accepted: $(cat scenarios/ACCEPTED)"
else
  npm run scenarios
fi
