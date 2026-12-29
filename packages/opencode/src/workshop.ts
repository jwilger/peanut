import { Tool, type Plugin } from "@opencode/plugin/effect";
import { Effect, Exit, type Cause } from "effect";
import { Type } from "typebox";
import { Value } from "typebox/value";
import {
  runWorkshop,
  workshopDescription,
  workshopParameters,
} from "peanut-core/workshop";

const wholeText = Type.Object(
  {
    type: Type.Literal("text"),
    offset: Type.Literal(1),
    content: Type.String(),
  },
  { additionalProperties: false },
);

function toToolError(error: unknown) {
  return new Tool.Error({
    message: error instanceof Error ? error.message : String(error),
    error,
  });
}

export type WorkshopGuard = (sessionID: string) => Promise<void>;

export function workshopTool(
  directory: string,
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
        // Nested host calls need the invocation's Effect context, including the
        // working environment for this step. Plugin setup's context is not it.
        const runtime = yield* Effect.context<never>();
        yield* Effect.tryPromise({
          try: () => guard(context.sessionID),
          catch: toToolError,
        });
        yield* assertPermission({
          sessionID: context.sessionID,
          agent: context.agent,
          action: "workshop",
          resources: ["*"],
          save: ["*"],
          source: {
            type: "tool",
            messageID: context.messageID,
            id: context.id,
          },
        });
        const { result, nativeFailure } = yield* Effect.tryPromise({
          try: async (signal) => {
            let nativeFailure: Cause.Cause<Tool.Error> | undefined;
            const result = await runWorkshop(directory, input, {
              signal,
              readText: async (path) => {
                if (!context.tool?.call)
                  throw Error(
                    "OpenCode did not provide a native model reader.",
                  );
                const requested = `./${path}`;
                const read = await Effect.runPromiseExitWith(runtime)(
                  context.tool.call("read", { path: requested }),
                  { signal },
                );
                if (Exit.isFailure(read)) {
                  nativeFailure = read.cause;
                  throw Error(`Unable to read ${path}`);
                }
                const { output, metadata, content } = read.value;
                if (
                  metadata?.truncated !== false ||
                  !Value.Check(wholeText, output)
                )
                  throw Error(
                    `Read incomplete for ${path}: supply a whole text file that fits one OpenCode read.`,
                  );
                // OpenCode's reader can substitute a similarly named sibling.
                // The read result names the opened path only in its display header.
                const prefix = `Read file ${requested}, `;
                const first = content?.[0];
                const header =
                  first && typeof first !== "string" && first.type === "text"
                    ? first.text.split("\n", 1)[0]
                    : "";
                if (
                  !header.startsWith(prefix) ||
                  !/^(?:0 lines|lines 1-[1-9]\d*)$/.test(
                    header.slice(prefix.length),
                  )
                )
                  throw Error(
                    `Cannot confirm the exact filename for ${path} from OpenCode's read result.`,
                  );
                return output.content;
              },
            });
            return { result, nativeFailure };
          },
          catch: toToolError,
        });
        // Preserve native causes, including permission-decline defects that
        // the host recognizes as stopping the turn, rather than squashing them.
        if (nativeFailure) return yield* Effect.failCause(nativeFailure);
        if (result.isError)
          return yield* new Tool.Error({ message: result.text });
        return {
          content: result.text.replace(
            /^Local SVG: /,
            "Local SVG on OpenCode server: ",
          ),
        };
      }),
  } satisfies Tool.Info;
}
