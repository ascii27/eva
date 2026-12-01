---
name: hermes-install
description: Use when installing, updating or checking the repo's hermes half on the hermes host (orbit-python) — any change under hermes/skills/ or hermes/poller/, a ticket that adds or edits a hermes skill, "deploy the skill", "is hermes up to date", or after scp'ing anything to ~/.hermes by hand. Replaces hand-copied scp + gateway restart steps.
---

# Installing the hermes half

Everything under `hermes/` runs on `orbit-python.exe.xyz` (user `exedev`). One script
installs it: `hermes/install.py`, driven by `hermes/manifest.json`. Never hand-copy
with `scp`: a skill copied without a gateway restart stays invisible, and a
non-interactive ssh needs `XDG_RUNTIME_DIR` before `systemctl --user` works. The
script handles both.

## Components

- Every `hermes/skills/eva-*` folder is a skill, found by layout, copied to
  `~/.hermes/skills/<name>/` without tests or `__pycache__`. The host folder is
  mirrored: files there that the repo doesn't ship are removed.
- `poller`: `eva_poll.py` and `eva_store.py` to `~/.hermes/eva-poll/` (state files
  there are left alone), and the `eva-*` systemd user units.
- `python3 hermes/install.py list` shows them all.

Anything else on the host (`productivity/*`, other skills, `~/.hermes/.env`) is
not this skill's business.

## Steps

1. **Check — read-only, no approval needed.** Needs an unsandboxed shell (ssh).

   ```bash
   python3 hermes/install.py check            # or: check eva-meals poller
   ```

   Exit 0 means in sync. It lists `changed` / `missing` / `extra` files per
   component and any env keys missing from `~/.hermes/.env`, **by name only**.

2. **Show the plan and ask the user before applying it.** Installing changes the
   host, and a skill change restarts the gateway, which drops in-flight hermes
   turns once they drain. Approval for one install does not carry over to the
   next.

   ```bash
   python3 hermes/install.py install eva-meals        # prints the plan, changes nothing (exit 2)
   python3 hermes/install.py install eva-meals --yes  # after the user says yes
   ```

   Name the components the work touched, or `all`. Install copies only what
   differs, removes extras in skill folders, runs `daemon-reload` if a unit
   changed, runs first-install steps for a component that wasn't on the host at
   all, restarts the gateway once at the end if any skill changed, then verifies.

3. **Verify** (install already runs it; run it alone any time — read-only):

   ```bash
   python3 hermes/install.py verify
   ```

   Re-checks the files, runs each script's `--help` (and `eva_poll.py status`) on
   the host, confirms `eva-poll.timer`/`eva-review.timer` are active, and that
   `hermes skills list` shows each skill. Report the result to the user, and say
   so plainly if anything printed `FAIL`.

## Secrets

`~/.hermes/.env` is managed by hand. The script never reads a value off the host
(it prints names of non-empty keys only) and never writes the file. If a
component reports `MISSING required: X`, tell the user which key, and which
component needs it; don't try to set it.

## Adding a component

- A new skill: just add the `hermes/skills/eva-<name>/` folder. Add it to
  `hermes/manifest.json` under `skills` only to list its env keys or override
  verify (default: each `scripts/*.py --help`).
- Anything that isn't a skill: add an entry under `components` with `files`
  (repo path → host path relative to `$HOME`), `env`, `verify`, `active_units`,
  and `first_install` (`run`: commands run only when none of its files were on
  the host; `manual`: steps printed for the human, like the poller's `--init`
  cursors, which need a date chosen).

## When finishing a ticket

If the ticket changed anything under `hermes/skills/` or `hermes/poller/`, run
`check` before `harness ready`, show the user what's out of date, and offer to
install. Do not install without a yes.
