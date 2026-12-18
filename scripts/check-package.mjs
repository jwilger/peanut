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
for (const [dir, suffix] of [
  ["src", ".ts"],
  ["agents", ".md"],
  ["knowledge", ".md"],
]) {
  const names = readdirSync(join(root, dir)).filter((name) =>
    name.endsWith(suffix),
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
const expected = new Set(files.map((file) => `package/${file}`));
for (const [i, entry] of entries.entries()) {
  if (
    details[i].startsWith("d") &&
    /^package\/(?:(src|agents|knowledge|vendor)\/)?$/.test(entry)
  )
    continue;
  assert.ok(
    details[i].startsWith("-") && expected.delete(entry),
    `Unexpected archive member: ${entry}`,
  );
}
assert.equal(expected.size, 0, `Missing: ${[...expected].join(", ")}`);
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
assert.deepEqual(pkg.pi.extensions, ["./index.ts"]);
for (const file of files) {
  if (file === "package.json") continue;
  const contents = readFileSync(join(packed, file));
  assert.ok(
    contents.length && contents.equals(readFileSync(join(root, file))),
    `Empty or changed: ${file}`,
  );
}

// Use the checkout's installed dependencies, but only the extracted extension.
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
for (const name of ["peanut", "role"]) {
  assert.ok(
    response.data.commands.some(
      (command) =>
        command.name === name &&
        command.source === "extension" &&
        command.sourceInfo.path === join(packed, "index.ts"),
    ),
    `Missing packed command: ${name}`,
  );
}
console.log(`Loaded ${pkg.name}@${pkg.version} in pi`);
