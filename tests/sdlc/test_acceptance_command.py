"""Tests for `acceptance_command` in sdlc.toml: which runner `gate.py test` uses."""

import shutil
import subprocess
import sys
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]


@pytest.fixture
def repo(tmp_path):
    for rel in ("scripts", "docs/templates"):
        shutil.copytree(REPO / rel, tmp_path / rel)
    return tmp_path


def gate(repo, *args):
    p = subprocess.run([sys.executable, "scripts/gate.py", *args], cwd=repo, capture_output=True, text=True)
    return p.returncode, p.stdout + p.stderr


def approved_change(repo):
    assert gate(repo, "new", "thing")[0] == 0
    name = "0001-thing"
    folder = repo / "changes" / name
    for f in ("intent.md", "spec.md"):
        text = (folder / f).read_text().replace("Status: draft", "Status: approved", 1)
        (folder / f).write_text(text.replace("**Owner (human):** @", "**Owner (human):** @owner", 1))
    (repo / "tests" / "acceptance" / name / "check.txt").write_text("x\n")
    return name


def recorder(repo, exit_code=0):
    """A fake runner that records its arguments, so the test needs no vitest."""
    script = repo / "runner.py"
    script.write_text(
        "import sys, pathlib\n"
        "pathlib.Path('ran.txt').write_text('\\n'.join(sys.argv[1:]))\n"
        f"sys.exit({exit_code})\n"
    )
    return script


def test_configured_command_gets_the_approved_change_folders(repo):
    name = approved_change(repo)
    script = recorder(repo)
    (repo / "sdlc.toml").write_text(f'acceptance_command = ["{sys.executable}", "{script}", "--flag"]\n')
    assert gate(repo, "test")[0] == 0
    args = (repo / "ran.txt").read_text().splitlines()
    assert args[0] == "--flag"
    assert args[1].endswith(f"tests/acceptance/{name}")


def test_runner_failure_fails_the_gate(repo):
    approved_change(repo)
    script = recorder(repo, exit_code=1)
    (repo / "sdlc.toml").write_text(f'acceptance_command = ["{sys.executable}", "{script}"]\n')
    assert gate(repo, "test")[0] == 1


def test_draft_changes_are_not_run(repo):
    assert gate(repo, "new", "thing")[0] == 0
    script = recorder(repo)
    (repo / "sdlc.toml").write_text(f'acceptance_command = ["{sys.executable}", "{script}"]\n')
    code, out = gate(repo, "test")
    assert code == 0 and "No approved changes" in out
    assert not (repo / "ran.txt").exists()


@pytest.mark.parametrize("bad", ['acceptance_command = "npx vitest"', "acceptance_command = []", 'acceptance_command = [""]'])
def test_invalid_setting_falls_back_to_pytest(repo, bad):
    sys.path.insert(0, str(repo / "scripts"))
    try:
        import importlib
        import gate as g
        importlib.reload(g)
        g.SETTINGS = repo / "sdlc.toml"
        (repo / "sdlc.toml").write_text(bad + "\n")
        assert g.acceptance_command() == [sys.executable, "-m", "pytest", "-q"]
    finally:
        sys.path.remove(str(repo / "scripts"))


def test_missing_runner_is_reported(repo):
    approved_change(repo)
    (repo / "sdlc.toml").write_text('acceptance_command = ["no-such-runner-xyz"]\n')
    code, out = gate(repo, "test")
    assert code == 2 and "Could not run the acceptance command" in out
