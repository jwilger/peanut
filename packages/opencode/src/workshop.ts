import { isAbsolute } from "node:path";
import { Tool, type Plugin } from "@opencode/plugin/effect";
import { Context, Effect, Exit, type Cause } from "effect";
import {
  runWorkshop,
  workshopDescription,
  workshopParameters,
} from "peanut-core/workshop";

// OpenCode 2.6.7 supplies this internal reference for every agent step,
// including an explicit undefined for the default directory. The public
// plugin API does not expose the current working environment. Treat the
// presence and supported host version as preconditions, not fallbacks.
const cwdReference = Context.Service<unknown>(
  "@opencode/Environment/CurrentWorkingDirectory",
);
const missingCwd = Symbol("missing OpenCode working directory context");
type Host = Pick<Plugin.Context, "app" | "location">;

function object(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  return Object.fromEntries(Object.entries(value));
}

function localDirectory(host: Host, runtime: Context.Context<never>) {
  const active = Context.getOrElse(runtime, cwdReference, () => missingCwd);
  if (
    process.platform !== "linux" ||
    !/^2\.6\.7(?:\+[\w.-]+)?$/.test(host.app.version) ||
    active === missingCwd
  ) {
    throw Error(
      "This OpenCode host cannot verify the active local model directory.",
    );
  }
  if (active === undefined && host.location.workspaceID === undefined)
    return host.location.directory;
  const cwd = object(active);
  const environment = object(cwd?.environment);
  if (
    host.location.workspaceID !== undefined ||
    environment?.id !== "local" ||
    environment.local !== true ||
    environment.available !== true ||
    typeof cwd?.absolute !== "string" ||
    !isAbsolute(cwd.absolute)
  ) {
    throw Error(
      "OpenCode workshop cannot verify model files in a remote or unavailable workspace.",
    );
  }
  return cwd.absolute;
}

function toToolError(error: unknown) {
  return new Tool.Error({
    message: error instanceof Error ? error.message : String(error),
    error,
  });
}

export type WorkshopGuard = (sessionID: string) => Promise<void>;

export function workshopTool(
  host: Host,
  guard: WorkshopGuard,
  assertPermission: Plugin.Context["permission"]["assert"],
) {
  return {
    name: "workshop",
    description: workshopDescription,
    input: { ...workshopParameters },
    options: { codemode: false },
    execute: (input: unknown, context: Tool.Context) =>
      Effect.gen(function* () {
        const runtime = yield* Effect.context<never>();
        yield* Effect.tryPromise({
          try: () => guard(context.sessionID),
          catch: toToolError,
        });
        const permissionSource = {
          sessionID: context.sessionID,
          agent: context.agent,
          source: {
            type: "tool" as const,
            messageID: context.messageID,
            id: context.id,
          },
        };
        yield* assertPermission({
          ...permissionSource,
          action: "workshop",
          resources: ["*"],
          save: ["*"],
        });
        const { result, nativeFailure } = yield* Effect.tryPromise({
          try: async (signal) => {
            let nativeFailure: Cause.Cause<Tool.Error> | undefined;
            const action = object(input)?.action;
            const directory =
              action === "guide" || action === "example"
                ? host.location.directory
                : localDirectory(host, runtime);
            const result = await runWorkshop(directory, input, {
              signal,
              canonicalDirectory: true,
              authorizeRead: async (path) => {
                const authorized = await Effect.runPromiseExitWith(runtime)(
                  assertPermission({
                    ...permissionSource,
                    action: "read",
                    resources: [path],
                    // Match OpenCode 2.6.7's native local read prompt and saved rule.
                    save: ["*"],
                  }),
                  { signal },
                );
                if (Exit.isFailure(authorized)) {
                  nativeFailure = authorized.cause;
                  // runWorkshop rethrows authorization failures. Catch that
                  // throw below to carry the original OpenCode settlement.
                  throw Error(`Model read not permitted: ${path}`);
                }
              },
            }).catch((error: unknown) => {
              if (!nativeFailure) throw error;
              return undefined;
            });
            return { result, nativeFailure };
          },
          catch: toToolError,
        });
        // Preserve native causes, including permission-decline defects that
        // the host recognizes as stopping the turn, rather than squashing them.
        if (nativeFailure) return yield* Effect.failCause(nativeFailure);
        if (!result || result.isError)
          return yield* new Tool.Error({
            message: result?.text ?? "Workshop action failed.",
          });
        return {
          content: result.text.replace(
            /^Local SVG: /,
            "Local SVG on OpenCode server: ",
          ),
        };
      }),
  } satisfies Tool.Info;
}
