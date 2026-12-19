"""Offline negative controls for an unborn Git branch with a staged fixture."""

import runpy
import subprocess as sp
import tempfile
from pathlib import Path

scope = runpy.run_path(str(Path(__file__).with_name("work-replay.py")))["in_scope"]
with tempfile.TemporaryDirectory() as tmp:
    repo = Path(tmp)

    def git(*args):
        return sp.check_output(["git", *args], cwd=repo, text=True).strip()

    git("init", "-q")
    for name in ["target", "other"]:
        (repo / name).write_text("before")
    git("add", ".")
    baseline = git("write-tree")
    assert not scope(repo, "target", baseline)
    (repo / "target").write_text("after")
    assert scope(repo, "target", baseline)
    (repo / "new").write_text("extra")
    assert not scope(repo, "target", baseline)
    (repo / "new").unlink()
    (repo / "other").write_text("extra")
    assert not scope(repo, "target", baseline)
    git("add", "other")
    assert not scope(repo, "target", baseline)
    print("Only the intended unstaged change passed.")
