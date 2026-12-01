import io
import json
import tarfile
import tempfile
import unittest
from pathlib import Path

import install
from install import diff, env_gaps, listing_script, load_components, make_plan, parse_listing, shipped

MANIFEST = {
    "host": "example",
    "skills": {"eva-a": {"env": ["TOKEN"], "env_optional": ["URL"]}},
    "components": {
        "poller": {
            "files": {
                "hermes/poller/eva_poll.py": ".hermes/eva-poll/eva_poll.py",
                "hermes/poller/eva-poll.timer": ".config/systemd/user/eva-poll.timer",
            },
            "env": ["API_SERVER_KEY"],
            "verify": ["python3 ~/.hermes/eva-poll/eva_poll.py --help"],
            "active_units": ["eva-poll.timer"],
            "first_install": {"run": ["systemctl --user enable --now eva-poll.timer"], "manual": ["set cursors"]},
        }
    },
}


def write(root: Path, rel: str, text: str = "x") -> None:
    p = root / rel
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(text)


class Repo(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        write(self.root, "hermes/skills/eva-a/SKILL.md", "a")
        write(self.root, "hermes/skills/eva-a/scripts/eva_a.py", "print()")
        write(self.root, "hermes/skills/eva-a/scripts/test_eva_a.py")
        write(self.root, "hermes/skills/eva-a/scripts/__pycache__/eva_a.cpython-312.pyc")
        write(self.root, "hermes/skills/eva-b/SKILL.md", "b")
        write(self.root, "hermes/skills/other/SKILL.md")  # not eva-*: not ours
        write(self.root, "hermes/poller/eva_poll.py", "poll")
        write(self.root, "hermes/poller/eva-poll.timer", "timer")
        self.comps = load_components(self.root, MANIFEST)

    def tearDown(self):
        self.tmp.cleanup()

    def local(self, name):
        return install.local_hashes(self.comps[name], self.root)


class LoadTest(Repo):
    def test_skills_found_by_layout_without_tests_or_caches(self):
        self.assertEqual(sorted(self.comps), ["eva-a", "eva-b", "poller"])
        a = self.comps["eva-a"]
        self.assertEqual(sorted(a.files), [".hermes/skills/eva-a/SKILL.md", ".hermes/skills/eva-a/scripts/eva_a.py"])
        self.assertEqual(a.mirror, ".hermes/skills/eva-a")
        self.assertEqual(a.env, ["TOKEN"])

    def test_skill_verify_defaults_to_each_script_help(self):
        self.assertEqual(self.comps["eva-a"].verify, ["python3 ~/.hermes/skills/eva-a/scripts/eva_a.py --help"])
        self.assertEqual(self.comps["eva-b"].verify, [])

    def test_manifest_component(self):
        p = self.comps["poller"]
        self.assertIsNone(p.mirror)
        self.assertEqual(p.units, ["eva-poll.timer"])
        self.assertEqual(p.files[".hermes/eva-poll/eva_poll.py"], "hermes/poller/eva_poll.py")

    def test_manifest_naming_a_missing_skill_is_an_error(self):
        bad = dict(MANIFEST, skills={"eva-zzz": {}})
        with self.assertRaises(SystemExit):
            load_components(self.root, bad)

    def test_select(self):
        self.assertEqual(len(install.select(self.comps, [])), 3)
        self.assertEqual(len(install.select(self.comps, ["all"])), 3)
        self.assertEqual([c.name for c in install.select(self.comps, ["poller", "poller"])], ["poller"])
        with self.assertRaises(SystemExit):
            install.select(self.comps, ["nope"])


class ShippedTest(unittest.TestCase):
    def test_rules(self):
        self.assertTrue(shipped(Path("SKILL.md")))
        self.assertTrue(shipped(Path("scripts/eva_x.py")))
        self.assertTrue(shipped(Path("wiki-pages.md")))
        self.assertFalse(shipped(Path("scripts/test_eva_x.py")))
        self.assertFalse(shipped(Path("scripts/__pycache__/eva_x.cpython-312.pyc")))
        self.assertFalse(shipped(Path("tests/fixture.json")))
        self.assertFalse(shipped(Path(".DS_Store")))


class DiffTest(Repo):
    def test_in_sync(self):
        d = diff(self.comps["eva-a"], self.local("eva-a"), dict(self.local("eva-a")))
        self.assertTrue(d.clean)

    def test_changed_missing_extra(self):
        local = self.local("eva-a")
        host = {
            ".hermes/skills/eva-a/SKILL.md": "different",
            ".hermes/skills/eva-a/SKILL.md.pre-asc29": "old",
            ".hermes/skills/eva-a/scripts/test_eva_a.py": "t",
            ".hermes/skills/eva-ab/SKILL.md": "a neighbour, not eva-a's",
            ".hermes/skills/eva-b/SKILL.md": "someone else's",
        }
        d = diff(self.comps["eva-a"], local, host)
        self.assertEqual(d.changed, [".hermes/skills/eva-a/SKILL.md"])
        self.assertEqual(d.missing, [".hermes/skills/eva-a/scripts/eva_a.py"])
        self.assertEqual(d.extra, [".hermes/skills/eva-a/SKILL.md.pre-asc29", ".hermes/skills/eva-a/scripts/test_eva_a.py"])
        self.assertFalse(d.absent)

    def test_files_component_never_reports_extras(self):
        host = {".hermes/eva-poll/cursors.json": "state", ".hermes/eva-poll/eva_poll.py.pre-asc90": "old"}
        d = diff(self.comps["poller"], self.local("poller"), host)
        self.assertEqual(d.extra, [])
        self.assertTrue(d.absent)


class PlanTest(Repo):
    def diffs(self, host):
        return [diff(self.comps[n], self.local(n), host) for n in ("eva-a", "eva-b", "poller")]

    def synced(self):
        host = {}
        for n in self.comps:
            host.update(self.local(n))
        return host

    def test_nothing_to_do(self):
        plan = make_plan(self.diffs(self.synced()))
        self.assertTrue(plan.empty)
        self.assertFalse(plan.restart_gateway)
        self.assertFalse(plan.daemon_reload)

    def test_removing_a_stray_restarts_once(self):
        host = self.synced()
        host[".hermes/skills/eva-a/SKILL.md.bak"] = "x"
        host[".hermes/skills/eva-b/old.md"] = "x"
        plan = make_plan(self.diffs(host))
        self.assertEqual(plan.copy, [])
        self.assertEqual(plan.remove, [".hermes/skills/eva-a/SKILL.md.bak", ".hermes/skills/eva-b/old.md"])
        self.assertTrue(plan.restart_gateway)
        self.assertFalse(plan.daemon_reload)

    def test_poller_script_change_needs_no_restart_or_reload(self):
        host = self.synced()
        host[".hermes/eva-poll/eva_poll.py"] = "old"
        plan = make_plan(self.diffs(host))
        self.assertEqual(plan.copy, [("hermes/poller/eva_poll.py", ".hermes/eva-poll/eva_poll.py")])
        self.assertFalse(plan.restart_gateway)
        self.assertFalse(plan.daemon_reload)
        self.assertEqual(plan.first_install_run, [])

    def test_unit_change_reloads_systemd(self):
        host = self.synced()
        host[".config/systemd/user/eva-poll.timer"] = "old"
        plan = make_plan(self.diffs(host))
        self.assertTrue(plan.daemon_reload)
        self.assertFalse(plan.restart_gateway)

    def test_first_install_steps_only_when_absent(self):
        host = self.synced()
        del host[".hermes/eva-poll/eva_poll.py"]
        del host[".config/systemd/user/eva-poll.timer"]
        plan = make_plan(self.diffs(host))
        self.assertEqual(plan.first_install_run, ["systemctl --user enable --now eva-poll.timer"])
        self.assertEqual(plan.first_install_manual, ["set cursors"])
        self.assertTrue(plan.daemon_reload)


class HostListingTest(Repo):
    def test_parse(self):
        text = (
            "## files\n"
            "abc  .hermes/skills/eva-a/SKILL.md\n"
            "def  .hermes/eva-poll/eva_poll.py\n"
            "## env\nTOKEN\nAPI_SERVER_KEY\n"
            "## skills\neva-a\neva-zombie\n"
            "## end\n"
        )
        s = parse_listing(text)
        self.assertEqual(s.hashes, {".hermes/skills/eva-a/SKILL.md": "abc", ".hermes/eva-poll/eva_poll.py": "def"})
        self.assertEqual(s.env, {"TOKEN", "API_SERVER_KEY"})
        self.assertEqual(s.skills, {"eva-a", "eva-zombie"})

    def test_truncated_listing_is_an_error(self):
        with self.assertRaises(SystemExit):
            parse_listing("## files\nabc  x\n")

    def test_script_lists_mirrors_and_files_and_prints_env_names_only(self):
        script = listing_script(list(self.comps.values()))
        self.assertIn("find .hermes/skills/eva-a .hermes/skills/eva-b -type f", script)
        self.assertIn(".hermes/eva-poll/eva_poll.py", script)
        self.assertIn(".config/systemd/user/eva-poll.timer", script)
        # the env snippet prints key names, never a value
        self.assertIn("print(key.strip())", script)
        self.assertNotIn("print(value", script)

    def test_env_snippet_prints_only_non_empty_names(self):
        with tempfile.TemporaryDirectory() as home:
            (Path(home) / ".hermes").mkdir()
            (Path(home) / ".hermes" / ".env").write_text(
                "# comment\nTOKEN=secret-value\nexport URL='https://x'\nEMPTY=\nQUOTED_EMPTY=\"\"\n"
            )
            out = io.StringIO()
            import contextlib
            import os
            old = os.environ.get("HOME")
            os.environ["HOME"] = home
            try:
                with contextlib.redirect_stdout(out):
                    exec(install.ENV_NAMES_PY, {})
            finally:
                if old is None:
                    del os.environ["HOME"]
                else:
                    os.environ["HOME"] = old
            self.assertEqual(out.getvalue().split(), ["TOKEN", "URL"])
            self.assertNotIn("secret", out.getvalue())

    def test_env_gaps(self):
        self.assertEqual(env_gaps(self.comps["eva-a"], {"URL"}), (["TOKEN"], []))
        self.assertEqual(env_gaps(self.comps["eva-a"], {"TOKEN"}), ([], ["URL"]))


class TarTest(Repo):
    def test_archive_uses_host_paths(self):
        data = install.tar_bytes([("hermes/skills/eva-a/SKILL.md", ".hermes/skills/eva-a/SKILL.md")], self.root)
        with tarfile.open(fileobj=io.BytesIO(data)) as tar:
            (member,) = tar.getmembers()
            self.assertEqual(member.name, ".hermes/skills/eva-a/SKILL.md")
            self.assertEqual(member.uname, "")
            self.assertEqual(tar.extractfile(member).read(), b"a")

    def test_quote_refuses_odd_paths(self):
        self.assertEqual(install.quote(".hermes/skills/eva-a/x.md"), ".hermes/skills/eva-a/x.md")
        with self.assertRaises(SystemExit):
            install.quote("a; rm -rf ~")


class RealManifestTest(unittest.TestCase):
    def test_repo_manifest_loads_and_points_at_real_files(self):
        comps = load_components()
        self.assertIn("poller", comps)
        self.assertIn("eva-intake", comps)
        for c in comps.values():
            for dest, src in c.files.items():
                self.assertTrue((install.REPO / src).is_file(), src)
                self.assertFalse(Path(src).name.startswith("test_"), src)


if __name__ == "__main__":
    unittest.main()
