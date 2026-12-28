import { diffLines } from "diff";
import type { Change } from "./setup.ts";

// Never interpret terminal controls or bidi overrides from filenames or old files.
export const printable = (text: string) =>
  text.replace(
    /[\p{Cc}\p{Bidi_Control}]/gu,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );

export const reviewLines = (text: string) =>
  text.replace(/\n$/, "").split("\n").map(printable);

export function reviewDiffLines({ before, json }: Change) {
  return diffLines(before ?? "", json).flatMap((part) =>
    reviewLines(part.value).map(
      (line) => (part.added ? "+ " : part.removed ? "- " : "  ") + line,
    ),
  );
}

export function reviewFileLines(change: Change, notes = "") {
  const path = printable(change.path);
  return [
    ...reviewLines(path),
    ...(notes ? reviewLines(notes) : []),
    ...reviewLines(change.json),
  ];
}
