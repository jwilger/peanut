import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFile, rename, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { Type as T, type Static } from "typebox";
import { Value } from "typebox/value";
import { head as revision, type Integration } from "./checks.ts";

const execute = promisify(execFile);
const text = T.String({ pattern: "\\S", maxLength: 500 });
const pattern = "^(?:[a-f0-9]{40}|[a-f0-9]{64})$";
const oid = T.String({ pattern });
const scope = T.Union([
  T.Literal("local"),
  T.Literal("pr"),
  T.Literal("merge"),
  T.Literal("release"),
]);
const target = T.Optional(text),
  publication = T.Optional(text);
export const deliveryInput = T.Object(
  {
    id: T.Optional(text),
    purpose: T.Optional(text),
    decision: T.Optional(text),
    limits: T.Optional(text),
    reconcileBase: T.Optional(
      T.String({
        pattern,
        description:
          "Explicitly reconcile a reviewed stack rebase against this new base, with checkpoint",
      }),
    ),
    scope: T.Optional(scope),
    target,
    publication,
    alongside: T.Optional(
      T.String({
        pattern: "\\S",
        maxLength: 500,
        description:
          "Why existing work cannot finish first, and the authority for parallel work",
      }),
    ),
    checkpoint: T.Optional(
      T.Boolean({
        description: "Pin HEAD as the reviewed source before external delivery",
      }),
    ),
    note: T.Optional(
      T.String({
        pattern: "\\S",
        maxLength: 500,
        description: "Current blocker, escalation or next step; no secrets",
      }),
    ),
  },
  { additionalProperties: false },
);
const pending = T.Object({
  id: text,
  purpose: text,
  decision: text,
  limits: text,
  reconciledFrom: T.Optional(T.Object({ base: oid, source: oid })),
  scope,
  target,
  publication,
  base: T.Union([oid, T.Null()]),
  source: T.Optional(oid),
  observed: T.Optional(T.Boolean()),
  opened: T.Number(),
  worktree: text,
  version: text,
  alongside: T.Optional(text),
  note: T.Optional(text),
  failed: T.Optional(text),
});
export type Pending = Static<typeof pending>;
const stored = T.Array(pending);
// A trusted project observer, not model-authored evidence. IDs are stable
// across branch updates; the observer is responsible for assignment ownership.
const remote = T.Object(
  {
    complete: T.Literal(true),
    policy: text,
    items: T.Array(
      T.Object(
        {
          id: text,
          owner: T.Union([
            T.Literal("assignment"),
            T.Literal("other"),
            T.Literal("unknown"),
          ]),
          opened: T.Number(),
          status: text,
          target: text,
          base: oid,
          source: oid,
          state: T.Union([T.Literal("open"), T.Literal("merged")]),
          checked: T.Optional(oid),
          before: T.Optional(oid),
          result: T.Optional(oid),
          publication,
          accepted: T.Optional(oid),
        },
        { additionalProperties: false },
      ),
    ),
  },
  { additionalProperties: false },
);
type Inventory = Static<typeof remote>;

async function git(cwd: string, ...args: string[]) {
  return (await execute("git", args, { cwd })).stdout.trimEnd();
}
async function statePath(cwd: string) {
  return join(
    await git(cwd, "rev-parse", "--path-format=absolute", "--git-common-dir"),
    "peanut-delivery.json",
  );
}
function unique(rows: { id: string }[]) {
  return new Set(rows.map((r) => r.id)).size === rows.length;
}
async function load(path: string) {
  const data = await readFile(path, "utf8").catch(
    (e: NodeJS.ErrnoException) => {
      if (e.code !== "ENOENT") throw e;
      return "[]";
    },
  );
  const items: unknown = JSON.parse(data);
  if (!Value.Check(stored, items) || !unique(items))
    throw Error("Invalid Peanut delivery record; inspect before proceeding");
  return items;
}
export async function outstanding(cwd: string) {
  return load(await statePath(cwd));
}

// Keep the lock only for compare-and-replace, never across a check, model
// call or network read. A stale session cannot retire someone else's update.
async function replace(cwd: string, prior: Pending[], next: Pending[]) {
  const path = await statePath(cwd),
    lock = path + ".lock";
  if (!Value.Check(stored, next) || !unique(next))
    throw Error("Invalid delivery update");
  await writeFile(lock, JSON.stringify(next), { flag: "wx", mode: 0o600 });
  try {
    if (JSON.stringify(await load(path)) !== JSON.stringify(prior))
      throw Error("Delivery changed; reconcile again");
    await rename(lock, path);
  } catch (e) {
    await unlink(lock);
    throw e;
  }
}
export async function current(cwd: string, focus?: Pending) {
  const items = await outstanding(cwd);
  if (
    !focus ||
    !items.some((i) => i.id === focus.id && i.version === focus.version)
  )
    throw Error("Use delivery to reconcile and select unfinished work first");
  return items;
}
export async function settle(cwd: string, focus: Pending, failure?: string) {
  const items = await current(cwd, focus);
  const next = failure
    ? {
        ...items.find((i) => i.id === focus.id)!,
        failed: failure,
        version: randomUUID(),
      }
    : undefined;
  await replace(
    cwd,
    items,
    items.flatMap((i) => (i.id !== focus.id ? [i] : next ? [next] : [])),
  );
  return next;
}

async function observe(
  cwd: string,
  command: string | undefined,
  items: Pending[],
  signal?: AbortSignal,
) {
  if (!command) {
    if (items.some((i) => i.scope !== "local"))
      throw Error("Missing deliveryObserver for outstanding external work");
    return;
  }
  // Never echo command output, credentials or stderr on observer failure.
  try {
    const { stdout } = await execute(command, [], {
      cwd,
      shell: true,
      timeout: 20000,
      signal,
      env: {
        ...process.env,
        PEANUT_DELIVERY_IDS: JSON.stringify(items.map((i) => i.id)),
      },
    });
    const result: unknown = JSON.parse(stdout);
    if (Value.Check(remote, result) && unique(result.items)) return result;
  } catch {
    signal?.throwIfAborted();
  }
  throw Error(
    "Authoritative delivery inventory unavailable or incomplete; check deliveryObserver and escalate",
  );
}

function summary(items: Pending[], facts?: Inventory) {
  const rows =
    facts?.items
      .filter((r) => r.owner !== "other")
      .sort((a, b) => a.opened - b.opened) ?? [];
  const ids = new Set([
    ...items.map((i) => i.id),
    ...rows.filter((r) => r.owner === "assignment").map((r) => r.id),
  ]);
  return [
    ids.size > 1
      ? "Recovery: report dependencies and finish oldest actionable work first."
      : "Finish existing work first.",
    facts
      ? `Policy: ${facts.policy}`
      : "Local evidence only; remote inventory not established.",
    ...rows.map((row) => JSON.stringify(row)),
    ...items.map((item) => JSON.stringify(item)),
  ].join("\n");
}
function match(item: Pending, facts?: Inventory) {
  const record = facts?.items.find((i) => i.id === item.id);
  if (!record && item.observed)
    throw Error(
      "Previously observed change missing; verify remote state and escalate",
    );
  if (
    record &&
    (record.owner !== "assignment" ||
      record.target !== item.target ||
      item.scope === "local")
  )
    throw Error(
      "Assignment ownership or target changed; reconcile before continuing",
    );
  return record;
}

// All refresh paths remember publication, including a PR first seen after
// checkpointing. Recheck the selection after waiting on the external read.
async function refresh(
  cwd: string,
  command?: string,
  focus?: Pending,
  signal?: AbortSignal,
) {
  const prior = await outstanding(cwd);
  const facts = await observe(cwd, command, prior, signal);
  const published = new Set(
    facts?.items.filter((r) => r.owner === "assignment").map((r) => r.id),
  );
  const next = prior.map((i) =>
    !i.observed && i.scope !== "local" && published.has(i.id)
      ? { ...i, observed: true }
      : i,
  );
  if (next.some((i, n) => i !== prior[n])) await replace(cwd, prior, next);
  const items = focus ? await current(cwd, focus) : next;
  const selected = focus && items.find((i) => i.id === focus.id);
  return { items, facts, record: selected && match(selected, facts) };
}

export async function inventory(
  cwd: string,
  command?: string,
  focus?: Pending,
  signal?: AbortSignal,
) {
  const { items, facts } = await refresh(cwd, command, focus, signal);
  return summary(items, facts);
}
export async function select(
  cwd: string,
  command: string | undefined,
  input: Static<typeof deliveryInput>,
  head: string | null,
  previous?: Pending,
  signal?: AbortSignal,
) {
  const { items, facts } = await refresh(cwd, command, previous, signal);
  const local = [
    await git(cwd, "worktree", "list", "--porcelain"),
    await git(cwd, "branch", "-vv", "--no-color"),
    await git(cwd, "status", "--short", "--branch"),
  ].join("\n");
  const {
    id,
    scope,
    purpose,
    decision,
    limits,
    target,
    publication,
    alongside,
    note,
  } = input;
  if (!id) return { report: summary(items, facts) + "\n" + local };
  const old = items.find((i) => i.id === id),
    row = old ? match(old, facts) : facts?.items.find((i) => i.id === id);
  if (
    row &&
    (row.owner !== "assignment" || row.target !== (target ?? old?.target))
  )
    throw Error(
      "Verify assignment ownership and target; do not adopt unrelated work",
    );
  if (
    old &&
    ((scope && scope !== old.scope) ||
      (target && target !== old.target) ||
      (publication && publication !== old.publication) ||
      (decision && decision !== old.decision) ||
      (limits && limits !== old.limits) ||
      (purpose && purpose !== old.purpose))
  )
    throw Error("Cannot replace an unfinished delivery agreement");
  if (!old && !row) {
    if (facts?.items.some((i) => i.owner === "unknown"))
      throw Error("Resolve ambiguous ownership first");
    if (
      !alongside &&
      (items.length || facts?.items.some((i) => i.owner === "assignment"))
    )
      throw Error(
        "Unfinished work: resume it or explain the blocker and authority for working alongside it",
      );
  }
  let item = old;
  if (!item) {
    if (!scope || !purpose || !decision || !limits)
      throw Error(
        "Provide purpose, decision, limits and authorized delivery scope",
      );
    if (scope !== "local" && (!target || !facts))
      throw Error(
        "External delivery needs a target and trusted deliveryObserver",
      );
    if (scope === "local" && row)
      throw Error(
        "An outstanding remote change needs its authorized handoff boundary",
      );
    if (scope === "release" && !publication)
      throw Error("Identify the requested publication");
    item = {
      id,
      scope,
      purpose,
      decision,
      limits,
      target,
      publication,
      alongside,
      base: row?.base ?? head,
      source: row?.source,
      opened: row?.opened ?? Date.now(),
      worktree: cwd,
      version: randomUUID(),
    };
  }
  if (input.reconcileBase) {
    if (
      !input.checkpoint ||
      !old?.source ||
      !old.base ||
      !head ||
      row?.state !== "open" ||
      row.source !== head ||
      row.base !== input.reconcileBase
    )
      throw Error("Reconcile only a reviewed source on the observed new base");
    // Replay just this increment, excluding the dependency whose history was
    // rewritten. A conflicting or changed patch needs human reconciliation.
    const expected = await git(
      cwd,
      "merge-tree",
      "--write-tree",
      `--merge-base=${old.base}`,
      row.base,
      old.source,
    );
    if (
      expected !== (await git(cwd, "rev-parse", `${head}^{tree}`)) ||
      expected === (await git(cwd, "rev-parse", `${row.base}^{tree}`))
    )
      throw Error("Rebased source differs from the reviewed change");
    item = {
      ...item,
      base: row.base,
      reconciledFrom: { base: old.base, source: old.source },
    };
  }
  if (input.checkpoint) {
    if (!head || head === item.base)
      throw Error("Commit the reviewed source first");
    if (item.base)
      await git(cwd, "merge-base", "--is-ancestor", item.base, head);
    item = { ...item, source: head };
  }
  const focus = {
    ...item,
    observed: !!row,
    note: note ?? item.note,
    version: randomUUID(),
  };
  const next = [...items.filter((i) => i.id !== id), focus].sort(
    (a, b) => a.opened - b.opened,
  );
  await replace(cwd, items, next);
  return { focus, report: `Selected ${id}. ${summary(next, facts)}\n${local}` };
}

export async function reconcile(
  cwd: string,
  command: string | undefined,
  item: Pending,
  signal?: AbortSignal,
) {
  const { facts, record } = await refresh(cwd, command, item, signal);
  return { record, policy: facts?.policy };
}

export async function evidence(
  cwd: string,
  command: string | undefined,
  item: Pending,
  signal?: AbortSignal,
): Promise<{
  head: string | null;
  policy?: string;
  integration?: Integration;
  record?: Inventory["items"][number];
}> {
  const { record, policy } = await reconcile(cwd, command, item, signal);
  if (await git(cwd, "status", "--porcelain", "--untracked-files=no"))
    throw Error(
      "Tracked changes differ from HEAD; verify the committed revision in a clean checkout",
    );
  const head = await revision(cwd);
  if (item.scope === "local") return { head, policy };
  if (!record || record.source !== item.source || !item.source)
    throw Error(
      "Missing or changed assignment, target or reviewed source; reconcile before concluding",
    );
  if (item.scope === "pr") {
    if (
      record.state !== "open" ||
      head !== item.source ||
      record.checked !== head
    )
      throw Error("Verify PR handoff and required checks on its reviewed head");
    return { head, record, policy };
  }
  if (
    record.state !== "merged" ||
    !record.before ||
    !record.result ||
    record.checked !== record.result ||
    head !== record.result
  )
    throw Error(
      "Verify integration and required checks on the checked-out result",
    );
  if (
    item.scope === "release" &&
    (record.publication !== item.publication || record.accepted !== head)
  )
    throw Error("Requested publication and acceptance not verified");
  return {
    head,
    record,
    policy,
    integration: {
      source: item.source,
      before: record.before,
      result: record.result,
    },
  };
}
