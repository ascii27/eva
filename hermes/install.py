#!/usr/bin/env python3
"""Install or update the repo's hermes half on the hermes host (ASC-82).

    python3 hermes/install.py check   [NAME ...]          read-only: what differs, which env keys are missing
    python3 hermes/install.py install NAME ... | all      print the plan; add --yes to apply it
    python3 hermes/install.py verify  [NAME ...]          check again, run each script's --help, units, skill list

A component is a skill (every hermes/skills/eva-* folder, found by layout) or an
entry in hermes/manifest.json (the poller and its systemd units). Files are
compared by md5 against the host, by path relative to $HOME.

What install does, in order: copy what changed or is missing (tar over one ssh),
remove files in a skill folder that the repo doesn't have, `daemon-reload` if a
unit changed, run first-install steps for a component that wasn't there at all,
and restart the gateway once at the end if any skill changed, because hermes
caches its skill list in-process. Then it verifies.

What it never does: read or write ~/.hermes/.env (it reports env keys by name
only: the host prints the names of non-empty keys, never a value), or touch
anything it doesn't own (other skills, the poller's state files, other units).

Standard library only.
"""
from __future__ import annotations

import argparse
import hashlib
import io
import json
import re
import subprocess
import sys
import tarfile
from dataclasses import dataclass, field
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
MANIFEST = REPO / "hermes" / "manifest.json"
SKILLS_DIR = "hermes/skills"
HOST_SKILLS = ".hermes/skills"
UNIT_DIR = ".config/systemd/user"
HERMES = "~/.local/bin/hermes"
# A non-interactive ssh session has no user bus without this.
USER_BUS = "export XDG_RUNTIME_DIR=/run/user/$(id -u)"


# ---------------------------------------------------------------- the model


@dataclass
class Component:
    name: str
    kind: str  # "skill" or "files"
    files: dict[str, str]  # host path (relative to $HOME) -> repo path
    mirror: str | None = None  # a host folder owned wholly by this component
    env: list[str] = field(default_factory=list)
    env_optional: list[str] = field(default_factory=list)
    verify: list[str] = field(default_factory=list)
    active_units: list[str] = field(default_factory=list)
    first_install_run: list[str] = field(default_factory=list)
    first_install_manual: list[str] = field(default_factory=list)

    @property
    def units(self) -> list[str]:
        return sorted(Path(d).name for d in self.files if d.startswith(UNIT_DIR + "/"))

    def owns(self, host_path: str) -> bool:
        if host_path in self.files:
            return True
        return self.mirror is not None and host_path.startswith(self.mirror + "/")


def shipped(rel: Path) -> bool:
    """Whether a file inside a skill folder goes to the host. Tests and caches don't."""
    if any(p in ("__pycache__", "tests", ".pytest_cache") for p in rel.parts):
        return False
    name = rel.name
    if name.endswith((".pyc", ".pyo")) or name == ".DS_Store":
        return False
    if name.startswith("test_") and name.endswith(".py"):
        return False
    return True


def load_components(repo: Path = REPO, manifest: dict | None = None) -> dict[str, Component]:
    if manifest is None:
        manifest = json.loads((repo / "hermes" / "manifest.json").read_text())
    comps: dict[str, Component] = {}
    skills_root = repo / SKILLS_DIR
    found = sorted(p for p in skills_root.glob("eva-*") if p.is_dir())
    extra = manifest.get("skills", {})
    unknown = set(extra) - {p.name for p in found}
    if unknown:
        raise SystemExit(f"manifest.json names skills with no folder: {', '.join(sorted(unknown))}")
    for folder in found:
        dest_root = f"{HOST_SKILLS}/{folder.name}"
        files = {}
        for f in sorted(folder.rglob("*")):
            rel = f.relative_to(folder)
            if f.is_file() and shipped(rel):
                files[f"{dest_root}/{rel.as_posix()}"] = f.relative_to(repo).as_posix()
        spec = extra.get(folder.name, {})
        verify = spec.get("verify") or [
            f"python3 ~/{dest} --help" for dest in files if dest.startswith(dest_root + "/scripts/") and dest.endswith(".py")
        ]
        comps[folder.name] = Component(
            name=folder.name,
            kind="skill",
            files=files,
            mirror=dest_root,
            env=spec.get("env", []),
            env_optional=spec.get("env_optional", []),
            verify=verify,
        )
    for name, spec in manifest.get("components", {}).items():
        if name in comps:
            raise SystemExit(f"manifest.json component {name!r} clashes with a skill folder")
        first = spec.get("first_install", {})
        comps[name] = Component(
            name=name,
            kind="files",
            files={dest: src for src, dest in spec["files"].items()},
            env=spec.get("env", []),
            env_optional=spec.get("env_optional", []),
            verify=spec.get("verify", []),
            active_units=spec.get("active_units", []),
            first_install_run=first.get("run", []),
            first_install_manual=first.get("manual", []),
        )
    return comps


def select(comps: dict[str, Component], names: list[str]) -> list[Component]:
    if not names or names == ["all"]:
        return list(comps.values())
    unknown = [n for n in names if n not in comps]
    if unknown:
        raise SystemExit(f"unknown component(s): {', '.join(unknown)}. Known: {', '.join(comps)}")
    return [comps[n] for n in dict.fromkeys(names)]


def md5(path: Path) -> str:
    return hashlib.md5(path.read_bytes()).hexdigest()


def local_hashes(comp: Component, repo: Path = REPO) -> dict[str, str]:
    return {dest: md5(repo / src) for dest, src in comp.files.items()}


# ---------------------------------------------------------------- the host listing

# Runs on the host as `bash -s`. Prints three sections: md5 of every file the
# selected components own or could own, the names (only) of non-empty keys in
# ~/.hermes/.env, and the top-level eva-* skill folders.
ENV_NAMES_PY = r'''
import pathlib
p = pathlib.Path.home() / ".hermes" / ".env"
for line in (p.read_text().splitlines() if p.exists() else []):
    line = line.strip()
    if not line or line.startswith("#") or "=" not in line:
        continue
    if line.startswith("export "):
        line = line[len("export "):].lstrip()
    key, _, value = line.partition("=")
    value = value.strip()
    if len(value) >= 2 and value[0] == value[-1] and value[0] in "'\"":
        value = value[1:-1]
    if value:
        print(key.strip())
'''


def listing_script(comps: list[Component]) -> str:
    dirs = sorted({c.mirror for c in comps if c.mirror})
    files = sorted({d for c in comps if not c.mirror for d in c.files})
    find = f"find {' '.join(dirs)} -type f -not -path '*/__pycache__/*' 2>/dev/null;" if dirs else ""
    printf = f"printf '%s\\n' {' '.join(files)};" if files else ""
    return "\n".join([
        'cd "$HOME" || exit 1',
        "echo '## files'",
        f"{{ {find} {printf} }} | sort -u | while IFS= read -r f; do [ -f \"$f\" ] && md5sum -- \"$f\"; done",
        "echo '## env'",
        "python3 - <<'PY'",
        ENV_NAMES_PY.strip(),
        "PY",
        "echo '## skills'",
        f"ls -1 {HOST_SKILLS} 2>/dev/null | grep '^eva-' || true",
        "echo '## end'",
    ]) + "\n"


@dataclass
class HostState:
    hashes: dict[str, str]
    env: set[str]
    skills: set[str]


def parse_listing(text: str) -> HostState:
    if "## end" not in text:
        raise SystemExit("the host listing came back incomplete:\n" + text)
    section, hashes, env, skills = None, {}, set(), set()
    for line in text.splitlines():
        if line.startswith("## "):
            section = line[3:].strip()
            continue
        if not line.strip():
            continue
        if section == "files":
            digest, _, path = line.partition("  ")
            hashes[path.strip()] = digest.strip()
        elif section == "env":
            env.add(line.strip())
        elif section == "skills":
            skills.add(line.strip())
    return HostState(hashes, env, skills)


# ---------------------------------------------------------------- diff and plan


@dataclass
class Diff:
    comp: Component
    changed: list[str]
    missing: list[str]
    extra: list[str]

    @property
    def clean(self) -> bool:
        return not (self.changed or self.missing or self.extra)

    @property
    def absent(self) -> bool:
        """Nothing of this component is on the host: a first install."""
        return len(self.missing) == len(self.comp.files)


def diff(comp: Component, local: dict[str, str], host: dict[str, str]) -> Diff:
    ours = {p: h for p, h in host.items() if comp.owns(p)}
    changed = sorted(p for p in local if p in ours and ours[p] != local[p])
    missing = sorted(p for p in local if p not in ours)
    extra = sorted(p for p in ours if p not in local)
    return Diff(comp, changed, missing, extra)


@dataclass
class Plan:
    copy: list[tuple[str, str]]  # (repo path, host path)
    remove: list[str]
    daemon_reload: bool
    restart_gateway: bool
    first_install_run: list[str]
    first_install_manual: list[str]

    @property
    def empty(self) -> bool:
        return not (self.copy or self.remove or self.first_install_run)


def make_plan(diffs: list[Diff]) -> Plan:
    copy, remove, run, manual = [], [], [], []
    reload = restart = False
    for d in diffs:
        if d.clean:
            continue
        for dest in d.changed + d.missing:
            copy.append((d.comp.files[dest], dest))
        remove.extend(d.extra)
        touched = d.changed + d.missing + d.extra
        if any(p.startswith(UNIT_DIR + "/") for p in touched):
            reload = True
        if d.comp.kind == "skill":
            restart = True
        if d.absent:
            run.extend(d.comp.first_install_run)
            manual.extend(d.comp.first_install_manual)
    return Plan(copy, remove, reload, restart, run, manual)


def env_gaps(comp: Component, present: set[str]) -> tuple[list[str], list[str]]:
    return ([k for k in comp.env if k not in present], [k for k in comp.env_optional if k not in present])


# ---------------------------------------------------------------- talking to the host


def ssh(host: str, script: str, *, check: bool = True) -> subprocess.CompletedProcess:
    proc = subprocess.run(
        ["ssh", "-o", "BatchMode=yes", host, "bash -s"],
        input=script.encode(), capture_output=True,
    )
    if check and proc.returncode != 0:
        raise SystemExit(f"ssh {host} failed ({proc.returncode}):\n{proc.stderr.decode()}{proc.stdout.decode()}")
    return proc


def host_state(host: str, comps: list[Component]) -> HostState:
    return parse_listing(ssh(host, listing_script(comps)).stdout.decode())


def tar_bytes(copy: list[tuple[str, str]], repo: Path = REPO) -> bytes:
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w", format=tarfile.PAX_FORMAT) as tar:
        for src, dest in copy:
            info = tar.gettarinfo(str(repo / src), arcname=dest)
            info.uid = info.gid = 0
            info.uname = info.gname = ""
            info.mode = 0o755 if info.mode & 0o111 else 0o644
            with open(repo / src, "rb") as fh:
                tar.addfile(info, fh)
    return buf.getvalue()


def push(host: str, copy: list[tuple[str, str]]) -> None:
    proc = subprocess.run(
        ["ssh", "-o", "BatchMode=yes", host, 'tar -xf - -C "$HOME"'],
        input=tar_bytes(copy), capture_output=True,
    )
    if proc.returncode != 0:
        raise SystemExit(f"copy failed:\n{proc.stderr.decode()}")


def quote(path: str) -> str:
    if not re.fullmatch(r"[A-Za-z0-9._/@+-]+", path):
        raise SystemExit(f"refusing an unusual path: {path!r}")
    return path


# ---------------------------------------------------------------- reporting


def report(diffs: list[Diff], state: HostState, comps: dict[str, Component]) -> bool:
    """Prints what differs and what env keys are missing. True when all in sync."""
    in_sync = True
    for d in diffs:
        req, opt = env_gaps(d.comp, state.env)
        status = "in sync" if d.clean else "OUT OF DATE" if not d.absent else "NOT INSTALLED"
        print(f"{d.comp.name:20} {status}")
        for p in d.changed:
            print(f"    changed   {p}")
        for p in d.missing:
            print(f"    missing   {p}")
        for p in d.extra:
            print(f"    extra     {p}   (not shipped from the repo; install removes it)")
        if req:
            print(f"    env       MISSING required: {', '.join(req)}")
        if opt:
            print(f"    env       not set (optional): {', '.join(opt)}")
        in_sync = in_sync and d.clean
    stray = sorted(s for s in state.skills if s not in comps)
    if stray:
        print(f"\nOn the host but not in the repo (left alone): {', '.join(stray)}")
    return in_sync


def print_plan(plan: Plan, host: str) -> None:
    print(f"\nPlan for {host}:")
    for src, dest in plan.copy:
        print(f"    copy      {src} -> ~/{dest}")
    for p in plan.remove:
        print(f"    remove    ~/{p}")
    if plan.daemon_reload:
        print("    systemctl --user daemon-reload")
    for cmd in plan.first_install_run:
        print(f"    first install: {cmd}")
    if plan.restart_gateway:
        print("    hermes gateway restart  (once; drops in-flight hermes turns after they drain)")


# ---------------------------------------------------------------- commands


def cmd_check(host: str, comps: dict[str, Component], chosen: list[Component]) -> int:
    state = host_state(host, chosen)
    diffs = [diff(c, local_hashes(c), state.hashes) for c in chosen]
    return 0 if report(diffs, state, comps) else 1


def cmd_verify(host: str, comps: dict[str, Component], chosen: list[Component]) -> int:
    print("== files")
    ok = cmd_check(host, comps, chosen) == 0
    lines = ['cd "$HOME"', USER_BUS]
    for c in chosen:
        for cmd in c.verify:
            lines.append(f"if {cmd} >/tmp/eva-install-verify.out 2>&1; then echo 'ok    {c.name}: {cmd}'; "
                         f"else echo 'FAIL  {c.name}: {cmd}'; tail -5 /tmp/eva-install-verify.out | sed 's/^/        /'; fi")
        for unit in c.active_units:
            lines.append(f"s=$(systemctl --user is-active {unit}); "
                         f"[ \"$s\" = active ] && echo 'ok    {c.name}: {unit} active' || echo \"FAIL  {c.name}: {unit} $s\"")
    skills = [c.name for c in chosen if c.kind == "skill"]
    if skills:
        lines.append(f"{HERMES} skills list 2>/dev/null > /tmp/eva-install-skills.out")
        for name in skills:
            lines.append(f"grep -q '│ {name} ' /tmp/eva-install-skills.out && echo 'ok    {name}: listed by hermes' "
                         f"|| echo 'FAIL  {name}: not in hermes skills list (gateway restart?)'")
    lines.append("rm -f /tmp/eva-install-verify.out /tmp/eva-install-skills.out")
    print("\n== on the host")
    out = ssh(host, "\n".join(lines) + "\n", check=False).stdout.decode()
    print(out, end="")
    ok = ok and "FAIL" not in out
    print("\nverified" if ok else "\nVERIFY FAILED")
    return 0 if ok else 1


def cmd_install(host: str, comps: dict[str, Component], chosen: list[Component], yes: bool) -> int:
    state = host_state(host, chosen)
    diffs = [diff(c, local_hashes(c), state.hashes) for c in chosen]
    report(diffs, state, comps)
    plan = make_plan(diffs)
    if plan.empty:
        print("\nNothing to install.")
        return 0
    print_plan(plan, host)
    if not yes:
        print("\nNothing changed. Re-run with --yes to apply.")
        return 2
    for d in diffs:
        req, _ = env_gaps(d.comp, state.env)
        if req and not d.clean:
            print(f"\nNote: {d.comp.name} needs {', '.join(req)} in ~/.hermes/.env (managed by hand).")

    if plan.copy:
        push(host, plan.copy)
        print(f"\ncopied {len(plan.copy)} file(s)")
    if plan.remove:
        mirrors = sorted({d.comp.mirror for d in diffs if d.extra and d.comp.mirror})
        script = 'cd "$HOME"\nrm -f -- ' + " ".join(quote(p) for p in plan.remove) + "\n"
        script += "".join(f"find {quote(m)} -mindepth 1 -type d -empty -delete\n" for m in mirrors)
        ssh(host, script)
        print(f"removed {len(plan.remove)} file(s)")
    if plan.daemon_reload or plan.first_install_run:
        script = "\n".join(['cd "$HOME"', "set -e", USER_BUS]
                           + (["systemctl --user daemon-reload"] if plan.daemon_reload else [])
                           + plan.first_install_run) + "\n"
        print(ssh(host, script).stdout.decode(), end="")
        if plan.daemon_reload:
            print("systemd reloaded")
        for cmd in plan.first_install_run:
            print(f"ran: {cmd}")
    if plan.restart_gateway:
        print("restarting the gateway (waits for in-flight turns to drain) ...", flush=True)
        proc = ssh(host, f"{HERMES} gateway restart\n", check=False)
        print(proc.stdout.decode()[-800:], proc.stderr.decode()[-800:], sep="")
        if proc.returncode != 0:
            print("GATEWAY RESTART FAILED")
            return 1
    for note in plan.first_install_manual:
        print(f"\nBy hand: {note}")
    print()
    return cmd_verify(host, comps, chosen)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0], formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--host", help="ssh host (default: manifest.json's host)")
    sub = ap.add_subparsers(dest="cmd", required=True)
    for name in ("check", "verify"):
        p = sub.add_parser(name)
        p.add_argument("names", nargs="*", help="components (default: all)")
    p = sub.add_parser("install")
    p.add_argument("names", nargs="+", help="components, or 'all'")
    p.add_argument("--yes", action="store_true", help="apply the plan (otherwise it is only printed)")
    sub.add_parser("list")
    args = ap.parse_args(argv)

    manifest = json.loads(MANIFEST.read_text())
    comps = load_components(REPO, manifest)
    host = args.host or manifest["host"]
    if args.cmd == "list":
        for c in comps.values():
            print(f"{c.name:20} {c.kind:6} {len(c.files)} file(s)")
        return 0
    chosen = select(comps, args.names)
    if args.cmd == "check":
        return cmd_check(host, comps, chosen)
    if args.cmd == "verify":
        return cmd_verify(host, comps, chosen)
    return cmd_install(host, comps, chosen, args.yes)


if __name__ == "__main__":
    sys.exit(main())
