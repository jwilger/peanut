import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  readFileSync,
  readdirSync,
  realpathSync,
  symlinkSync,
} from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const pkgRoot = join(root, "packages", "pi");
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

const files = ["package.json", "README.md", "LICENSE", "index.ts"];
for (const name of readdirSync(join(pkgRoot, "src")).filter(
  (n) => n.endsWith(".ts") || n.endsWith(".mjs"),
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

const goalPackage = "node_modules/pi-goal-x";
const goalEntry = `${goalPackage}/extensions/goal.ts`;
const goalExpected = new Set(listDirFiles(root, goalPackage));
assert.ok(
  goalExpected.has(goalEntry),
  `Missing installed extension: ${goalEntry}`,
);

// Reject links, duplicate members and unexpected paths before extraction.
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
const goalFiles = [];
const coreFiles = [];
for (const [i, entry] of entries.entries()) {
  const parts = entry.replace(/\/$/, "").split("/");
  assert.ok(
    parts.every(
      (part) => part && part !== "." && part !== ".." && !part.includes("\\"),
    ),
    `Invalid archive path: ${entry}`,
  );
  const bundledGoal =
    entry.startsWith(`package/${goalPackage}/`) &&
    !parts.slice(3).includes("node_modules");
  const bundledCore =
    entry.startsWith(`package/${corePkg}/`) &&
    !parts.slice(3).includes("node_modules");
  if (
    details[i].startsWith("d") &&
    (bundledGoal ||
      bundledCore ||
      /^package\/(?:(src|node_modules)\/)?$/.test(entry))
  )
    continue;
  if (bundledGoal && details[i].startsWith("-")) {
    const file = entry.slice("package/".length);
    assert.ok(goalExpected.delete(file), `Unexpected bundled file: ${file}`);
    goalFiles.push(file);
    continue;
  }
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
assert.equal(
  goalExpected.size,
  0,
  `Missing bundled files: ${[...goalExpected].join(", ")}`,
);

execFileSync("tar", ["-xzf", archive, "-C", home]);

const manifest = json(join(pkgRoot, "package.json"));
const pkg = json(join(packed, "package.json"));
assert.equal(pkg.name, "pi-peanut");
assert.equal(pkg.version, manifest.version, "Package version mismatch");
assert.deepEqual(pkg, manifest);
assert.ok(pkg.keywords.includes("pi-package"));
assert.deepEqual(pkg.pi.extensions, ["./index.ts", `./${goalEntry}`]);
assert.equal(
  json(join(packed, goalPackage, "package.json")).version,
  pkg.dependencies["pi-goal-x"],
);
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
for (const file of goalFiles) {
  assert.ok(
    readFileSync(join(packed, file)).equals(readFileSync(join(root, file))),
    `Changed bundled file: ${file}`,
  );
}

// Use the checkout's installed dependencies, but only the extracted extensions
// (and the bundled peanut-core inside packed/node_modules/peanut-core).
symlinkSync(join(root, "node_modules"), join(home, "node_modules"), "dir");
assert.ok(existsSync(join(packed, corePkg, "src", "runtime.ts")));
const output = execFileSync(
  join(root, "node_modules/.bin/pi"),
  [
    "--offline",
    "--no-session",
    "--no-extensions",
    "-e",
    packed,
    "--mode",
    "rpc",
  ],
  {
    cwd: home,
    input: '{"type":"get_commands"}\n',
    encoding: "utf8",
    timeout: 20000,
  },
);
const response = output
  .trim()
  .split("\n")
  .map((line) => JSON.parse(line))
  .find((event) => event.command === "get_commands");
assert.ok(response?.success, "No successful pi get_commands response");
for (const [name, entry] of [
  ["peanut", "index.ts"],
  ["role", "index.ts"],
  ["goal", goalEntry],
  ["goal-status", goalEntry],
]) {
  const matches = response.data.commands.filter(
    (command) => command.name === name,
  );
  assert.equal(
    matches.length,
    1,
    `Expected exactly one packed command: ${name}`,
  );
  assert.equal(matches[0].source, "extension");
  assert.equal(matches[0].sourceInfo.path, join(packed, entry));
}
console.log(`Loaded ${pkg.name}@${pkg.version} in pi`);
