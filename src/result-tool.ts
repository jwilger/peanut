import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

export const finishResult = Type.Object(
  {
    status: Type.Union([
      Type.Literal("done"),
      Type.Literal("blocked"),
      Type.Literal("refused"),
    ]),
    summary: Type.String({
      description:
        "Short outcome or reason with Evidence: <observations> and Unverified: <gaps or none>. For verification instead use only the requested numbered PASS/FAIL lines with evidence.",
      pattern: String.raw`^(?:[\s\S]*Evidence:\s*\S[\s\S]*\sUnverified:\s*\S[\s\S]*|\d+ (?:PASS|FAIL) \S[^\n]*(?:\n\d+ (?:PASS|FAIL) \S[^\n]*)*)$`,
      maxLength: 4096,
    }),
  },
  { additionalProperties: false },
);

export default function resultTool(pi: ExtensionAPI) {
  pi.registerTool({
    name: "finish",
    label: "Finish",
    exposure: "model-only",
    description: "Submit the final task result and stop.",
    promptSnippet: "Submit the final result",
    promptGuidelines: [
      "Always call finish alone as your last action, including when blocked or refusing.",
    ],
    parameters: finishResult,
    async execute(_id, details) {
      for (const line of details.summary.split("\n")) {
        if (/^\d+ FAIL /.test(line) && !/(?:\S+:\d+|\S+:\s+\S+)/.test(line))
          throw new Error(
            "A blocking verdict requires evidence: file:line or command: output. Omit unsupported objections.",
          );
      }
      return {
        content: [{ type: "text", text: "Result submitted." }],
        details,
        terminate: true,
      };
    },
  });
}
