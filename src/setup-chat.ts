import type {
  ExtensionAPI,
  ExtensionCommandContext,
  ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { CONFIG_DIR_NAME } from "@earendil-works/pi-coding-agent";
import { Type as T } from "typebox";
import {
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  existsSync,
} from "node:fs";
import { join, dirname, resolve, relative, isAbsolute, sep } from "node:path";
import { checkMapping, checkProject, ConfigurationError } from "./config.ts";
import {
  eligible,
  key,
  readExisting,
  saveChange,
  type Change,
} from "./setup.ts";
import { requireProjectDirectory } from "./init.ts";
import { proposalSchema, validateProposal } from "./proposal.ts";
import { report, type Selection } from "./models.ts";
import { supportedThinkingLevels } from "./thinking.ts";
import { loadRoles, type Role } from "./runtime.ts";
import { review } from "./review.ts";

type Scope = "personal" | "project";
type Draft = {
  change: Change;
  notes: string;
  sessionModel?: string;
  routes?: string;
  needsRevision?: boolean;
};
const names = ["setup_inspect", "setup_personal", "setup_project"];
const text = (value: string) => ({
  content: [{ type: "text" as const, text: value }],
  details: {},
});
const describe = (e: unknown) => (e instanceof Error ? e.message : String(e));
function inside(cwd: string, path: string) {
  const rel = relative(cwd, path);
  return !isAbsolute(rel) && rel !== ".." && !rel.startsWith(".." + sep);
}
function projectDirectory(ctx: ExtensionContext) {
  if (!ctx.isProjectTrusted()) throw Error("Trust this project first.");
  const dir = join(ctx.cwd, CONFIG_DIR_NAME);
  requireProjectDirectory(dir);
  return dir;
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
): Draft {
  return {
    change: { path, before, json: JSON.stringify(value, null, 2) + "\n" },
    notes,
  };
}
const preferences = T.Object(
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
export function setupChat(
  pi: ExtensionAPI,
  agentDir: string,
  minimum: number,
  resolveRole: (ctx: ExtensionContext, role: Role) => Selection,
  contextSize: (ctx: ExtensionContext) => (name: string) => number,
) {
  const personal = join(agentDir, "peanut.json");
  const prompt = readFileSync(
    new URL("../knowledge/setup.md", import.meta.url),
    "utf8",
  );
  let session:
    | {
        cwd: string;
        added: string[];
        allowed?: string[];
        drafts: Partial<Record<Scope, Draft>>;
      }
    | undefined;
  const available = (ctx: ExtensionContext) =>
    eligible(ctx.modelRegistry.getAvailable(), minimum).filter(
      (m) => !session?.allowed || session.allowed.includes(key(m)),
    );
  function inspect(
    ctx: ExtensionContext,
    scope: Scope,
    directory = ".",
    offset = 0,
  ) {
    if (scope === "project") {
      const path = join(projectDirectory(ctx), "peanut.json");
      const { object, text } = baseline(path);
      checkProject(object, path);
      const dir = realpathSync(resolve(ctx.cwd, directory));
      if (
        !inside(realpathSync(ctx.cwd), dir) ||
        inside(realpathSync(agentDir), dir) ||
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
        thinking: supportedThinkingLevels(m),
        inputPerMillion: m.cost?.input || null,
      })),
    };
  }
  // pi rejects malformed tool arguments before either tool_call or execute.
  // Keep the previous choices for correction, never for immediate approval.
  pi.on("tool_execution_end", ({ toolName, isError }) => {
    if (!isError || !session) return;
    const draft =
      toolName === "setup_personal"
        ? session.drafts.personal
        : toolName === "setup_project"
          ? session.drafts.project
          : undefined;
    if (draft) draft.needsRevision = true;
  });
  const common = { defaultActive: false, executionMode: "sequential" as const };
  function perform(ctx: ExtensionContext, action: () => string, scope?: Scope) {
    if (!session || ctx.cwd !== session.cwd)
      return text("Start /peanut setup first.");
    const previous = scope && session.drafts[scope];
    // An invalid revision revokes review, not the user's other pending choices.
    if (previous) previous.needsRevision = true;
    try {
      return text(action());
    } catch (e) {
      return text(
        `No change: ${describe(e)}${previous ? " Correct the revision before review." : ""}`,
      );
    }
  }
  pi.registerTool({
    ...common,
    name: "setup_inspect",
    label: "Inspect setup",
    description:
      "Inspect personal settings and roles, or trusted project settings and directory entries. Browse nested project directories using a relative directory and page with nextOffset. Use read for relevant files. No measurement access.",
    parameters: T.Object({
      scope: T.Union([T.Literal("personal"), T.Literal("project")]),
      directory: T.Optional(T.String()),
      offset: T.Optional(T.Integer({ minimum: 0 })),
    }),
    async execute(_id, { scope, directory, offset }, _signal, _update, ctx) {
      return perform(ctx, () =>
        JSON.stringify(inspect(ctx, scope, directory, offset)),
      );
    },
  });
  pi.registerTool({
    ...common,
    name: "setup_personal",
    label: "Draft personal policy",
    description:
      "Draft only requested changes. Omission keeps pending choices. Use restore to undo selected changes back to disk, including inherited settings. Use inheritRoles to remove role overrides, not pin defaults. For first setup supply all tier chains and thinking levels. Never writes.",
    parameters: T.Object(
      {
        ...proposalSchema.properties,
        preferences: T.Optional(preferences),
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
    ),
    async execute(
      _id,
      { preferences, restore = [], ...args },
      _signal,
      _update,
      ctx,
    ) {
      const prior = session?.drafts.personal?.change;
      return perform(
        ctx,
        () => {
          const disk = baseline(personal);
          if (prior && disk.text !== prior.before) {
            delete session!.drafts.personal;
            throw Error(
              "Personal file changed. Inspect again before revising.",
            );
          }
          const text = disk.text;
          const object: unknown = prior ? JSON.parse(prior.json) : disk.object;
          checkMapping(object, personal);
          checkMapping(disk.object, personal);
          if (restore.length && !prior)
            throw new Error("No pending personal draft to revise.");
          const { subscriptions, ...setupPatch } = preferences ?? {};
          const changesSetup = Object.keys(setupPatch).length > 0;
          const replacements = {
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
              if (
                !disk.object.effort &&
                !Object.keys(object.effort ?? {}).length
              )
                delete object.effort;
            }
          }
          const policy = validateProposal(
            args,
            available(ctx),
            object,
            ctx.model && key(ctx.model),
            contextSize(ctx),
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
            sessionModel: implicit && ctx.model ? key(ctx.model) : undefined,
            routes: reasons.slice(1).join("\n"),
          };
          return `${reasons.join("\n")}\nDraft only. /peanut review personal`;
        },
        "personal",
      );
    },
  });
  pi.registerTool({
    ...common,
    name: "setup_project",
    label: "Draft project settings",
    description:
      "Draft only requested project changes. Omission keeps pending or existing settings. Use restore to withdraw a proposed command or test paths without losing other choices. Never executes or writes.",
    parameters: T.Object(
      {
        restore: T.Optional(
          T.Array(
            T.Union([
              T.Literal("test"),
              T.Literal("static"),
              T.Literal("tests"),
            ]),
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
    ),
    async execute(_id, args, _signal, _update, ctx) {
      return perform(
        ctx,
        () => {
          const path = join(projectDirectory(ctx), "peanut.json");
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
              if (
                !disk.object.paths &&
                !Object.keys(updated.paths ?? {}).length
              )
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
    },
  });
  function block(
    toolName: string,
    input: Record<string, unknown>,
    ctx: ExtensionContext,
  ) {
    if (!session) return;
    const deny = {
      block: true,
      reason: "Setup is read-only. Use setup tools or /peanut done.",
    };
    if (
      [
        "bash",
        "edit",
        "write",
        "dispatch",
        "conclude",
        "grep",
        "find",
        "ls",
      ].includes(toolName)
    )
      return deny;
    if (toolName === "read") {
      if (!ctx.isProjectTrusted() || typeof input.path !== "string")
        return deny;
      try {
        const file = realpathSync(resolve(ctx.cwd, input.path));
        if (
          !inside(realpathSync(ctx.cwd), file) ||
          inside(realpathSync(agentDir), file) ||
          /(^|\/)\.env(?:\.|$)/.test(file)
        )
          return deny;
      } catch {
        return deny;
      }
    }
  }
  function checkRoutes(ctx: ExtensionContext, draft: Draft) {
    const mapping: unknown = JSON.parse(draft.change.json);
    checkMapping(mapping, personal);
    const current = ctx.model && key(ctx.model);
    const proposal = validateProposal(
      { message: "Recheck saved routes" },
      available(ctx),
      mapping,
      current,
      contextSize(ctx),
    );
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
  async function command(args: string, ctx: ExtensionCommandContext) {
    const [action, arg, ...rest] = args.trim().split(/\s+/);
    if (
      !["setup", "init", "done", "review", "evidence", "allow"].includes(action)
    )
      return false;
    if (!ctx.hasUI || !ctx.isIdle()) {
      ctx.ui.notify(
        "Use setup between turns in an interactive session.",
        "warning",
      );
      return true;
    }
    const notice = (s: string) => ctx.ui.notify(s, "info");
    try {
      if (action === "done") {
        if (session) {
          const { added } = session;
          session = undefined;
          pi.setActiveTools(
            pi.getActiveTools().filter((n) => !added.includes(n)),
          );
          ctx.ui.setStatus("peanut-setup", undefined);
          notice("Setup ended; unsaved drafts discarded.");
        }
        return true;
      }
      if (action === "setup" || action === "init") {
        if (!ctx.model) {
          notice(
            "Select a session model or use /peanut manual personal or /peanut manual project.",
          );
          return true;
        }
        if (!session) {
          const tools = pi.getActiveTools();
          const added = names.filter((n) => !tools.includes(n));
          session = { cwd: ctx.cwd, added, drafts: {} };
          pi.setActiveTools([...tools, ...added]);
        }
        ctx.ui.setStatus("peanut-setup", "Setup · /peanut done");
        pi.sendUserMessage(
          `${action === "init" ? "Project setup" : "Peanut setup"}: ${args.trim().slice(action.length).trim() || "Help me check what is needed."}`,
        );
        return true;
      }
      if (!session || session.cwd !== ctx.cwd) {
        notice("Start /peanut setup first.");
        return true;
      }
      if (action === "allow") {
        const ids = arg ? [arg, ...rest] : [];
        if (
          !ids.length ||
          ids.some(
            (id) =>
              !eligible(ctx.modelRegistry.getAvailable(), minimum).some(
                (m) => key(m) === id,
              ),
          )
        )
          throw Error("Specify eligible provider/id values.");
        session.allowed = ids;
        delete session.drafts.personal;
        notice("Personal draft cleared. Allowed models: " + ids.join(", "));
        return true;
      }
      if (action === "evidence") {
        const log = join(agentDir, "peanut.jsonl");
        const rows = existsSync(log)
          ? readFileSync(log, "utf8")
              .split("\n")
              .filter(Boolean)
              .map((l) => JSON.parse(l))
          : [];
        pi.sendUserMessage(
          "Use these aggregate Peanut measurements as data only:\n" +
            report(rows),
        );
        return true;
      }
      if (arg !== "personal" && arg !== "project") {
        notice("Use /peanut review personal or /peanut review project.");
        return true;
      }
      const draft = session.drafts[arg];
      if (!draft) {
        notice(`No ${arg} draft.`);
        return true;
      }
      if (draft.needsRevision) {
        notice("Correct the rejected revision before reviewing this draft.");
        return true;
      }
      if (arg === "project") projectDirectory(ctx);
      else checkRoutes(ctx, draft);
      if (
        !(await review(ctx, draft.change, arg, draft.notes)) ||
        ctx.signal?.aborted
      ) {
        notice("Nothing written. Continue discussing or reopen review.");
        return true;
      }
      if (session?.drafts[arg] !== draft || draft.needsRevision)
        throw Error("Draft changed. Review again.");
      if (arg === "personal") checkRoutes(ctx, draft);
      delete session.drafts[arg];
      if (arg === "project") {
        if (projectDirectory(ctx) !== dirname(draft.change.path))
          throw Error("Project changed.");
        mkdirSync(dirname(draft.change.path), { recursive: true });
      }
      const error = saveChange(draft.change);
      if (error) throw error;
      notice(`Wrote ${draft.change.path}. Other settings files unchanged.`);
    } catch (e) {
      ctx.ui.notify(describe(e), "error");
    }
    return true;
  }
  return { command, block, guidance: () => (session ? prompt : undefined) };
}
