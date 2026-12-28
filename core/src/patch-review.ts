import { execFile } from "node:child_process";
import { promisify } from "node:util";

export type Patch = {
  kind: "staged" | "head";
  from: string;
  head: string;
  tree: string;
};

const git = promisify(execFile);

async function readGit(
  cwd: string,
  signal: AbortSignal | undefined,
  ...args: string[]
) {
  return (
    await git("git", ["--no-replace-objects", ...args], { cwd, signal })
  ).stdout.trim();
}

export async function capturePatch(
  cwd: string,
  kind: Patch["kind"],
  base?: string,
  signal?: AbortSignal,
): Promise<Patch> {
  const read = (...args: string[]) => readGit(cwd, signal, ...args);
  const commit = (ref: string) =>
    read("rev-parse", "--verify", "--end-of-options", `${ref}^{commit}`);
  const head = await commit("HEAD");
  if (kind === "head") {
    if (!base?.trim()) throw Error("HEAD review needs a base commit or ref");
    const from = await commit(base.trim());
    await read("merge-base", "--is-ancestor", from, head).catch((error) => {
      if (error.code !== 1) throw error;
      throw Error("patchBase must be an ancestor of HEAD", { cause: error });
    });
    return {
      kind,
      from,
      head,
      tree: await read("rev-parse", `${head}^{tree}`),
    };
  }
  return { kind, from: head, head, tree: await read("write-tree") };
}

export async function ensurePatchUnchanged(
  cwd: string,
  patch: Patch,
  signal?: AbortSignal,
) {
  const indexChanged =
    patch.kind === "staged" &&
    (await readGit(cwd, signal, "write-tree")) !== patch.tree;
  const head = await readGit(
    cwd,
    signal,
    "rev-parse",
    "--verify",
    "HEAD^{commit}",
  );
  signal?.throwIfAborted();
  if (indexChanged || head !== patch.head)
    throw Error("Patch changed during review; inspect and review again");
}

export async function renderPatch(
  cwd: string,
  patch: Patch,
  signal?: AbortSignal,
) {
  // Compare pinned objects, never a live index, filtered display or working copy.
  const { stdout } = await git(
    "git",
    [
      "--no-replace-objects",
      "diff",
      "--no-ext-diff",
      "--no-textconv",
      "--binary",
      "--full-index",
      "--no-color",
      "--no-relative",
      "--ignore-submodules=none",
      "--submodule=short",
      patch.from,
      patch.tree,
      "--",
    ],
    { cwd, encoding: "buffer", maxBuffer: 1024 * 1024, signal },
  );
  if (!stdout.length) throw Error(`No ${patch.kind} change to review`);
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
    stdout,
  );
}
