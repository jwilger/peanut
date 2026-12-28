import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const piManifest = JSON.parse(readFileSync("packages/pi/package.json", "utf8"));
const opencodeManifest = JSON.parse(
  readFileSync("packages/opencode/package.json", "utf8"),
);

test("public pi and OpenCode packages identify their provenance repository", () => {
  for (const [manifest, name, directory] of [
    [piManifest, "pi-peanut", "packages/pi"],
    [opencodeManifest, "opencode-peanut", "packages/opencode"],
  ] as const) {
    assert.equal(manifest.name, name);
    assert.equal(manifest.license, "MIT");
    assert.match(readFileSync(`${directory}/LICENSE`, "utf8"), /^MIT License/);
    assert.notEqual(manifest.private, true);
    assert.equal(manifest.publishConfig.access, "public");
    assert.equal(manifest.publishConfig.provenance, true);
    assert.equal(
      manifest.repository.url,
      "git+https://github.com/jwilger/peanut.git",
    );
    assert.equal(manifest.repository.directory, directory);
  }
});

function stagePackRoot(
  dir: string,
  pkgDir: string,
  manifest: { files: string[]; bundledDependencies?: string[] },
) {
  const root = join(dir, "source");
  mkdirSync(join(root, "node_modules"), { recursive: true });
  for (const file of ["package.json", ...manifest.files]) {
    cpSync(join(pkgDir, file), join(root, file), { recursive: true });
  }
  for (const dep of manifest.bundledDependencies ?? []) {
    if (dep === "peanut-core") {
      const dest = join(root, "node_modules", "peanut-core");
      mkdirSync(dest, { recursive: true });
      for (const path of [
        "package.json",
        "src",
        "agents",
        "knowledge",
        "vendor",
      ]) {
        cpSync(join("core", path), join(dest, path), { recursive: true });
      }
    } else {
      cpSync(join("node_modules", dep), join(root, "node_modules", dep), {
        recursive: true,
        dereference: true,
      });
    }
  }
  execFileSync("chmod", ["-R", "u+w", root]);
  return root;
}

test("the pi-peanut tarball loads in pi and the checker rejects altered packages", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "peanut-pi-pack-"));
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
    {
      cwd: stagePackRoot(dir, "packages/pi", piManifest),
      env,
      encoding: "utf8",
      timeout: 30000,
    },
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
    JSON.stringify({ ...piManifest, version: "0.0.0-invalid" }),
  );
  repack();
  assert.throws(check, /version/i);
  writeFileSync(file, JSON.stringify(piManifest));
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
  rmSync(join(dir, "package/node_modules/peanut-core/vendor/LICENSE.yaml"));
  repack();
  assert.throws(check, /LICENSE.yaml/);
});

test("the opencode-peanut tarball loads and the checker rejects altered packages", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "peanut-opencode-pack-"));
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
    {
      cwd: stagePackRoot(dir, "packages/opencode", opencodeManifest),
      env,
      encoding: "utf8",
      timeout: 30000,
    },
  ).trim();
  const archive = join(dir, filename);
  const check = () =>
    execFileSync("bash", ["scripts/check-opencode-package.sh", archive], {
      env,
      encoding: "utf8",
      stdio: "pipe",
      timeout: 30000,
    });
  assert.match(check(), /Loaded opencode-peanut/);

  execFileSync("tar", ["-xzf", archive, "-C", dir]);
  const repack = () =>
    execFileSync("tar", ["-czf", archive, "-C", dir, "package"]);
  const extra = join(dir, "package/.env");
  writeFileSync(extra, "not for publication");
  repack();
  assert.throws(check, /Unexpected archive member: package\/\.env/);
  rmSync(extra);
  rmSync(join(dir, "package/node_modules/peanut-core/vendor/LICENSE.yaml"));
  repack();
  assert.throws(check, /LICENSE.yaml/);
});
