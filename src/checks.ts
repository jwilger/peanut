import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, readFile, readlink, realpath } from "node:fs/promises";
import { dirname, join, matchesGlob, resolve } from "node:path";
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

export async function head(cwd: string) {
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
  const index = await git(cwd, "ls-files", "--stage", "-z");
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
    files.set(name, (files.get(name) ?? "") + entry.slice(0, tab));
  }
  // Clean tracked files already have a content hash in the index.
  for (const name of (modified + others).split("\0").filter(Boolean)) {
    const staged = files.get(name) ?? "untracked";
    files.set(name, `${staged}:${await fingerprint(join(cwd, name))}`);
  }
  return { head: await head(cwd), files };
}

// A Git-clean path can have different bytes (filters, EOL normalization or
// index flags). This bounded observation is diagnostic only, not a check gate.
export async function worktreeFiles(cwd: string) {
  if (process.platform !== "linux" && process.platform !== "darwin")
    throw new Error("Cannot verify open worktree paths on this platform");
  const root = await realpath(cwd);
  async function list(...selection: string[]) {
    const { stdout } = await execute(
      "git",
      ["ls-files", ...selection, "--exclude-standard", "-z"],
      { cwd: root, encoding: "buffer", maxBuffer: 1024 * 1024 },
    );
    return new Set(
      new TextDecoder("utf-8", { fatal: true, ignoreBOM: true })
        .decode(stdout)
        .split("\0")
        .filter(Boolean),
    );
  }
  const names = await list("--cached", "--others");
  // Remember ignored names without reading their contents. Visibility can
  // change through staging or ignore rules without any edit to the file.
  const ignored = await list("--others", "--ignored").catch(() => undefined);
  if (names.size > 5000) throw new Error("Too many paths to compare");
  const files = new Map<string, string>();
  const parents = new Set<string>();
  let remaining = 64 * 1024 * 1024;
  const buffer = Buffer.allocUnsafe(64 * 1024);
  for (const name of names) {
    const path = join(root, name);
    const parent = dirname(path);
    if (!parents.has(parent)) {
      const actual = await realpath(parent).catch(
        (error: NodeJS.ErrnoException) => {
          if (error.code === "ENOENT" || error.code === "ENOTDIR")
            return undefined;
          throw error;
        },
      );
      if (actual === undefined) continue;
      if (actual !== parent)
        throw new Error("Cannot compare through a symlink");
      parents.add(parent);
    }
    const entry = await lstat(path, { bigint: true }).catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT" || error.code === "ENOTDIR")
          return undefined;
        throw error;
      },
    );
    // A missing path is absent regardless of whether its deletion is staged.
    if (!entry) continue;
    if (!entry.isFile())
      throw new Error("Cannot compare non-regular worktree path");
    const file = await open(
      path,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
    try {
      const opened = await file.stat({ bigint: true });
      const stillAtPath = async () => {
        if (
          process.platform === "linux" &&
          (await readlink(`/proc/self/fd/${file.fd}`)) !== path
        )
          return false;
        // Also match the open descriptor to the canonical worktree path.
        // This is the identity check on macOS, which lacks procfs fd links.
        if ((await realpath(path)) !== path) return false;
        const named = await lstat(path, { bigint: true });
        return (
          named.isFile() && named.dev === opened.dev && named.ino === opened.ino
        );
      };
      if (
        !opened.isFile() ||
        opened.dev !== entry.dev ||
        opened.ino !== entry.ino ||
        !(await stillAtPath())
      )
        throw new Error("Cannot confirm open worktree path");
      if (opened.size > remaining) throw new Error("Too many bytes to compare");
      const digest = createHash("sha256");
      let read = 0;
      while (read < Number(opened.size)) {
        const length = Math.min(buffer.length, Number(opened.size) - read);
        const { bytesRead } = await file.read(buffer, 0, length, read);
        if (!bytesRead) throw new Error("Worktree file shrank while reading");
        read += bytesRead;
        remaining -= bytesRead;
        digest.update(buffer.subarray(0, bytesRead));
      }
      const after = await file.stat({ bigint: true });
      if (
        after.ctimeNs !== opened.ctimeNs ||
        after.size !== opened.size ||
        !(await stillAtPath())
      )
        throw new Error("Worktree file changed while reading");
      files.set(name, `${opened.mode}:${digest.digest("hex")}`);
    } finally {
      await file.close();
    }
  }
  return { files, ignored };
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

export type Integration = { source: string; before: string; result: string };

// The observer identifies the actual target update. Git independently proves
// that it contains the reviewed change, including concurrent target edits.
async function integrated(
  cwd: string,
  base: string | null,
  current: string,
  proof: Integration,
): Promise<Result> {
  const { source, before, result } = proof;
  if (
    current !== result ||
    ![source, before, result].every((id) =>
      /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(id),
    )
  )
    return fail("Check out the exact integration result before verifying");
  if (base) await git(cwd, "merge-base", "--is-ancestor", base, source);
  await git(cwd, "merge-base", "--is-ancestor", before, result);
  const expected = (
    await git(cwd, "merge-tree", "--write-tree", before, source)
  ).trim();
  const tree = async (id: string) =>
    (await git(cwd, "rev-parse", `${id}^{tree}`)).trim();
  if (expected !== (await tree(result)) || expected === (await tree(before)))
    return fail("Integration does not deliver the reviewed change");
  return {
    ok: true,
    evidence: `${source} integrated into ${before} as ${result}`,
  };
}

export async function check(
  cwd: string,
  baseline: Awaited<ReturnType<typeof snapshot>>,
  config: Project,
  spec: Check,
  integration?: Integration,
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
      if (current && integration)
        return await integrated(cwd, baseline.head, current, integration);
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
