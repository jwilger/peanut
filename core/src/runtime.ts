import { Type as T, type Static } from "typebox";
import { Value } from "typebox/value";
import { parse } from "yaml";
import { readFileSync, readdirSync } from "node:fs";

const strict = { additionalProperties: false };
const text = T.String({ pattern: "\\S" });
const slug = T.String({ pattern: "^[a-z][a-z0-9-]*$" });
const check = T.Union([
  T.Object(
    { run: slug, expect: T.Union([T.Literal("pass"), T.Literal("fail")]) },
    strict,
  ),
  T.Object({ only: slug }, strict),
  T.Object({ unchanged: slug }, strict),
  T.Object(
    { teml: T.Union([T.Literal("approved"), T.Literal("check")]) },
    strict,
  ),
  T.Object({ git: T.Union([T.Literal("commit"), T.Literal("clean")]) }, strict),
]);
const conditions = T.Array(
  T.Object({ say: text, check: T.Optional(check) }, strict),
  { minItems: 1 },
);
const definition = T.Object(
  {
    name: slug,
    description: text,
    mode: T.Union([T.Literal("interactive"), T.Literal("dispatched")]),
    needs: T.Object(
      {
        capability: T.Union([
          T.Literal("light"),
          T.Literal("standard"),
          T.Literal("strong"),
        ]),
        effort: T.Union([
          T.Literal("low"),
          T.Literal("medium"),
          T.Literal("high"),
        ]),
      },
      strict,
    ),
    tools: T.Array(slug, { minItems: 1 }),
    knowledge: T.Array(slug),
    pre: conditions,
    post: conditions,
    verify: T.Union([T.Literal("independent"), T.Literal("none")]),
  },
  strict,
);
export type Role = Static<typeof definition> & {
  prompt: string;
  purpose: string;
  topics: ReadonlyMap<string, string>;
};
export function parseRole(
  source: string,
  topic: (name: string) => string,
): Role {
  const parts = /^---\r?\n([\s\S]+?)\r?\n---\r?\n([\s\S]+)$/.exec(source);
  if (!parts || !parts[2].trim())
    throw Error("Expected front matter and purpose");
  const role: unknown = parse(parts[1]);
  if (
    !Value.Check(definition, role) ||
    (role.name === "verifier") !== (role.verify === "none")
  )
    throw new Error(`Invalid contract: ${parts[1].split("\n")[0]}`);
  const tools = ["read", "grep", "find", "ls"];
  if (!["verifier", "reviewer", "investigator"].includes(role.name))
    tools.push("edit", "write", "bash");
  if (role.mode === "interactive") tools.push("dispatch");
  if (role.name === "facilitator" && role.mode === "interactive")
    tools.push("workshop");
  if (role.tools.some((t) => !tools.includes(t)))
    throw new Error(`Disallowed tools: ${role.name}`);
  const topics = new Map(role.knowledge.map((name) => [name, topic(name)]));
  return {
    ...role,
    purpose: parts[2].trim(),
    topics,
    prompt: [source, ...topics.values()].join("\n"),
  };
}
export function loadRoles() {
  const dir = new URL("../agents/", import.meta.url);
  const roles = new Map<string, Role>();
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".md"))) {
    const role = parseRole(readFileSync(new URL(file, dir), "utf8"), (name) =>
      readFileSync(new URL(`../knowledge/${name}.md`, import.meta.url), "utf8"),
    );
    if (file !== `${role.name}.md`)
      throw new Error(`Role filename mismatch: ${file}`);
    roles.set(role.name, role);
  }
  return roles;
}
export type Agreement = { purpose: string; decision: string; limits: string };
export type Brief = {
  objective: string;
  boundary: string;
  result: string;
  agreement?: Agreement;
  patch?: import("./patch-review.ts").Patch;
};
export type Outcome = {
  status: "done" | "blocked" | "refused" | "failed";
  summary: string;
};
export type Ports = {
  check: (
    spec: Static<typeof check>,
  ) => Promise<{ ok: boolean; evidence: string }>;
  work: (feedback: string, level: number) => Promise<Outcome>;
  verify: (
    summary: string,
  ) => Promise<string | null | { status: "blocked"; summary: string }>;
};
export async function failure(list: Role["pre"], run: Ports["check"]) {
  for (const condition of list)
    if (condition.check) {
      const result = await run(condition.check);
      if (!result.ok) return `${condition.say}: ${result.evidence}`;
    }
  return null;
}
export function verdict(summary: string, count: number) {
  const lines = summary.trim().split("\n");
  return lines.length === count &&
    lines.every((line, i) => new RegExp(`^${i + 1} PASS \\S`).test(line))
    ? null
    : `Verification rejected or incomplete: ${summary}`;
}
export async function dispatch(
  role: Role,
  brief: Brief,
  ports: Ports,
  maxLevel: number,
): Promise<Outcome> {
  if (![brief.objective, brief.boundary, brief.result].every((s) => s?.trim()))
    return {
      status: "refused",
      summary: "Need objective, boundary and result",
    };
  const reason = await failure(role.pre, ports.check);
  if (reason) return { status: "refused", summary: reason };
  let feedback = "";
  for (let attempt = 0; attempt < 2 + maxLevel; attempt++) {
    const outcome = await ports.work(feedback, Math.max(0, attempt - 1));
    if (outcome.status !== "done") return outcome;
    const problem =
      (await failure(role.post, ports.check)) ??
      (await ports.verify(outcome.summary));
    if (!problem) return outcome;
    if (typeof problem !== "string") return problem;
    feedback = `Re-evaluate the existing work: ${problem}`;
  }
  return {
    status: "failed",
    summary: `Working tree left in place. ${feedback}`,
  };
}
