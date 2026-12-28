import { Type, type Static } from "typebox";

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

export type FinishResult = Static<typeof finishResult>;

export function validateFinishSummary(summary: string) {
  for (const line of summary.split("\n")) {
    if (/^\d+ FAIL /.test(line) && !/(?:\S+:\d+|\S+:\s+\S+)/.test(line))
      throw new Error(
        "A blocking verdict requires evidence: file:line or command: output. Omit unsupported objections.",
      );
  }
}
