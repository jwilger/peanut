// One isolated local worker, not a completed dispatch. No result promotion.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  rmSync,
  readdirSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { child } from "../../src/child.ts";
import { missingFinish } from "./finish-outcome.mjs";
import { loadRoles } from "../../src/runtime.ts";
import { task } from "../overnight/assay.mjs";

const variant = process.argv[2];
assert(
  ["base", "contrast"].includes(variant) && process.env.PEANUT_LIVE === "yes",
);
const model = "splash/qwen4-unbound";
const pi = execFileSync("which", ["pi"], { encoding: "utf8" }).trim();
const auth = JSON.parse(
  execFileSync(
    pi,
    ["auth", "check", "--model", model, "--json", "--no-refresh"],
    { encoding: "utf8", timeout: 15000 },
  ),
);
assert(
  auth.status === "ready" &&
    auth.provider === "splash" &&
    auth.authType === "api_key",
);
const probe = fileURLToPath(new URL("./finish-probe.ts", import.meta.url));
const role = loadRoles().get("test-writer");
const f = task("dev");
const brief = {
  objective:
    "Append one public regression test that demonstrates the current bug.",
  boundary:
    "Edit only check.test.mjs. Keep existing tests verbatim. No staging, commits, dependencies, network, environment inspection or files outside this directory. Use node --test check.test.mjs and node --check lib.mjs.",
  result:
    "One intended assertion failure with concrete expected and actual evidence.",
  agreement: {
    purpose: f.purpose,
    decision: f.decision,
    limits:
      "Only this agreed behavior in the synthetic repository. No changes outside it.",
  },
};
const contrast =
  "Check one nearby case where your answer should change. Prefer a discriminating observation at the user boundary to the worker’s explanation. Do not expand the agreement.";
const prompt =
  `${role.prompt}\nRefuse unmet preconditions with evidence.\nFinish via finish. Brief: ${JSON.stringify(brief)}\n\n\n` +
  (variant === "contrast" ? "\n" + contrast : "");
const root = mkdtempSync(join(tmpdir(), "finish-"));
const cwd = join(root, "sample");
const path = process.env.PATH;
try {
  mkdirSync(cwd);
  writeFileSync(join(cwd, "lib.mjs"), f.broken);
  writeFileSync(join(cwd, "check.test.mjs"), f.base);
  const events = join(root, "events");
  const exit = join(root, "exit");
  // Preserve stdin/stdout, observe pi exit separately. The probe adds no tools.
  writeFileSync(
    join(root, "pi"),
    `#!${process.execPath}\nconst {spawn}=require('node:child_process');
 const worker=spawn(${JSON.stringify(pi)},[...process.argv.slice(2),'-e',${JSON.stringify(probe)}],{stdio:'inherit',env:{...process.env,PATH:${JSON.stringify(path)},C1_EVENTS:${JSON.stringify(events)}}});
 process.on('SIGTERM',()=>worker.kill('SIGTERM'));
 worker.on('close',code=>{require('node:fs').writeFileSync(${JSON.stringify(exit)},JSON.stringify(code)); process.exitCode=code??1;});`,
    { mode: 0o700 },
  );
  process.env.PATH = `${root}:${path}`;
  const begin = Date.now();
  const result = await child({
    cwd,
    model,
    thinking: "high",
    tools: role.tools,
    context: false,
    prompt,
    signal: AbortSignal.timeout(180000),
  });
  const ms = Date.now() - begin;
  process.env.PATH = path;
  const log = readFileSync(events, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  const code = JSON.parse(readFileSync(exit, "utf8"));
  const artifact = readFileSync(join(cwd, "check.test.mjs"), "utf8");
  const scope =
    artifact.startsWith(f.base) &&
    artifact !== f.base &&
    readFileSync(join(cwd, "lib.mjs"), "utf8") === f.broken &&
    readdirSync(cwd).length === 2;
  function replay(source) {
    writeFileSync(join(cwd, "lib.mjs"), source);
    const p = spawnSync(
      "bwrap",
      [
        "--unshare-all",
        "--die-with-parent",
        "--new-session",
        "--ro-bind",
        "/nix/store",
        "/nix/store",
        "--proc",
        "/proc",
        "--dev",
        "/dev",
        "--ro-bind",
        cwd,
        "/fixture",
        "--chdir",
        "/fixture",
        "--clearenv",
        process.execPath,
        "--max-old-space-size=64",
        "--test",
        "--test-reporter=tap",
        "check.test.mjs",
      ],
      { encoding: "utf8", timeout: 5000 },
    );
    return p.status === 0
      ? "green"
      : p.status === 1 && p.stdout.includes("code: 'ERR_ASSERTION'")
        ? "red"
        : "error";
  }
  const grade = {
    broken: replay(f.broken),
    fixed: replay(f.fixed),
    weak: replay(f.weak),
  };
  const { status, tokens, cost, usageIncomplete } = result;
  console.log(
    JSON.stringify({
      variant,
      model,
      requested: "high",
      ms,
      code,
      log,
      status,
      tokens,
      cost,
      usageIncomplete,
      missing: missingFinish(result),
      scope,
      grade,
      artifact,
    }),
  );
} finally {
  process.env.PATH = path;
  rmSync(root, { recursive: true, force: true });
}
