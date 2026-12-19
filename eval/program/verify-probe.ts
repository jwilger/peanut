// B19 permits two fixture paths. B20 permits finish alone. Log metadata only.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { appendFileSync, lstatSync } from "node:fs";
import { join } from "node:path";

export default function probe(pi: ExtensionAPI) {
  const supplied = process.env.PEANUT_B20 === "yes";
  const sink = process.env.B19_EVENTS;
  if (!sink) throw Error("Missing B19 event sink");
  const emit = (event: Record<string, string | number | boolean | null>) =>
    appendFileSync(sink, JSON.stringify(event) + "\n");
  pi.on("before_provider_request", ({ payload }, ctx) => {
    if (ctx.model?.provider !== "splash" || ctx.model.id !== "qwen4-unbound")
      throw Error("Unexpected route");
    const body = payload as {
      tools?: { name?: string; function?: { name?: string } }[];
      reasoning_effort?: string;
      reasoning?: { effort?: string };
    };
    const effort = body.reasoning_effort ?? body.reasoning?.effort;
    const finishOnly =
      body.tools?.length === 1 &&
      (body.tools[0].function?.name ?? body.tools[0].name) === "finish";
    emit({
      finishOnly,
      effective: pi.getThinkingLevel(),
      effort:
        effort && ["none", "off", "low", "high", "xhigh"].includes(effort)
          ? effort
          : null,
    });
  });
  pi.on("tool_call", ({ toolName, input }, ctx) => {
    if (toolName === "finish") return;
    if (!supplied && toolName === "read" && "path" in input) {
      for (const name of ["README.md", "packing.mjs"]) {
        const file = join(ctx.cwd, name);
        if (
          typeof input.path === "string" &&
          [name, "./" + name, file].includes(input.path) &&
          lstatSync(file).isFile()
        ) {
          emit({ read: name });
          return;
        }
      }
    }
    emit({ blocked: true });
    return {
      block: true,
      reason: supplied
        ? "Only finish is permitted."
        : "Use only README.md or packing.mjs.",
    };
  });
  pi.on("tool_execution_end", (e) => {
    emit({
      tool: e.toolName === "finish" ? "finish" : "read",
      error: e.isError,
    });
  });
  pi.on("message_end", ({ message }) => {
    if (message.role === "assistant")
      emit({
        stop: message.stopReason,
        cache: message.usage?.cacheRead ?? null,
      });
  });
}
