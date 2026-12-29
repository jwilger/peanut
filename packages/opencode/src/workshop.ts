import { Tool } from "@opencode/plugin/effect";
import { Effect } from "effect";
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
        return yield* Effect.tryPromise({
          try: async (signal) => {
            await guard(context.sessionID);
            const result = await runWorkshop(directory, input, {
              signal,
              readText: async (path) => {
                if (!context.tool?.call)
                  throw Error(
                    "OpenCode did not provide a native model reader.",
                  );
                const { output, metadata } = await Effect.runPromiseWith(
                  runtime,
                )(context.tool.call("read", { path: `./${path}` }), { signal });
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
            if (result.isError) throw new Error(result.text);
            return {
              content: result.text.replace(
                /^Local SVG: /,
                "Local SVG on OpenCode server: ",
              ),
            };
          },
          catch: (error) =>
            new Tool.Error({
              message: error instanceof Error ? error.message : String(error),
              error,
            }),
        });
      }),
  } satisfies Tool.Info;
}
