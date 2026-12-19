// B1 measurement and fixture confinement only. No system prompt or tool changes.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { resolve } from "node:path";
import { lstatSync } from "node:fs";

export default function guard(pi: ExtensionAPI) {
  pi.on("tool_call", (event, ctx) => {
    const path = resolve(ctx.cwd, "packing.mjs");
    if (
      (event.toolName !== "edit" && event.toolName !== "write") ||
      typeof event.input.path !== "string" ||
      !["packing.mjs", "./packing.mjs", path].includes(event.input.path) ||
      !lstatSync(path, { throwIfNoEntry: false })?.isFile()
    ) {
      return { block: true, reason: "Only packing.mjs may be edited." };
    }
  });
  pi.on("before_provider_request", (event) => {
    const body = event.payload as {
      reasoning_effort?: unknown;
      reasoning?: { effort?: unknown };
    };
    const level = body?.reasoning_effort ?? body?.reasoning?.effort;
    const known =
      typeof level === "string" &&
      [
        "none",
        "off",
        "minimal",
        "low",
        "medium",
        "high",
        "xhigh",
        "max",
      ].includes(level);
    process.stderr.write(`B1-effort:${known ? level : "unobserved"}\n`);
  });
  pi.on("session_start", () => {
    process.stderr.write("B1-guard:ready\n");
  });
}
