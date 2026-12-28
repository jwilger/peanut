import type { Change } from "peanut-core/setup";
import {
  printable,
  reviewDiffLines,
  reviewFileLines,
} from "peanut-core/review-model";

export type ReviewScope = "personal" | "project";

export type ReviewState = {
  scope: ReviewScope;
  change: Change;
  notes: string;
  diff: boolean;
  confirm: boolean;
  position: number;
};

export type ReviewView = {
  title: string;
  body: string[];
  hints: string[];
  canWrite: boolean;
  height: number;
  last: number;
};

// Grapheme/codepoint-safe fixed-width line slicing preserving exact JSON whitespace.
export function wrapLine(line: string, width: number): string[] {
  if (width < 1) return [""];
  const chars = Array.from(line);
  if (!chars.length) return [""];
  const out: string[] = [];
  for (let i = 0; i < chars.length; i += width) {
    out.push(chars.slice(i, i + width).join(""));
  }
  return out;
}

export function createReviewState(
  change: Change,
  scope: ReviewScope,
  notes = "",
): ReviewState {
  return {
    scope,
    change,
    notes,
    diff: false,
    confirm: false,
    position: 0,
  };
}

export function computeReviewView(
  state: ReviewState,
  columns: number,
  rows: number,
): ReviewView {
  if (columns < 40 || rows < 8) {
    return {
      title: "Resize to 40x8 · Esc exits",
      body: [],
      hints: ["Esc: return without writing"],
      canWrite: false,
      height: 0,
      last: 0,
    };
  }
  const safePath = printable(state.change.path);
  if (state.confirm) {
    const destination = wrapLine(safePath, columns);
    const canWrite = destination.length <= rows - 5;
    if (!canWrite) {
      return {
        title: "Resize to show destination",
        body: [],
        hints: ["Esc: return without writing"],
        canWrite: false,
        height: 0,
        last: 0,
      };
    }
    return {
      title: `Write reviewed ${state.scope} settings?`,
      body: destination,
      hints: ["Enter / Esc: No, discuss", "Y: Yes, write this exact file"],
      canWrite: true,
      height: rows - 4,
      last: 0,
    };
  }
  const source = state.diff
    ? [safePath, ...reviewDiffLines(state.change)]
    : reviewFileLines(state.change, state.notes);
  const body = source.flatMap((line) => wrapLine(line, columns));
  const height = Math.max(1, rows - 4);
  const last = Math.max(0, body.length - height);
  const position = Math.max(0, Math.min(state.position, last));
  const end = Math.min(body.length, position + height);
  return {
    title: `Review · ${state.scope} ${state.diff ? "diff" : "file"}  ${position + 1}-${end}/${body.length}`,
    body: body.slice(position, end),
    hints: [
      "↑↓ PgUp/PgDn Home/End  D: file/diff",
      "R: review write  Esc: discuss",
    ],
    canWrite: false,
    height,
    last,
  };
}

export type ReviewAction =
  | "cancel"
  | "confirm_write"
  | "open_confirm"
  | "toggle_diff"
  | "up"
  | "down"
  | "page_up"
  | "page_down"
  | "home"
  | "end";

export function reduceReviewState(
  state: ReviewState,
  action: ReviewAction,
  columns: number,
  rows: number,
): { next: ReviewState; decision?: boolean } {
  if (action === "cancel") return { next: state, decision: false };
  const view = computeReviewView(state, columns, rows);
  if (columns < 40 || rows < 8) {
    return { next: { ...state, confirm: false } };
  }
  if (state.confirm) {
    if (action === "confirm_write" && view.canWrite)
      return { next: state, decision: true };
    return { next: state };
  }
  switch (action) {
    case "open_confirm":
      return { next: { ...state, confirm: true } };
    case "toggle_diff":
      return { next: { ...state, diff: !state.diff, position: 0 } };
    case "home":
      return { next: { ...state, position: 0 } };
    case "end":
      return { next: { ...state, position: view.last } };
    case "up":
      return { next: { ...state, position: Math.max(0, state.position - 1) } };
    case "down":
      return {
        next: { ...state, position: Math.min(view.last, state.position + 1) },
      };
    case "page_up":
      return {
        next: {
          ...state,
          position: Math.max(0, state.position - view.height),
        },
      };
    case "page_down":
      return {
        next: {
          ...state,
          position: Math.min(view.last, state.position + view.height),
        },
      };
    default:
      return { next: state };
  }
}
