import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
    { env, encoding: "utf8" },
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
  rmSync(join(dir, "package/vendor/LICENSE.yaml"));
  repack();
  assert.throws(check, /LICENSE.yaml/);
});
