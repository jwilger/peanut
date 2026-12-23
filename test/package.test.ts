import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  cpSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const manifest = JSON.parse(readFileSync("package.json", "utf8"));

test("public pi package identifies its provenance repository", () => {
  assert.equal(manifest.name, "pi-peanut");
  assert.equal(manifest.license, "MIT");
  assert.match(readFileSync("LICENSE", "utf8"), /^MIT License/);
  assert.notEqual(manifest.private, true);
  assert.equal(manifest.publishConfig.access, "public");
  assert.equal(manifest.publishConfig.provenance, true);
  assert.equal(
    manifest.repository.url,
    "git+https://github.com/jwilger/peanut.git",
  );
});

function packRoot(dir: string) {
  if (!lstatSync("node_modules").isSymbolicLink()) return process.cwd();
  // Nix symlinks the checkout's dependencies into a read-only store. npm 11
  // needs a real node_modules directory at the package root to pack a bundle.
  const root = join(dir, "source");
  mkdirSync(join(root, "node_modules"), { recursive: true });
  for (const path of [
    "package.json",
    "package-lock.json",
    "README.md",
    "LICENSE",
    ...manifest.files,
  ]) {
    cpSync(path, join(root, path), { recursive: true });
  }
  const goal = "node_modules/pi-goal-x";
  cpSync(goal, join(root, goal), { recursive: true, dereference: true });
  execFileSync("chmod", ["-R", "u+w", root]);
  return root;
}

test("the npm tarball loads in pi and the checker rejects altered packages", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "peanut pack-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const env = { PATH: process.env.PATH, HOME: dir };
  const filename = execFileSync(
    "npm",
    [
      "pack",
      "--offline",
      "--ignore-scripts",
      "--silent",
      "--pack-destination",
      dir,
    ],
    { cwd: packRoot(dir), env, encoding: "utf8", timeout: 30000 },
  ).trim();
  const archive = join(dir, filename);
  const check = () =>
    execFileSync("bash", ["scripts/check-package.sh", archive], {
      env,
      encoding: "utf8",
      stdio: "pipe",
      timeout: 30000,
    });
  assert.match(check(), /Loaded pi-peanut/);

  execFileSync("tar", ["-xzf", archive, "-C", dir]);
  const repack = () =>
    execFileSync("tar", ["-czf", archive, "-C", dir, "package"]);
  const file = join(dir, "package/package.json");
  writeFileSync(
    file,
    JSON.stringify({ ...manifest, version: "0.0.0-invalid" }),
  );
  repack();
  assert.throws(check, /version/i);
  writeFileSync(file, JSON.stringify(manifest));
  const extra = join(dir, "package/.env");
  writeFileSync(extra, "not for publication");
  repack();
  assert.throws(check, /Unexpected archive member: package\/\.env/);
  rmSync(extra);
  const shell = join(dir, "package/node_modules/pi-goal-x/dist/shell.js");
  const original = readFileSync(shell);
  rmSync(shell);
  repack();
  assert.throws(check, /Missing bundled files: .*dist\/shell\.js/);
  writeFileSync(shell, original);
  rmSync(join(dir, "package/vendor/LICENSE.yaml"));
  repack();
  assert.throws(check, /LICENSE.yaml/);
});
