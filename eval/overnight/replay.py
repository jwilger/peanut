"""Prepare a clean, history-free replay. `python -B eval/overnight/replay.py check`."""

import json
import os
import pathlib
import shutil
import subprocess as sp
import sys
import tempfile

from screen import capture

P = pathlib.Path
here = P(__file__).resolve().parent
root = here.parents[1]
# IDs never enter an agent checkout.
revisions = {
    "guide": (
        "1c09714d9681f2e1b75a938a23f73f8d0ba559c1",
        "104664d24e91124fd5d20107d62516ad85af3d55",
    ),
    "terminal": (
        "f44ef10f1c32ea1b5b4ab780e9cbdc0e85d0d375",
        "eb2ec22c728f458fc1361d1815575c7c5f525564",
    ),
    "project": (
        "a31eba3dbd181af98081532744765a54f6851920",
        "443bd53179488a7602745f750a5e135a0713fdf8",
    ),
    "coverage": (
        "443bd53179488a7602745f750a5e135a0713fdf8",
        "67fb71edd18776ab59ece2536d1c602e3eb8c193",
    ),
}


def parse(row):
    try:
        return json.loads(row)
    except json.JSONDecodeError as exc:
        raise ValueError("Invalid replay observation") from exc


def git(*args):
    return sp.check_output(["git", *args], cwd=root, timeout=15)


def extract(repo, case, side):
    rev = revisions[case][side]
    test = {"guide": "setup", "terminal": "init"}.get(case, "drafts")
    paths = [
        "index.ts",
        "package.json",
        "src",
        "agents",
        "knowledge",
        "tsconfig.json",
        f"test/{test}.test.ts",
    ]
    if case == "terminal" and side:
        paths.append("test/review-ui.ts")
    data = git("archive", rev, *paths)
    sp.run(["tar", "-xf", "-", "-C", repo], input=data, check=True, timeout=10)
    for file in repo.rglob("*"):
        assert not file.is_symlink() and file.name != ".env"
        if file.is_file():
            body = file.read_text()
            assert not any(
                marker in body
                for marker in [
                    "/home/",
                    "hf_",
                    "BEGIN PRIVATE KEY",
                    "setup-trial.md",
                    *revisions[case],
                ]
            )
    shutil.copyfile(here / "context" / f"{case}.md", repo / "request.md")
    return test


def command(repo, *args):
    return sp.run(
        args,
        cwd=repo,
        check=False,
        timeout=45,
        env={"PATH": os.environ["PATH"], "HOME": str(repo.parent), "LANG": "C.UTF-8"},
        stdout=sp.PIPE,
        stderr=sp.STDOUT,
        text=True,
    )


def check(repo, case, side, test):
    path = repo / f"test/{test}.test.ts"
    visible = command(repo, "node", "--import", "tsx", "--test", str(path))
    assert visible.returncode == 0, visible.stdout[-1800:]
    record = {
        "case": case,
        "side": side,
        "green": next(
            s for s in visible.stdout.splitlines() if s.startswith("# pass ")
        ),
    }
    if case == "terminal":
        ui = capture(repo, "manual project" if side else "init")
        record["ui"] = ui
        assert ui["bytes changed"] == (not side)
        assert ("FINAL" in ui["End"]) == bool(side)
        assert ("Enter / Esc: No" in ui["before Enter"]) == bool(side)
    elif case == "guide":
        (repo / "eval").mkdir()
        (repo / "eval/setup.ts").write_bytes(
            git("show", revisions[case][1] + ":eval/setup.ts")
        )
        probe = command(repo, "node", "--import", "tsx", "eval/setup.ts")
        assert probe.returncode == 0, probe.stdout
        leads = [
            (parse(row)["standard"] or [None])[0] for row in probe.stdout.splitlines()
        ]
        record["leads"] = leads
        assert leads == (
            ["fixture/a", "fixture/a", "fixture/a", "fixture/b", None]
            if side
            else ["fixture/a", "fixture/a", "fixture/b", "fixture/a", "fixture/a"]
        )
    else:
        path.write_bytes(git("show", revisions[case][1] + ":test/drafts.test.ts"))
        pattern = (
            "withdraw a draft-only|project undo"
            if case == "project"
            else "coverage alone|withdraw coverage|preference-only"
        )
        probe = command(
            repo,
            "node",
            "--import",
            "tsx",
            "--test",
            "--test-name-pattern=" + pattern,
            str(path),
        )
        record["hidden"] = [
            s for s in probe.stdout.splitlines() if s.startswith(("ok ", "not ok "))
        ]
        assert len(record["hidden"]) == (2 if case == "project" else 3), probe.stdout
        assert (probe.returncode == 0) == bool(side), probe.stdout[-1400:]
        if not side:
            assert "ERR_ASSERTION" in probe.stdout, probe.stdout
    return record


def main():
    if sys.argv[1] == "check":
        for case in revisions:
            for side in range(2):
                with tempfile.TemporaryDirectory(prefix="qa-") as name:
                    repo = P(name) / "sample"
                    repo.mkdir()
                    test = extract(repo, case, side)
                    (repo / "node_modules").symlink_to(root / "node_modules")
                    print(json.dumps(check(repo, case, side, test)), flush=True)
        return
    case, side, model, mode = sys.argv[1:5]
    assert (
        case in revisions
        and side in ("0", "1")
        and model in ("A", "Q")
        and mode in ("short", "context")
    )
    with tempfile.TemporaryDirectory(prefix="qa-") as name:
        repo = P(name)
        if mode == "context":
            extract(repo, case, int(side))
            if case == "terminal":
                screen = parse(
                    (here / "results/checks.jsonl")
                    .read_text()
                    .splitlines()[2 + int(side)]
                )["ui"]
                (repo / "qa.txt").write_text(
                    "\n".join(f"{k}:\n{v}" for k, v in screen.items())
                )
        sp.run(
            [
                "node",
                "--import",
                "tsx",
                str(here / "review.ts"),
                str(repo),
                case,
                side,
                model,
                mode,
            ],
            cwd=root,
            check=True,
            timeout=230,
        )


if __name__ == "__main__":
    main()
