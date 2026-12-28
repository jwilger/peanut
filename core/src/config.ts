import { lstatSync, readFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { Type as T, type TSchema, type Static } from "typebox";
import { Value } from "typebox/value";

export type ProjectConfigLocation = {
  path: string;
  dir: string;
  exists: boolean;
  legacy: boolean;
};

/**
 * Shared project config path: `<cwd>/.peanut.json` first, falling back to
 * `<cwd>/.pi/peanut.json` when present. New configurations write `.peanut.json`.
 */
export function resolveProjectConfig(
  cwd: string,
  legacyDirName = ".pi",
): ProjectConfigLocation {
  const shared = join(cwd, ".peanut.json");
  if (lstatSync(shared, { throwIfNoEntry: false }))
    return { path: shared, dir: cwd, exists: true, legacy: false };
  const legacyDir = join(cwd, legacyDirName);
  const legacyPath = join(legacyDir, "peanut.json");
  const dirStat = lstatSync(legacyDir, { throwIfNoEntry: false });
  if (
    dirStat?.isSymbolicLink() ||
    (dirStat?.isDirectory() && lstatSync(legacyPath, { throwIfNoEntry: false }))
  )
    return { path: legacyPath, dir: legacyDir, exists: true, legacy: true };
  return { path: shared, dir: cwd, exists: false, legacy: false };
}

const closed = { additionalProperties: false };
const nonblank = T.String({ pattern: "\\S" });
const key = T.String({ pattern: "^[a-z][a-z0-9-]*$" });
const model = T.String({ pattern: "^[^\\s/]+/[^\\s/][^\\s]*$" });
const list = { minItems: 1, uniqueItems: true };
const projectSchema = T.Object(
  {
    model: T.Optional(nonblank),
    slices: T.Optional(T.Array(nonblank, list)),
    checks: T.Optional(T.Record(key, nonblank, closed)),
    paths: T.Optional(T.Record(key, T.Array(nonblank, list), closed)),
    context: T.Optional(T.Boolean()),
    roles: T.Optional(
      T.Record(key, T.Object({ context: T.Boolean() }, closed), closed),
    ),
  },
  closed,
);
const tier = T.Union([
  T.Literal("light"),
  T.Literal("standard"),
  T.Literal("strong"),
]);
const effort = T.Union([
  T.Literal("low"),
  T.Literal("medium"),
  T.Literal("high"),
]);
const thinking = T.Union([
  effort,
  T.Literal("off"),
  T.Literal("minimal"),
  T.Literal("xhigh"),
  T.Literal("max"),
]);
const mappingSchema = T.Object(
  {
    classifier: T.Optional(model),
    subscriptions: T.Optional(T.Array(model, list)),
    setup: T.Optional(
      T.Object(
        {
          local: T.Array(model, { uniqueItems: true }),
          providers: T.Array(nonblank, { uniqueItems: true }),
          priority: T.Union([T.Literal("quality"), T.Literal("economy")]),
        },
        closed,
      ),
    ),
    capability: T.Optional(
      T.Partial(T.Record(tier, T.Array(model, list)), closed),
    ),
    effort: T.Optional(T.Partial(T.Record(effort, thinking), closed)),
    roles: T.Optional(
      T.Record(
        key,
        T.Object(
          { capability: T.Optional(tier), effort: T.Optional(effort) },
          { ...closed, minProperties: 1 },
        ),
        closed,
      ),
    ),
  },
  closed,
);
type ConfigurationCode =
  "read" | "invalid-json" | "invalid-config" | "stale" | "write" | "untrusted";

export class ConfigurationError extends Error {
  readonly code: ConfigurationCode;
  readonly path: string;

  constructor(
    code: ConfigurationCode,
    path: string,
    message: string,
    cause?: unknown,
  ) {
    super(message, { cause });
    this.code = code;
    this.path = path;
  }
}

export function readOptionalText(path: string): string | undefined {
  try {
    return readFileSync(path, "utf8");
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw new ConfigurationError(
      "read",
      path,
      `${path}: cannot read JSON: ${cause}`,
      cause,
    );
  }
}

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export function parseJson(text: string, path: string): Json {
  try {
    return JSON.parse(text);
  } catch (cause) {
    throw new ConfigurationError(
      "invalid-json",
      path,
      `${path}: cannot read JSON: ${cause}`,
      cause,
    );
  }
}

function read<S extends TSchema>(path: string, schema: S): Static<S> {
  const text = readOptionalText(path);
  const value = text === undefined ? {} : parseJson(text, path);
  if (!Value.Check(schema, value)) {
    const details = [...Value.Errors(schema, value)]
      .slice(0, 4)
      .map(
        (e) =>
          `${e.instancePath || "/"} ${e.keyword === "boolean" ? "unknown setting" : e.message}`,
      )
      .join("; ");
    throw new ConfigurationError(
      "invalid-config",
      path,
      `${path}: ${details}. See README configuration examples.`,
    );
  }
  return value;
}
/** Shared invariant: model and slices must appear together, model project-relative. */
function checkModelAndSlices(
  { model, slices }: { model?: string; slices?: string[] },
  path: string,
): void {
  if (model !== undefined) {
    if (isAbsolute(model) || model.split(/[\\/]/).includes(".."))
      throw new ConfigurationError(
        "invalid-config",
        path,
        `${path}: model must be a project-relative path`,
      );
    if (!slices)
      throw new ConfigurationError(
        "invalid-config",
        path,
        `${path}: provide slices for the configured model`,
      );
  } else if (slices)
    throw new ConfigurationError(
      "invalid-config",
      path,
      `${path}: provide model for the configured slices`,
    );
}
export function readProject(path: string) {
  const project = read(path, projectSchema);
  checkModelAndSlices(project, path);
  return project;
}
export function readMapping(path: string) {
  return read(path, mappingSchema);
}
function describe<S extends TSchema>(
  schema: S,
  value: unknown,
  path: string,
): never {
  const details = [...Value.Errors(schema, value)]
    .slice(0, 4)
    .map(
      (e) =>
        `${e.instancePath || "/"} ${e.keyword === "boolean" ? "unknown setting" : e.message}`,
    )
    .join("; ");
  throw new ConfigurationError(
    "invalid-config",
    path,
    `${path}: ${details}. See README configuration examples.`,
  );
}
export function checkMapping(
  value: unknown,
  path: string,
): asserts value is Static<typeof mappingSchema> {
  if (!Value.Check(mappingSchema, value)) describe(mappingSchema, value, path);
}
export function checkProject(
  value: unknown,
  path: string,
): asserts value is Static<typeof projectSchema> {
  if (!Value.Check(projectSchema, value)) describe(projectSchema, value, path);
  checkModelAndSlices(value, path);
}
