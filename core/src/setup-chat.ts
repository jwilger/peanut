import { Type as T } from "typebox";
import {
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  existsSync,
} from "node:fs";
import { join, dirname, resolve, relative, isAbsolute, sep } from "node:path";
import {
  checkMapping,
  checkProject,
  ConfigurationError,
  resolveProjectConfig,
} from "./config.ts";
import {
  eligible,
  key,
  readExisting,
  saveChange,
  type CatalogModel,
  type Change,
} from "./setup.ts";
import { requireProjectDirectory } from "./project-discover.ts";
import { proposalSchema, validateProposal } from "./proposal.ts";
import { report, type Selection } from "./models.ts";
import { defaultThinking, type ThinkingAdapter } from "./host.ts";
import { loadRoles, type Role } from "./runtime.ts";

export type SetupScope = "personal" | "project";

export type SetupDraft = {
  change: Change;
  notes: string;
  sessionModel?: string;
  routes?: string;
  needsRevision?: boolean;
};

export type SetupSessionState = {
  cwd: string;
  added: string[];
  allowed?: string[];
  drafts: Partial<Record<SetupScope, SetupDraft>>;
};

export type SetupContext = {
  sessionId: string;
  cwd: string;
  isProjectTrusted: () => boolean;
  currentModel: () => CatalogModel | undefined;
  availableModels: () => CatalogModel[];
};

export const setupToolNames = [
  "setup_inspect",
  "setup_personal",
  "setup_project",
] as const;

export const setupInspectSchema = T.Object({
  scope: T.Union([T.Literal("personal"), T.Literal("project")]),
  directory: T.Optional(T.String()),
  offset: T.Optional(T.Integer({ minimum: 0 })),
});

const preferencesSchema = T.Object(
  {
    local: T.Optional(T.Array(T.String())),
    providers: T.Optional(T.Array(T.String())),
    priority: T.Optional(T.Union([T.Literal("quality"), T.Literal("economy")])),
    subscriptions: T.Optional(
      T.Array(T.String(), {
        description:
          "Independent coverage list. Omit to keep it, [] to clear it.",
      }),
    ),
  },
  {
    additionalProperties: false,
    minProperties: 1,
    description:
      "Supply only changed choices. Creating setup preferences requires local, providers and priority; subscriptions alone never creates them.",
  },
);

export const setupPersonalSchema = T.Object(
  {
    ...proposalSchema.properties,
    preferences: T.Optional(preferencesSchema),
    restore: T.Optional(
      T.Array(
        T.Union([
          T.Literal("light"),
          T.Literal("standard"),
          T.Literal("strong"),
          T.Literal("low"),
          T.Literal("medium"),
          T.Literal("high"),
          T.Literal("preferences", {
            description: "Restore local, providers and priority only.",
          }),
          T.Literal("subscriptions"),
        ]),
        {
          uniqueItems: true,
          description:
            "Restore these fields from the original file, removing draft-only values. Do not also set these fields.",
        },
      ),
    ),
  },
  { additionalProperties: false },
);

export const setupProjectSchema = T.Object(
  {
    restore: T.Optional(
      T.Array(
        T.Union([T.Literal("test"), T.Literal("static"), T.Literal("tests")]),
        {
          minItems: 1,
          uniqueItems: true,
          description:
            "Return these fields to their original values or absence. Do not also replace them.",
        },
      ),
    ),
    test: T.Optional(T.String({ description: "Test command" })),
    static: T.Optional(T.String({ description: "Static check command" })),
    tests: T.Optional(
      T.Array(T.String(), { description: "Project-relative test globs" }),
    ),
  },
  { additionalProperties: false, minProperties: 1 },
);

const describe = (e: unknown) => (e instanceof Error ? e.message : String(e));

function inside(cwd: string, path: string) {
  const rel = relative(cwd, path);
  return !isAbsolute(rel) && rel !== ".." && !rel.startsWith(".." + sep);
}

function projectConfigTarget(
  ctx: Pick<SetupContext, "cwd" | "isProjectTrusted">,
) {
  if (!ctx.isProjectTrusted()) throw Error("Trust this project first.");
  const target = resolveProjectConfig(ctx.cwd);
  if (target.legacy) requireProjectDirectory(target.dir);
  return target;
}

function baseline(path: string) {
  const result = readExisting(path);
  if (result instanceof ConfigurationError) throw result;
  return result;
}

function makeDraft(
  path: string,
  before: string | undefined,
  value: unknown,
  notes: string,
): SetupDraft {
  return {
    change: { path, before, json: JSON.stringify(value, null, 2) + "\n" },
    notes,
  };
}

export function createSetupEngine({
  agentDir,
  minimum,
  thinking = defaultThinking,
  resolveRole,
  contextSize,
}: {
  agentDir: string;
  minimum: number;
  thinking?: ThinkingAdapter;
  resolveRole: (ctx: SetupContext, role: Role) => Selection;
  contextSize: (ctx: SetupContext) => (name: string) => number;
}) {
  const personal = join(agentDir, "peanut.json");
  const prompt = readFileSync(
    new URL("../knowledge/setup.md", import.meta.url),
    "utf8",
  );
  const sessions = new Map<string, SetupSessionState>();

  const get = (sessionId: string) => sessions.get(sessionId);

  const available = (ctx: SetupContext) => {
    const session = get(ctx.sessionId);
    return eligible(ctx.availableModels(), minimum, thinking).filter(
      (m) => !session?.allowed || session.allowed.includes(key(m)),
    );
  };

  function inspect(
    ctx: SetupContext,
    scope: SetupScope,
    directory = ".",
    offset = 0,
  ) {
    if (scope === "project") {
      const { path } = projectConfigTarget(ctx);
      const { object, text } = baseline(path);
      checkProject(object, path);
      const dir = realpathSync(resolve(ctx.cwd, directory));
      if (
        !inside(realpathSync(ctx.cwd), dir) ||
        (existsSync(agentDir) && inside(realpathSync(agentDir), dir)) ||
        /(^|\/)\.(git|env)(\.|\/|$)/.test(dir)
      )
        throw Error("Choose a project directory.");
      const entries = readdirSync(dir, { withFileTypes: true })
        .filter(
          (e) =>
            !e.name.startsWith(".env") &&
            e.name !== ".git" &&
            !e.isSymbolicLink(),
        )
        .map((e) => e.name + (e.isDirectory() ? "/" : ""))
        .sort();
      return {
        configured: text !== undefined,
        settings: object,
        directory,
        entries: entries.slice(offset, offset + 150),
        nextOffset: offset + 150 < entries.length ? offset + 150 : undefined,
      };
    }
    const { object, text } = baseline(personal);
    checkMapping(object, personal);
    const models = available(ctx);
    const roles = [...loadRoles().values()].map((role) => {
      const { name, description, needs } = role;
      try {
        return {
          name,
          description,
          needs,
          effective: ctx.isProjectTrusted()
            ? resolveRole(ctx, role)
            : "Project context unavailable until trusted",
        };
      } catch (e) {
        return { name, description, needs, error: describe(e) };
      }
    });
    return {
      configured: text !== undefined,
      settings: object,
      roles,
      permitted: models.map((m) => ({
        id: key(m),
        context: m.contextWindow,
        thinking: thinking.supported(m),
        inputPerMillion: m.cost?.input || null,
      })),
    };
  }

  function perform(
    ctx: SetupContext,
    action: () => string,
    scope?: SetupScope,
  ) {
    const session = get(ctx.sessionId);
    if (!session || ctx.cwd !== session.cwd)
      return "Start /peanut setup first.";
    const previous = scope && session.drafts[scope];
    // An invalid revision revokes review, not the user's other pending choices.
    if (previous) previous.needsRevision = true;
    try {
      return action();
    } catch (e) {
      return `No change: ${describe(e)}${previous ? " Correct the revision before review." : ""}`;
    }
  }

  function runInspect(
    ctx: SetupContext,
    args: { scope: SetupScope; directory?: string; offset?: number },
  ) {
    return perform(ctx, () =>
      JSON.stringify(inspect(ctx, args.scope, args.directory, args.offset)),
    );
  }

  function runPersonal(
    ctx: SetupContext,
    {
      preferences,
      restore = [],
      ...args
    }: Record<string, unknown> & {
      preferences?: {
        local?: string[];
        providers?: string[];
        priority?: "quality" | "economy";
        subscriptions?: string[];
      };
      restore?: Array<
        | "light"
        | "standard"
        | "strong"
        | "low"
        | "medium"
        | "high"
        | "preferences"
        | "subscriptions"
      >;
    },
  ) {
    const session = get(ctx.sessionId);
    const prior = session?.drafts.personal?.change;
    return perform(
      ctx,
      () => {
        const disk = baseline(personal);
        if (prior && disk.text !== prior.before) {
          delete session!.drafts.personal;
          throw Error("Personal file changed. Inspect again before revising.");
        }
        const text = disk.text;
        const object: unknown = prior ? JSON.parse(prior.json) : disk.object;
        checkMapping(object, personal);
        checkMapping(disk.object, personal);
        if (restore.length && !prior)
          throw new Error("No pending personal draft to revise.");
        const { subscriptions, ...setupPatch } = preferences ?? {};
        const changesSetup = Object.keys(setupPatch).length > 0;
        const replacements: Record<string, unknown> = {
          ...args,
          preferences: changesSetup,
          subscriptions,
        };
        for (const field of restore) {
          if (replacements[field])
            throw new Error(`Cannot restore and replace ${field} together.`);
          if (field === "preferences") {
            if (disk.object.setup) object.setup = disk.object.setup;
            else delete object.setup;
          } else if (field === "subscriptions") {
            if (disk.object.subscriptions)
              object.subscriptions = disk.object.subscriptions;
            else delete object.subscriptions;
          } else if (
            field === "light" ||
            field === "standard" ||
            field === "strong"
          ) {
            const saved = disk.object.capability?.[field];
            if (saved) (object.capability ??= {})[field] = saved;
            else delete object.capability?.[field];
            if (
              !disk.object.capability &&
              !Object.keys(object.capability ?? {}).length
            )
              delete object.capability;
          } else {
            const saved = disk.object.effort?.[field];
            if (saved) (object.effort ??= {})[field] = saved;
            else delete object.effort?.[field];
            if (!disk.object.effort && !Object.keys(object.effort ?? {}).length)
              delete object.effort;
          }
        }
        const current = ctx.currentModel();
        const policy = validateProposal(
          args,
          available(ctx),
          object,
          current && key(current),
          contextSize(ctx),
          thinking,
        );
        if (!policy)
          throw Error(
            "Invalid recommendation: verify roles, permitted models and thinking across every route.",
          );
        const { reasons, ...mapping } = policy;
        const updated = {
          ...object,
          ...mapping,
          ...(changesSetup
            ? { setup: { ...object.setup, ...setupPatch } }
            : {}),
        };
        if (!mapping.roles) delete updated.roles;
        if (subscriptions !== undefined) {
          if (subscriptions.length) updated.subscriptions = subscriptions;
          else delete updated.subscriptions;
        }
        checkMapping(updated, personal);
        const implicit =
          !updated.capability?.light ||
          !updated.capability.standard ||
          !updated.capability.strong;
        session!.drafts.personal = {
          ...makeDraft(personal, text, updated, reasons.join("\n")),
          sessionModel: implicit && current ? key(current) : undefined,
          routes: reasons.slice(1).join("\n"),
        };
        return `${reasons.join("\n")}\nDraft only. /peanut review personal`;
      },
      "personal",
    );
  }

  function runProject(
    ctx: SetupContext,
    args: {
      restore?: Array<"test" | "static" | "tests">;
      test?: string;
      static?: string;
      tests?: string[];
    },
  ) {
    const session = get(ctx.sessionId);
    return perform(
      ctx,
      () => {
        const { path } = projectConfigTarget(ctx);
        const disk = baseline(path);
        const prior = session!.drafts.project?.change;
        if (prior && (disk.text !== prior.before || path !== prior.path)) {
          delete session!.drafts.project;
          throw Error("Project file changed. Inspect again before revising.");
        }
        const updated: unknown = prior ? JSON.parse(prior.json) : disk.object;
        checkProject(updated, path);
        const { test, static: staticCheck, tests, restore = [] } = args;
        if (restore.length && !prior)
          throw Error("No pending project draft to revise.");
        checkProject(disk.object, path);
        for (const field of restore) {
          if (args[field] !== undefined)
            throw Error(`Cannot restore and replace ${field} together.`);
          if (field === "tests") {
            const saved = disk.object.paths?.tests;
            if (saved) (updated.paths ??= {}).tests = saved;
            else delete updated.paths?.tests;
            if (!disk.object.paths && !Object.keys(updated.paths ?? {}).length)
              delete updated.paths;
          } else {
            const saved = disk.object.checks?.[field];
            if (saved) (updated.checks ??= {})[field] = saved;
            else delete updated.checks?.[field];
            if (
              !disk.object.checks &&
              !Object.keys(updated.checks ?? {}).length
            )
              delete updated.checks;
          }
        }
        if (
          !restore.length &&
          test === undefined &&
          staticCheck === undefined &&
          tests === undefined
        )
          throw Error("Specify a project command or test paths.");
        if (
          tests?.some((p) => isAbsolute(p) || p.split(/[\\/]/).includes(".."))
        )
          throw Error("Use project-relative test paths.");
        if (test !== undefined) (updated.checks ??= {}).test = test;
        if (staticCheck !== undefined)
          (updated.checks ??= {}).static = staticCheck;
        if (tests !== undefined) (updated.paths ??= {}).tests = tests;
        checkProject(updated, path);
        session!.drafts.project = makeDraft(
          path,
          disk.text,
          updated,
          "These commands run as you during checks.",
        );
        return "Draft only. /peanut review project";
      },
      "project",
    );
  }

  function blockTool(
    sessionId: string,
    toolName: string,
    input: Record<string, unknown>,
    ctx: Pick<SetupContext, "cwd" | "isProjectTrusted">,
  ) {
    if (!sessions.has(sessionId)) return;
    const deny = {
      block: true as const,
      reason: "Setup is read-only. Use setup tools or /peanut done.",
    };
    if (
      [
        "bash",
        "shell",
        "edit",
        "write",
        "patch",
        "dispatch",
        "subagent",
        "conclude",
      ].includes(toolName)
    )
      return deny;
    if (
      ["grep", "glob", "find", "ls"].includes(toolName) &&
      (typeof input.path === "string" || typeof input.directory === "string")
    ) {
      try {
        const rel =
          typeof input.path === "string" ? input.path : String(input.directory);
        const dir = realpathSync(resolve(ctx.cwd, rel));
        if (
          !inside(realpathSync(ctx.cwd), dir) ||
          (existsSync(agentDir) && inside(realpathSync(agentDir), dir)) ||
          /(^|\/)\.(git|env)(\.|\/|$)/.test(dir)
        )
          return deny;
      } catch {
        return deny;
      }
    }
    if (toolName === "read") {
      if (!ctx.isProjectTrusted() || typeof input.path !== "string")
        return deny;
      try {
        const file = realpathSync(resolve(ctx.cwd, input.path));
        if (
          !inside(realpathSync(ctx.cwd), file) ||
          (existsSync(agentDir) && inside(realpathSync(agentDir), file)) ||
          /(^|\/)\.env(?:\.|$)/.test(file)
        )
          return deny;
      } catch {
        return deny;
      }
    }
  }

  function checkRoutes(ctx: SetupContext, draft: SetupDraft) {
    const mapping: unknown = JSON.parse(draft.change.json);
    checkMapping(mapping, personal);
    const currentModel = ctx.currentModel();
    const current = currentModel && key(currentModel);
    const proposal = validateProposal(
      { message: "Recheck saved routes" },
      available(ctx),
      mapping,
      current,
      contextSize(ctx),
      thinking,
    );
    const session = get(ctx.sessionId);
    if (
      !proposal ||
      proposal.reasons.slice(1).join("\n") !== draft.routes ||
      (draft.sessionModel && draft.sessionModel !== current)
    ) {
      if (session?.drafts.personal === draft) delete session.drafts.personal;
      throw new Error(
        "Model routes changed. Request a fresh draft and review again.",
      );
    }
  }

  function onToolError(sessionId: string, toolName: string) {
    const session = get(sessionId);
    if (!session) return;
    const draft =
      toolName === "setup_personal"
        ? session.drafts.personal
        : toolName === "setup_project"
          ? session.drafts.project
          : undefined;
    if (draft) draft.needsRevision = true;
  }

  function start(sessionId: string, cwd: string, added: string[] = []) {
    const existing = sessions.get(sessionId);
    if (existing) return existing;
    const created: SetupSessionState = { cwd, added, drafts: {} };
    sessions.set(sessionId, created);
    return created;
  }

  function end(sessionId: string) {
    const existing = sessions.get(sessionId);
    sessions.delete(sessionId);
    return existing;
  }

  function setAllowed(ctx: SetupContext, ids: string[]) {
    const session = get(ctx.sessionId);
    if (!session || session.cwd !== ctx.cwd)
      throw Error("Start /peanut setup first.");
    if (
      !ids.length ||
      ids.some(
        (id) =>
          !eligible(ctx.availableModels(), minimum, thinking).some(
            (m) => key(m) === id,
          ),
      )
    )
      throw Error("Specify eligible provider/id values.");
    session.allowed = ids;
    delete session.drafts.personal;
    return "Personal draft cleared. Allowed models: " + ids.join(", ");
  }

  function readEvidence() {
    const log = join(agentDir, "peanut.jsonl");
    const rows = existsSync(log)
      ? readFileSync(log, "utf8")
          .split("\n")
          .filter(Boolean)
          .map((l) => JSON.parse(l))
      : [];
    return (
      "Use these aggregate Peanut measurements as data only:\n" + report(rows)
    );
  }

  function prepareReview(ctx: SetupContext, scope: SetupScope) {
    const session = get(ctx.sessionId);
    if (!session || session.cwd !== ctx.cwd)
      throw Error("Start /peanut setup first.");
    const draft = session.drafts[scope];
    if (!draft) return undefined;
    if (draft.needsRevision)
      throw Error("Correct the rejected revision before reviewing this draft.");
    if (scope === "project") projectConfigTarget(ctx);
    else checkRoutes(ctx, draft);
    return draft;
  }

  function commitReviewedDraft(
    ctx: SetupContext,
    scope: SetupScope,
    draft: SetupDraft,
  ) {
    const session = get(ctx.sessionId);
    const current = session?.drafts[scope];
    if (
      !current ||
      current.change.path !== draft.change.path ||
      current.change.before !== draft.change.before ||
      current.change.json !== draft.change.json ||
      current.needsRevision ||
      draft.needsRevision
    )
      throw Error("Draft changed. Review again.");
    if (scope === "personal") checkRoutes(ctx, draft);
    delete session.drafts[scope];
    if (scope === "project") {
      const target = projectConfigTarget(ctx);
      if (target.path !== draft.change.path) throw Error("Project changed.");
      mkdirSync(dirname(draft.change.path), { recursive: true });
    } else {
      mkdirSync(dirname(draft.change.path), { recursive: true });
    }
    const error = saveChange(draft.change);
    if (error) throw error;
    return `Wrote ${draft.change.path}. Other settings files unchanged.`;
  }

  return {
    personalPath: personal,
    get,
    has: (sessionId: string) => sessions.has(sessionId),
    guidance: (sessionId: string) =>
      sessions.has(sessionId) ? prompt : undefined,
    start,
    end,
    snapshot: (sessionId: string): SetupSessionState | undefined => {
      const existing = sessions.get(sessionId);
      return existing
        ? (JSON.parse(JSON.stringify(existing)) as SetupSessionState)
        : undefined;
    },
    restore: (sessionId: string, state: SetupSessionState | undefined) => {
      if (!state || typeof state.cwd !== "string") sessions.delete(sessionId);
      else
        sessions.set(
          sessionId,
          JSON.parse(JSON.stringify(state)) as SetupSessionState,
        );
    },
    clear: (sessionId?: string) => {
      if (sessionId === undefined) sessions.clear();
      else sessions.delete(sessionId);
    },
    setAllowed,
    readEvidence,
    runInspect,
    runPersonal,
    runProject,
    blockTool,
    onToolError,
    prepareReview,
    commitReviewedDraft,
  };
}
