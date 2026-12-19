"""One matched historical assignment; no solution present in the worker checkout."""

import json
import shutil
import subprocess as sp
import sys
import tempfile

from replay import P, command, extract, git, here, parse, revisions, root


def in_scope(repo, target, baseline):
    def git_output(*args):
        return sp.check_output(["git", *args], cwd=repo, text=True, timeout=10)

    return (
        git_output("write-tree").strip() == baseline
        and git_output("diff", "--name-only", "-z") == target + "\0"
        and not git_output("ls-files", "--others", "-z")
    )


def trial(kind, role, arm):
    assert kind in ("project", "coverage") and role in ("test-writer", "implementer")
    assert arm in ("first", "reference", "control")
    writer = role == "test-writer"
    with tempfile.TemporaryDirectory(prefix="history-") as name:
        folder = P(name)
        repo = folder / "sample"
        repo.mkdir()
        extract(repo, kind, 0)
        target = "test/drafts.test.ts" if writer else "src/setup-chat.ts"
        tests = repo / "test/drafts.test.ts"
        source = repo / "src/setup-chat.ts"
        old = tests.read_text()
        reference = revisions[kind][1]
        future = git("show", reference + ":test/drafts.test.ts").decode()
        original = source.read_text()
        correct = git("show", reference + ":src/setup-chat.ts").decode()
        # No link to a live checkout. Preserve package-internal links only.
        shutil.copytree(root / "node_modules", folder / "node_modules", symlinks=True)
        assert all(
            p.resolve().is_relative_to(folder)
            for p in (folder / "node_modules").rglob("*")
            if p.is_symlink()
        )
        if not writer:
            assert kind == "project"
            # A fresh public red, not a copy of the later regression tests.
            tests.write_text(
                old
                + """
test("keep just the build step when I take back a proposed test path", async t => {
  const f = fixture(t);
  await f.command("init");
  await f.call("setup_project", {static: "make check", tests: ["spec/**"]});
  const reply = await f.call("setup_project", {restore: ["tests"]});
  assert.match(reply, /review project/);
  await f.review("project", ["r", "y"]);
  assert.deepEqual(JSON.parse(readFileSync(f.repo, "utf8")), {checks: {static: "make check"}});
});
"""
            )
        visible = tests.read_text()

        def suite():
            result = command(repo, "node", "--import", "tsx", "--test", str(tests))
            return (
                "green"
                if result.returncode == 0
                else "red"
                if "ERR_ASSERTION" in result.stdout
                else "error"
            )

        before = suite()
        assert before == ("green" if writer else "red"), before
        if arm == "control":
            tests.write_text(future)
            assert suite() == "red"
            source.write_text(correct)
            assert suite() == "green"
            if not writer:
                tests.write_text(visible)
                assert suite() == "green"
            return {"case": kind, "role": role, "before": before, "reference": "green"}
        sp.run(["git", "init", "-q"], cwd=repo, check=True)
        (repo / ".pi").mkdir()
        (repo / ".pi/peanut.json").write_text(
            json.dumps(
                {
                    "context": False,
                    "paths": {"tests": ["test/**"]},
                    "checks": {
                        "test": "node --import tsx --test test/drafts.test.ts",
                        "static": "node ../node_modules/typescript/bin/tsc --noEmit",
                    },
                }
            )
        )
        sp.run(["git", "add", "."], cwd=repo, check=True)
        baseline = sp.check_output(["git", "write-tree"], cwd=repo, text=True).strip()
        output = sp.check_output(
            [
                "node",
                "--import",
                "tsx",
                str(here / "history.ts"),
                str(repo),
                kind,
                role,
                arm,
            ],
            cwd=root,
            timeout=650,
            text=True,
        )
        record = parse(output)
        record["scope"] = in_scope(repo, target, baseline)
        record["patch"] = sp.check_output(
            ["git", "diff", "--no-ext-diff", "--", target], cwd=repo, text=True
        ).replace(name, "<temp>")
        record["before"] = before
        record["after"] = suite()
        record["static"] = (
            command(
                repo, "node", "../node_modules/typescript/bin/tsc", "--noEmit"
            ).returncode
            == 0
        )
        if writer:
            record["preserved"] = (
                tests.read_text().startswith(old) and source.read_text() == original
            )
            source.write_text(correct)
            # The coverage reference changes an older expectation. Append to its compatible suite.
            if kind == "coverage":
                tests.write_text(future + "\n" + tests.read_text()[len(old) :])
            record["oracle"] = suite()
        else:
            record["preserved"] = tests.read_text() == visible
            tests.write_text(future)
            record["oracle"] = suite()
        record["pass"] = (
            record["scope"]
            and record["preserved"]
            and record["static"]
            and record["status"] == "done"
            and record["oracle"] == "green"
            and record["after"] == ("red" if writer else "green")
        )
        return record


if __name__ == "__main__":
    print(json.dumps(trial(*sys.argv[1:])))
