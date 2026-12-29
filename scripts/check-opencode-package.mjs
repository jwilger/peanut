import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  readFileSync,
  readdirSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const pkgRoot = join(root, "packages", "opencode");
const coreRoot = join(root, "core");
const home = realpathSync(process.argv[3]);
assert.equal(home, realpathSync(process.env.HOME));
const packed = join(home, "package");
const archive = process.argv[2];
const json = (path) => JSON.parse(readFileSync(path, "utf8"));

function listDirFiles(base, rel = "") {
  const dir = rel ? join(base, rel) : base;
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) return listDirFiles(base, path);
    assert.ok(entry.isFile(), `Unexpected entry: ${path}`);
    return [path];
  });
}

const files = ["package.json", "README.md", "LICENSE"];
for (const name of readdirSync(join(pkgRoot, "src")).filter(
  (n) => n.endsWith(".ts") || n.endsWith(".tsx"),
)) {
  files.push(`src/${name}`);
}

const corePkg = "node_modules/peanut-core";
const coreExpected = new Set([
  `${corePkg}/package.json`,
  ...["src", "agents", "knowledge", "vendor"].flatMap((dir) =>
    listDirFiles(coreRoot, dir).map((f) => `${corePkg}/${f}`),
  ),
]);

const list = (flags) =>
  execFileSync("tar", [flags, archive], { encoding: "utf8" })
    .trimEnd()
    .split("\n");
const entries = list("-tzf");
const details = list("-tvzf");
assert.equal(entries.length, details.length);
assert.equal(
  new Set(entries).size,
  entries.length,
  "Duplicate archive members",
);

const expected = new Set(files.map((file) => `package/${file}`));
const coreFiles = [];
for (const [i, entry] of entries.entries()) {
  const parts = entry.replace(/\/$/, "").split("/");
  assert.ok(
    parts.every(
      (part) => part && part !== "." && part !== ".." && !part.includes("\\"),
    ),
    `Invalid archive path: ${entry}`,
  );
  const bundledCore =
    entry.startsWith(`package/${corePkg}/`) &&
    !parts.slice(3).includes("node_modules");
  if (
    details[i].startsWith("d") &&
    (bundledCore || /^package\/(?:(src|node_modules)\/)?$/.test(entry))
  )
    continue;
  if (bundledCore && details[i].startsWith("-")) {
    const file = entry.slice("package/".length);
    assert.ok(
      coreExpected.delete(file),
      `Unexpected bundled core file: ${file}`,
    );
    coreFiles.push(file);
    continue;
  }
  assert.ok(
    details[i].startsWith("-") && expected.delete(entry),
    `Unexpected archive member: ${entry}`,
  );
}
assert.equal(expected.size, 0, `Missing: ${[...expected].join(", ")}`);
assert.equal(
  coreExpected.size,
  0,
  `Missing bundled core files: ${[...coreExpected].join(", ")}`,
);

execFileSync("tar", ["-xzf", archive, "-C", home]);

const manifest = json(join(pkgRoot, "package.json"));
const pkg = json(join(packed, "package.json"));
assert.equal(pkg.name, "opencode-peanut");
assert.equal(pkg.version, manifest.version, "Package version mismatch");
assert.deepEqual(pkg, manifest);
assert.deepEqual(pkg.exports, {
  ".": "./src/server.ts",
  "./tui": "./src/tui.tsx",
  "./rpc": "./src/rpc.ts",
});
assert.equal(
  json(join(packed, corePkg, "package.json")).version,
  pkg.dependencies["peanut-core"],
);

for (const file of files) {
  if (file === "package.json") continue;
  const contents = readFileSync(join(packed, file));
  assert.ok(
    contents.length && contents.equals(readFileSync(join(pkgRoot, file))),
    `Empty or changed: ${file}`,
  );
}
for (const file of coreFiles) {
  const rel = file.slice(`${corePkg}/`.length);
  assert.ok(
    readFileSync(join(packed, file)).equals(readFileSync(join(coreRoot, rel))),
    `Changed bundled core file: ${file}`,
  );
}

// Verify extracted server and RPC entrypoints load cleanly against bundled peanut-core.
symlinkSync(join(root, "node_modules"), join(home, "node_modules"), "dir");
const verifyScript = join(home, "verify.mjs");
writeFileSync(
  verifyScript,
  `
import assert from "node:assert/strict";
import serverPlugin from ${JSON.stringify(join(packed, "src", "server.ts"))};
import { PeanutRpc } from ${JSON.stringify(join(packed, "src", "rpc.ts"))};
assert.equal(serverPlugin.id, "peanut");
assert.equal(typeof serverPlugin.effect, "function");
assert.equal(PeanutRpc.id, "peanut");
console.log("Verified opencode-peanut server + rpc");
`,
);
const out = execFileSync(join(root, "node_modules/.bin/tsx"), [verifyScript], {
  cwd: packed,
  encoding: "utf8",
  timeout: 20000,
});
assert.match(out, /Verified opencode-peanut server \+ rpc/);
console.log(`Loaded ${pkg.name}@${pkg.version} in OpenCode check`);
