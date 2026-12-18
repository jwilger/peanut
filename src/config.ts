import { existsSync, readFileSync } from "node:fs";
import { isAbsolute } from "node:path";
import { Type as T, type TSchema, type Static } from "typebox";
import { Value } from "typebox/value";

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
export class ConfigurationError extends Error {}
function read<S extends TSchema>(path: string, schema: S): Static<S> {
  let value: unknown;
  try {
    value = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {};
  } catch (error) {
    throw new ConfigurationError(`${path}: cannot read JSON: ${error}`);
  }
  if (!Value.Check(schema, value)) {
    const details = [...Value.Errors(schema, value)]
      .slice(0, 4)
      .map(
        (e) =>
          `${e.instancePath || "/"} ${e.keyword === "boolean" ? "unknown setting" : e.message}`,
      )
      .join("; ");
    throw new ConfigurationError(
      `${path}: ${details}. See README configuration examples.`,
    );
  }
  return value;
}
export function readProject(path: string) {
  const project = read(path, projectSchema);
  if (project.model !== undefined) {
    if (
      isAbsolute(project.model) ||
      project.model.split(/[\\/]/).includes("..")
    )
      throw new ConfigurationError(
        `${path}: model must be a project-relative path`,
      );
    if (!project.slices)
      throw new ConfigurationError(
        `${path}: provide slices for the configured model`,
      );
  } else if (project.slices)
    throw new ConfigurationError(
      `${path}: provide model for the configured slices`,
    );
  return project;
}
export function readMapping(path: string) {
  return read(path, mappingSchema);
}
