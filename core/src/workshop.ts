import { execFile } from "node:child_process";
import { constants } from "node:fs";
import fs, {
  type FileHandle,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, posix, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { createTwoFilesPatch } from "diff";
import { Type } from "typebox";
import { Value } from "typebox/value";
import { parseDocument } from "yaml";

export const workshopParameters = Type.Object(
  {
    action: Type.Union([
      Type.Literal("guide"),
      Type.Literal("example"),
      Type.Literal("check"),
      Type.Literal("render"),
      Type.Literal("diff"),
    ]),
    root: Type.Optional(
      Type.String({
        description: "Canonical TEML root, relative to the project",
      }),
    ),
    before: Type.Optional(
      Type.String({
        description: "Earlier local canonical root, for diff only",
      }),
    ),
  },
  { additionalProperties: false },
);

export const workshopDescription =
  "Facilitator only. Load original Event Modeling guidance or an example; check a canonical TEML root, render a local SVG, or compare two local roots including their parts. Never approves or implements.";

const teml = fileURLToPath(new URL("../vendor/teml.mjs", import.meta.url));
const exec = promisify(execFile);
const limit = 2 * 1024 * 1024;
const disclaimer =
  "Structural diagnostics only; not proof of information completeness, scenario coverage, approval, or authorization to develop.";

type Access = {
  signal?: AbortSignal;
  authorizeRead?: (projectPath: string) => Promise<void>;
  canonicalDirectory?: boolean;
};
type ReadModel = (
  path: string,
  budget: number,
) => Promise<{ text: string; length: number }>;
class ReadDenied extends Error {}

function local(path: string) {
  if (
    !path ||
    path.length > 512 ||
    isAbsolute(path) ||
    // Paths are shown in diagnostics and diff headers; reject control characters.
    // eslint-disable-next-line no-control-regex
    /[\\:\x00-\x1f\x7f]/.test(path) ||
    path.split("/").includes("..")
  )
    throw Error(
      "Use a project-relative path without '..', a URL, or an absolute path.",
    );
  return path;
}

function mapping(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function model(text: string): Record<string, unknown> | undefined {
  try {
    const doc = parseDocument(text);
    if (!doc.errors.length) return mapping(doc.toJS({ maxAliasCount: 100 }));
  } catch {
    // Leave document diagnostics to the pinned CLI.
  }
}

const descriptorPath = (file: FileHandle) => `/proc/self/fd/${file.fd}`;

async function openVerifiedModel(
  target: string,
  path: string,
  signal?: AbortSignal,
) {
  if (process.platform !== "linux")
    throw Error("This host cannot verify the local model path.");
  // Linux O_PATH (not exported by Node): obtain a descriptor without opening
  // a device, pipe, or other entry for I/O. O_NOFOLLOW pins a symlink itself
  // rather than resolving it, so each component can be checked by descriptor.
  const flags = (1 << 21) | constants.O_NOFOLLOW;
  let entry = await fs.open("/", flags);
  try {
    const components = target.slice(1).split("/");
    for (const [index, component] of components.entries()) {
      signal?.throwIfAborted();
      const previous = entry;
      entry = await fs.open(`${descriptorPath(previous)}/${component}`, flags);
      await previous.close();
      const stat = await entry.stat();
      if (stat.isSymbolicLink())
        throw Error(`Symlinked model paths are not supported: ${path}`);
      if (index < components.length - 1 ? !stat.isDirectory() : !stat.isFile())
        throw Error(`Not a regular model file: ${path}`);
    }
    if ((await realpath(descriptorPath(entry))) !== target)
      throw Error(`Model location changed while opening: ${path}`);
    signal?.throwIfAborted();
    // Reopen only the verified regular inode, never the caller's pathname.
    return await fs.open(descriptorPath(entry), constants.O_RDONLY);
  } catch (error) {
    // Report the requested model name, not internal descriptor paths.
    if (error instanceof Error && "code" in error)
      throw Error(`${error.code}: Could not open model file: ${path}`);
    throw error;
  } finally {
    await entry.close();
  }
}

async function openLegacyModel(target: string, path: string) {
  if ((await realpath(target)) !== target)
    throw Error(`Symlinked model paths are not supported: ${path}`);
  const listed = await lstat(target, { bigint: true });
  if (!listed.isFile()) throw Error(`Not a regular model file: ${path}`);
  const file = await fs.open(
    target,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  return { file, listed };
}

function decodeModelText(bytes: Uint8Array, path: string) {
  try {
    if (bytes.includes(0)) throw Error("NUL byte");
    // Preserve the BOM, if present, so a source diff can distinguish it.
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
      bytes,
    );
  } catch {
    throw Error(`Model is not UTF-8 text: ${path}`);
  }
}

async function readModel(
  cwd: string,
  path: string,
  budget: number,
  access: Access,
) {
  access.signal?.throwIfAborted();
  const target = resolve(cwd, path);
  const rel = relative(cwd, target);
  if (!rel || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel))
    throw Error(`Not a project model file: ${path}`);
  try {
    await access.authorizeRead?.(rel.split(sep).join("/"));
  } catch (cause) {
    throw new ReadDenied("Model read not permitted", { cause });
  }
  access.signal?.throwIfAborted();
  const { file, listed } = access.canonicalDirectory
    ? {
        file: await openVerifiedModel(target, path, access.signal),
        listed: undefined,
      }
    : await openLegacyModel(target, path);
  try {
    const opened = await file.stat({ bigint: true });
    if (
      !opened.isFile() ||
      (listed &&
        (listed.ino !== opened.ino ||
          listed.dev !== opened.dev ||
          (await realpath(target)) !== target)) ||
      (process.platform === "linux" &&
        (await realpath(descriptorPath(file))) !== target)
    )
      throw Error(`Model location changed while opening: ${path}`);
    if (opened.size > BigInt(budget))
      throw Error("Workshop model exceeds the 2 MiB total limit.");
    const size = Number(opened.size);
    const buffer = Buffer.alloc(size + 1);
    let length = 0;
    while (length < buffer.length) {
      const { bytesRead } = await file.read(
        buffer,
        length,
        buffer.length - length,
      );
      if (!bytesRead) break;
      length += bytesRead;
    }
    if (length !== size) throw Error(`Model changed while reading: ${path}`);
    const text = access.canonicalDirectory
      ? decodeModelText(buffer.subarray(0, length), path)
      : buffer.toString("utf8", 0, length);
    return { text, length };
  } finally {
    await file.close();
  }
}

async function reader(cwd: string, access: Access): Promise<ReadModel> {
  // A host that authorizes names in a particular directory must not resolve
  // an alias for that directory before readModel verifies the requested path.
  const project = access.canonicalDirectory
    ? resolve(cwd)
    : await realpath(cwd);
  return (path, budget) => readModel(project, path, budget, access);
}

function exactFileSpelling(path: string) {
  // The caller named a directory, not the regular file resolve() would open.
  if (path.endsWith("/") || path.endsWith("/."))
    throw Error(`Expected a file path, not a directory: ${path}`);
}

async function capture(
  path: string,
  read: ReadModel,
  strictIncludes = false,
  exactPaths = false,
) {
  const root = posix.normalize(local(path));
  const parent = posix.dirname(root);
  const main = await read(root, limit);
  const files = new Map([[posix.basename(root), main.text]]);
  const parsed = model(main.text);
  const includes = parsed?.include;
  if (
    strictIncludes &&
    (!parsed ||
      (Object.hasOwn(parsed, "include") &&
        (!Array.isArray(includes) ||
          includes.some((part) => typeof part !== "string"))))
  )
    throw Error(
      `Comparison incomplete: cannot resolve the include list in ${root}.`,
    );
  let remaining = limit - main.length;
  if (Array.isArray(includes)) {
    if (includes.length > 128)
      throw Error("Workshop supports up to 128 included files.");
    for (const part of includes) {
      if (typeof part !== "string") continue; // CLI reports the malformed include.
      const file = local(part);
      if (exactPaths) exactFileSpelling(file);
      const name = posix.normalize(file);
      if (files.has(name)) continue;
      const entry = await read(local(posix.join(parent, file)), remaining);
      files.set(name, entry.text);
      remaining -= entry.length;
    }
  }
  return { root, files };
}

function missingScenarios(files: Iterable<string>) {
  const missing: string[] = [];
  for (const file of files) {
    const slices = model(file)?.slices;
    if (!Array.isArray(slices)) continue;
    for (const slice of slices) {
      if (typeof slice === "string") missing.push(slice);
      for (const [name, body] of Object.entries(mapping(slice) ?? {})) {
        const specs = mapping(body)?.specs;
        if (!Array.isArray(specs) || !specs.length) missing.push(name);
      }
    }
  }
  return missing.length
    ? `\nSlices without scenarios: ${missing.join(", ").slice(0, 1800)}`
    : "";
}

function compare(
  before: Awaited<ReturnType<typeof capture>>,
  after: typeof before,
) {
  const roots = [posix.basename(before.root), posix.basename(after.root)];
  const oldText = before.files.get(roots[0])!;
  const newText = after.files.get(roots[1])!;
  before.files.delete(roots[0]);
  after.files.delete(roots[1]);
  const paths = new Set([...before.files.keys(), ...after.files.keys()]);
  const files = [
    [before.root, after.root, oldText, newText],
    ...[...paths].map((name) => [
      before.files.has(name) ? name : "/dev/null",
      after.files.has(name) ? name : "/dev/null",
      before.files.get(name) ?? "",
      after.files.get(name) ?? "",
    ]),
  ];
  let result = "";
  for (const [oldName, newName, oldBody, newBody] of files) {
    if (
      oldBody === newBody &&
      oldName !== "/dev/null" &&
      newName !== "/dev/null"
    )
      continue;
    const patch = createTwoFilesPatch(
      oldName,
      newName,
      oldBody,
      newBody,
      "",
      "",
      { timeout: 500 },
    );
    if (patch === undefined)
      return {
        text: `${result}\nComparison incomplete: diff took too long for ${newName}.`,
        isError: true,
      };
    result += patch;
    if (result.length > 9000)
      return {
        text: `${result.slice(0, 9000)}\nComparison truncated.`,
        isError: true,
      };
  }
  return {
    text:
      result ||
      "No source differences between these model roots and their parts.",
    isError: false,
  };
}

async function cli(
  action: "check" | "render",
  model: Awaited<ReturnType<typeof capture>>,
  signal?: AbortSignal,
) {
  // The CLI sees only the copied model bytes, never the project's other files.
  const scratch = await mkdtemp(join(tmpdir(), "peanut-teml-source-"));
  try {
    const parent = join(scratch, posix.dirname(model.root));
    for (const [name, text] of model.files) {
      const path = join(parent, name);
      await mkdir(join(parent, posix.dirname(name)), { recursive: true });
      await writeFile(path, text, { flag: "wx", mode: 0o600 });
    }
    const args = [teml, action, `./${model.root}`];
    const options = {
      cwd: scratch,
      // In OpenCode the executable may be a compiled Bun host, not a CLI
      // interpreter until Bun mode is requested. Keep the child environment
      // independent of project and user runtime configuration.
      env: {
        HOME: scratch,
        ...(process.versions.bun ? { BUN_BE_BUN: "1" } : {}),
      },
      signal,
      maxBuffer: 4 * limit,
      timeout: 10000,
    };
    if (action === "check") {
      try {
        const { stdout, stderr } = await exec(process.execPath, args, options);
        return {
          text:
            `${stdout}${stderr}`.trim().slice(-6500) +
            missingScenarios(model.files.values()) +
            `\n${disclaimer}`,
          isError: false,
        };
      } catch (error) {
        if (
          error instanceof Error &&
          "code" in error &&
          error.code === 1 &&
          "stdout" in error
        )
          return {
            text: `${error.stdout}`.trim().slice(-6500) + `\n${disclaimer}`,
            isError: true,
          };
        throw error;
      }
    }
    const { stdout, stderr } = await exec(process.execPath, args, options);
    if (!stdout.startsWith("<svg"))
      throw Error("The pinned TEML renderer did not return an SVG.");
    // Private local artifact only. Do not return markup or generate a share link.
    const output = await mkdtemp(join(tmpdir(), "peanut-teml-board-"));
    const path = join(output, "board.svg");
    try {
      await writeFile(path, stdout, { flag: "wx", mode: 0o600 });
    } catch (error) {
      await rm(output, { recursive: true, force: true });
      throw error;
    }
    return {
      text: `Local SVG: ${path}\n${stderr.trim().slice(-6500)}\n${disclaimer}`,
      isError: false,
    };
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

export async function runWorkshop(
  cwd: string,
  input: unknown,
  access: Access = {},
) {
  try {
    access.signal?.throwIfAborted();
    if (!Value.Check(workshopParameters, input))
      throw Error("Invalid workshop arguments.");
    const { action, root, before } = input;
    if (action === "guide" || action === "example") {
      if (root !== undefined || before !== undefined)
        throw Error("This action takes no model paths.");
      return {
        text: await readFile(
          new URL(`../knowledge/workshop/${action}.md`, import.meta.url),
          "utf8",
        ),
        isError: false,
      };
    }
    if (!root || (action === "diff" ? !before : before !== undefined))
      throw Error(
        action === "diff"
          ? "Supply the earlier root in before and the current root in root."
          : "Supply the canonical model in root, with no before argument.",
      );
    const exactPaths = access.canonicalDirectory;
    if (exactPaths) {
      exactFileSpelling(local(root));
      if (before) exactFileSpelling(local(before));
    }
    const read = await reader(cwd, access);
    const current = await capture(root, read, action === "diff", exactPaths);
    if (action === "diff") {
      if (!before) throw Error("Supply the earlier root in before.");
      return compare(await capture(before, read, true, exactPaths), current);
    }
    return await cli(action, current, access.signal);
  } catch (error) {
    if (error instanceof ReadDenied) throw error.cause;
    // Never include execFile's command line or a partial SVG in the result.
    const message =
      error instanceof Error
        ? "cmd" in error
          ? "The pinned TEML command failed or was interrupted."
          : error.message
        : "Workshop action failed.";
    return { text: `Workshop: ${message}`, isError: true };
  }
}
