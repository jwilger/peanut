// Direct observations: fixture confinement and measurement, no prompt changes.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { resolve } from "node:path";
import { lstatSync } from "node:fs";

export default function guard(pi: ExtensionAPI) {
  pi.on("tool_call", (event, ctx) => {
    const { toolName, input } = event;
    if (toolName !== "read" && toolName !== "edit" && toolName !== "write")
      return { block: true, reason: "Only fixture file tools are available." };
    const writingTest = process.env.PEANUT_DIRECT_TASK === "B8";
    const targetFile = writingTest ? "shipment.test.mjs" : "packing.mjs";
    const files =
      toolName === "read" && !writingTest
        ? [targetFile, "README.md"]
        : [targetFile];
    for (const name of files) {
      const path = resolve(ctx.cwd, name);
      if (
        typeof input.path === "string" &&
        [name, `./${name}`, path].includes(input.path) &&
        lstatSync(path, { throwIfNoEntry: false })?.isFile()
      ) {
        const target = writingTest
          ? "test"
          : name === "README.md"
            ? "doc"
            : "source";
        const spelling = input.path === path ? "absolute" : "relative";
        process.stderr.write(
          `packing-path:${toolName}:${target}:${spelling}\n`,
        );
        return;
      }
    }
    process.stderr.write(`packing-path:${toolName}:blocked:other\n`);
    return {
      block: true,
      reason: writingTest
        ? "Only shipment.test.mjs is available."
        : "Only fixture files may be read; only packing.mjs may be edited.",
    };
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
