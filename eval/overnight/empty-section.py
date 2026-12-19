"""Supplementary, not a frozen endpoint. Only replay reviewed patches in a trusted checkout."""

import subprocess as sp
import tempfile

from replay import P, command, extract, revisions, root
from totals import rows

probe = """
test('a previously saved empty group remains after taking back its only addition', async t => {
  const f = fixture(t);
  mkdirSync(f.cwd + '/.pi');
  writeFileSync(f.repo, JSON.stringify({checks: {}}));
  await f.command('init');
  await f.call('setup_project', {static: 'make check', tests: ['spec/**']});
  assert.match(await f.call('setup_project', {restore: ['static']}), /review project/);
  await f.review('project', ['r','y']);
  assert.deepEqual(JSON.parse(readFileSync(f.repo,'utf8')), {checks:{}, paths:{tests:['spec/**']}});
});
"""


def check(name, patch=None):
    with tempfile.TemporaryDirectory(prefix="qa-") as folder:
        repo = P(folder) / "sample"
        repo.mkdir()
        extract(repo, "project", int(patch is None))
        if patch:
            sp.run(["git", "apply", "-"], cwd=repo, input=patch, text=True, check=True)
        (repo / "node_modules").symlink_to(root / "node_modules")
        tests = repo / "test/drafts.test.ts"
        with tests.open("a") as target:
            target.write(probe)
        result = command(
            repo,
            "node",
            "--import",
            "tsx",
            "--test",
            "--test-name-pattern=previously saved empty",
            str(tests),
        )
        assert "# tests 1" in result.stdout, result.stdout
        if result.returncode:
            assert "ERR_ASSERTION" in result.stdout and "checks: {}" in result.stdout, (
                result.stdout
            )
        print(name, "FAIL" if result.returncode else "pass")


check(revisions["project"][1])
for row in rows("history"):
    if row["role"] == "implementer" and row["patch"]:
        check(row["arm"], row["patch"])
