import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, readFile, readlink } from "node:fs/promises";
import { join, matchesGlob, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { parse } from "yaml";

export type Project = {
  checks?: Record<string, string>;
  paths?: Record<string, string[]>;
  model?: string;
  slices?: string[];
};
export type Check =
  | { run: string; expect: "pass" | "fail" }
  | { unchanged: string }
  | { only: string }
  | { teml: "check" | "approved" }
  | { git: "commit" | "clean" };

type Result = { ok: boolean; evidence: string };
const fail = (evidence: string): Result => ({ ok: false, evidence });
const execute = promisify(execFile);
const teml = fileURLToPath(new URL("../vendor/teml.mjs", import.meta.url));

async function git(cwd: string, ...args: string[]) {
  return (await execute("git", args, { cwd, maxBuffer: 32 * 1024 * 1024 }))
    .stdout;
}

async function head(cwd: string) {
  try {
    return (await git(cwd, "rev-parse", "--verify", "--quiet", "HEAD")).trim();
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === 1)
      return null;
    throw error;
  }
}

async function fingerprint(path: string) {
  const stat = await lstat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT" || error.code === "ENOTDIR") return undefined;
    throw error;
  });
  if (!stat) return "deleted";
  if (stat.isSymbolicLink()) return `link:${await readlink(path)}`;
  if (stat.isDirectory()) return "directory";
  if (!stat.isFile()) throw new Error(`Cannot snapshot ${path}`);
  return `${stat.mode}:${createHash("sha256")
    .update(await readFile(path))
    .digest("hex")}`;
}

export async function snapshot(cwd: string) {
  const files = new Map<string, string>();
  // Keep the index as well as the bytes: staging a change and restoring the
  // working copy must not hide it. NUL separators preserve unusual filenames.
  const index = await git(cwd, "ls-files", "-v", "--stage", "-z");
  let mayHideChanges = false;
  const modified = await git(
    cwd,
    "diff",
    "--relative",
    "--name-only",
    "--no-renames",
    "-z",
  );
  const others = await git(
    cwd,
    "ls-files",
    "--others",
    "--exclude-standard",
    "-z",
  );
  for (const entry of index.split("\0").filter(Boolean)) {
    const tab = entry.indexOf("\t");
    const name = entry.slice(tab + 1);
    // -v exposes skip-worktree (S) and assume-unchanged (lowercase).
    // Git's diff need not report working-tree changes for those entries.
    const tag = entry[0];
    const stage = entry.slice(2, tab);
    if (tag === "S" || /[a-z]/.test(tag) || stage.startsWith("160000 "))
      mayHideChanges = true;
    files.set(name, (files.get(name) ?? "") + stage);
  }
  // Clean tracked files already have a content hash in the index.
  for (const name of (modified + others).split("\0").filter(Boolean)) {
    const staged = files.get(name) ?? "untracked";
    files.set(name, `${staged}:${await fingerprint(join(cwd, name))}`);
  }
  return { head: await head(cwd), files, mayHideChanges };
}

function command(
  cwd: string,
  file: string,
  args: string[],
  expect: "pass" | "fail",
): Promise<Result> {
  return new Promise((resolve) => {
    execFile(
      file,
      args,
      { cwd, shell: args.length === 0 },
      (error, stdout, stderr) => {
        const code = error ? error.code : 0;
        const ok =
          expect === "pass"
            ? !error
            : typeof code === "number" && code > 0 && code < 126;
        const output = `${stdout}\n${stderr}`.trim() || error?.message || "";
        resolve({ ok, evidence: `exit ${code}: ${output.slice(-2000)}` });
      },
    );
  });
}

async function approval(path: string, names: string[]): Promise<Result> {
  if (!names.length) return fail("Missing slices");
  const model = parse(await readFile(path, "utf8"));
  if (!Array.isArray(model?.slices)) return fail("Missing model slices");
  const approved = new Map<string, boolean>();
  for (const slice of model.slices) {
    for (const [name, value] of Object.entries(slice)) {
      if (approved.has(name)) return fail(`Duplicate slice: ${name}`);
      approved.set(
        name,
        (value as { meta?: { Approved?: unknown } })?.meta?.Approved === true,
      );
    }
  }
  const missing = names.filter((name) => !approved.get(name));
  return missing.length
    ? fail(`Missing or unapproved: ${missing.join(", ")}`)
    : { ok: true, evidence: `Approved: ${names.join(", ")}` };
}

export async function check(
  cwd: string,
  baseline: Awaited<ReturnType<typeof snapshot>>,
  config: Project,
  spec: Check,
): Promise<Result> {
  try {
    if ("run" in spec) {
      const cmd = config.checks?.[spec.run];
      if (typeof cmd !== "string" || !cmd.trim())
        return fail(`Missing checks.${spec.run}`);
      return await command(cwd, cmd, [], spec.expect);
    }
    if ("teml" in spec) {
      if (!config.model) return fail("Missing model");
      if (spec.teml === "approved")
        return await approval(resolve(cwd, config.model), config.slices ?? []);
      return await command(
        cwd,
        process.execPath,
        [teml, "check", config.model],
        "pass",
      );
    }
    if ("git" in spec) {
      if (spec.git === "clean") {
        const status = await git(
          cwd,
          "status",
          "--porcelain",
          "--untracked-files=all",
        );
        return status
          ? fail(status)
          : { ok: true, evidence: "Clean working tree" };
      }
      const current = await head(cwd);
      if (!current || current === baseline.head) return fail("No new commit");
      if (baseline.head)
        await git(cwd, "merge-base", "--is-ancestor", baseline.head, current);
      return { ok: true, evidence: current };
    }
    const only = "only" in spec;
    const key = only ? spec.only : spec.unchanged;
    const patterns = config.paths?.[key];
    if (!Array.isArray(patterns) || !patterns.length)
      return fail(`Missing paths.${key}`);
    const { files } = await snapshot(cwd);
    const names = new Set([...baseline.files.keys(), ...files.keys()]);
    const violations = [...names].filter(
      (name) =>
        baseline.files.get(name) !== files.get(name) &&
        patterns.some((pattern) => matchesGlob(name, pattern)) !== only,
    );
    return violations.length
      ? fail(`Unexpected changes: ${violations.join(", ")}`)
      : { ok: true, evidence: `${only ? "only" : "unchanged"}: ${key}` };
  } catch (error) {
    return fail(String(error));
  }
}
