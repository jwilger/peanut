import { Tool } from "@opencode/plugin/effect";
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

export type WorkshopGuard = (sessionID: string) => Promise<void>;

export function workshopTool(directory: string, guard: WorkshopGuard) {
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
        const { result, nativeFailure } = yield* Effect.tryPromise({
          try: async (signal) => {
            await guard(context.sessionID);
            let nativeFailure: Cause.Cause<Tool.Error> | undefined;
            const result = await runWorkshop(directory, input, {
              signal,
              readText: async (path) => {
                if (!context.tool?.call)
                  throw Error(
                    "OpenCode did not provide a native model reader.",
                  );
                const read = await Effect.runPromiseExitWith(runtime)(
                  context.tool.call("read", { path: `./${path}` }),
                  { signal },
                );
                if (Exit.isFailure(read)) {
                  nativeFailure = read.cause;
                  throw Error(`Unable to read ${path}`);
                }
                const { output, metadata } = read.value;
                if (
                  metadata?.truncated !== false ||
                  !Value.Check(wholeText, output)
                )
                  throw Error(
                    `Read incomplete for ${path}: supply a whole text file that fits one OpenCode read.`,
                  );
                return output.content;
              },
            });
            return { result, nativeFailure };
          },
          catch: (error) =>
            new Tool.Error({
              message: error instanceof Error ? error.message : String(error),
              error,
            }),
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
