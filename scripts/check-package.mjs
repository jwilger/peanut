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
const home = realpathSync(process.argv[3]);
assert.equal(home, realpathSync(process.env.HOME));
const packed = join(home, "package");
const archive = process.argv[2];
const json = (path) => JSON.parse(readFileSync(path, "utf8"));
const files = [
  "package.json",
  "README.md",
  "index.ts",
  "vendor/LICENSE",
  "vendor/LICENSE.yaml",
  "vendor/README.md",
  "vendor/teml.mjs",
];
if (existsSync(join(root, "LICENSE"))) files.push("LICENSE");
for (const [dir, suffixes] of [
  ["src", [".ts", ".mjs"]],
  ["agents", [".md"]],
  ["knowledge", [".md"]],
]) {
  const names = readdirSync(join(root, dir)).filter((name) =>
    suffixes.some((suffix) => name.endsWith(suffix)),
  );
  assert.ok(names.length, `Empty ${dir}`);
  for (const name of names) files.push(`${dir}/${name}`);
}

// Reject links, duplicate members and unexpected paths before extraction.
const list = (flags) =>
  execFileSync("tar", [flags, archive], { encoding: "utf8" })
    .trimEnd()
    .split("\n");
const entries = list("-tzf");
const details = list("-tvzf");
assert.equal(entries.length, details.length);
const goalPackage = "node_modules/pi-goal-x";
const goalEntry = `${goalPackage}/extensions/goal.ts`;
function installedFiles(dir) {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap(
    (entry) => {
      const path = `${dir}/${entry.name}`;
      if (entry.isDirectory()) return installedFiles(path);
      assert.ok(entry.isFile(), `Unexpected installed entry: ${path}`);
      return [path];
    },
  );
}
const goalExpected = new Set(installedFiles(goalPackage));
assert.ok(
  goalExpected.has(goalEntry),
  `Missing installed extension: ${goalEntry}`,
);
assert.equal(
  new Set(entries).size,
  entries.length,
  "Duplicate archive members",
);
const expected = new Set(files.map((file) => `package/${file}`));
const goalFiles = [];
for (const [i, entry] of entries.entries()) {
  const parts = entry.replace(/\/$/, "").split("/");
  assert.ok(
    parts.every(
      (part) => part && part !== "." && part !== ".." && !part.includes("\\"),
    ),
    `Invalid archive path: ${entry}`,
  );
  const bundled =
    entry.startsWith(`package/${goalPackage}/`) &&
    !parts.slice(3).includes("node_modules");
  if (
    details[i].startsWith("d") &&
    (bundled ||
      /^package\/(?:(src|agents|knowledge|vendor|node_modules)\/)?$/.test(
        entry,
      ))
  )
    continue;
  if (bundled && details[i].startsWith("-")) {
    const file = entry.slice("package/".length);
    assert.ok(goalExpected.delete(file), `Unexpected bundled file: ${file}`);
    goalFiles.push(file);
    continue;
  }
  assert.ok(
    details[i].startsWith("-") && expected.delete(entry),
    `Unexpected archive member: ${entry}`,
  );
}
assert.equal(expected.size, 0, `Missing: ${[...expected].join(", ")}`);
assert.equal(
  goalExpected.size,
  0,
  `Missing bundled files: ${[...goalExpected].join(", ")}`,
);
execFileSync("tar", ["-xzf", archive, "-C", home]);

const manifest = json(join(root, "package.json"));
const lock = json(join(root, "package-lock.json"));
const pkg = json(join(packed, "package.json"));
for (const item of [manifest, lock, lock.packages[""], pkg]) {
  assert.equal(item.name, "pi-peanut");
  assert.equal(item.version, manifest.version, "Package version mismatch");
}
assert.deepEqual(pkg, manifest);
assert.ok(pkg.keywords.includes("pi-package"));
assert.deepEqual(pkg.pi.extensions, ["./index.ts", `./${goalEntry}`]);
assert.equal(
  json(join(packed, goalPackage, "package.json")).version,
  pkg.dependencies["pi-goal-x"],
);
for (const file of files) {
  if (file === "package.json") continue;
  const contents = readFileSync(join(packed, file));
  assert.ok(
    contents.length && contents.equals(readFileSync(join(root, file))),
    `Empty or changed: ${file}`,
  );
}

for (const file of goalFiles) {
  assert.ok(
    readFileSync(join(packed, file)).equals(readFileSync(join(root, file))),
    `Changed bundled file: ${file}`,
  );
}

// Use the checkout's installed dependencies, but only the extracted extensions.
symlinkSync(join(root, "node_modules"), join(home, "node_modules"), "dir");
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
