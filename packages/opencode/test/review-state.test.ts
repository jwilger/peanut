import assert from "node:assert/strict";
import test from "node:test";
import {
  computeReviewView,
  createReviewState,
  reduceReviewState,
} from "../src/review-state.ts";

const sampleChange = {
  path: "/tmp/project/.peanut.json",
  before: '{\n  "checks": {\n    "test": "old"\n  }\n}\n',
  json: '{\n  "checks": {\n    "test": "node --test",\n    "static": "npm run check"\n  }\n}\n',
};

test("review state escapes control/bidi characters, scrolls, toggles diff, and requires R then Y", () => {
  let state = createReviewState(
    {
      ...sampleChange,
      path: "/tmp/\u202eevil\x1b[31m/.peanut.json",
    },
    "project",
    "Line 1\nLine 2\nLine 3\nLine 4\nLine 5",
  );

  // Confirm write before opening confirmation does nothing.
  let res = reduceReviewState(state, "confirm_write", 60, 10);
  assert.equal(res.decision, undefined);

  const initial = computeReviewView(state, 60, 10);
  assert.match(initial.title, /Review · project file/);
  assert.ok(initial.body.some((l) => l.includes("\\u202e")));
  assert.ok(!initial.body.some((l) => l.includes("\x1b")));

  // Scroll down & home/end.
  state = reduceReviewState(state, "end", 60, 10).next;
  assert.ok(state.position > 0);
  state = reduceReviewState(state, "home", 60, 10).next;
  assert.equal(state.position, 0);

  // Toggle diff resets scroll and displays +/- diff lines.
  state = reduceReviewState(state, "down", 60, 10).next;
  state = reduceReviewState(state, "toggle_diff", 60, 10).next;
  assert.equal(state.diff, true);
  assert.equal(state.position, 0);
  const diffView = computeReviewView(state, 60, 10);
  assert.match(diffView.title, /Review · project diff/);
  assert.ok(diffView.body.some((l) => l.startsWith("+ ")));
  assert.ok(diffView.body.some((l) => l.startsWith("- ")));

  // R opens confirmation; Esc cancels without writing.
  state = reduceReviewState(state, "open_confirm", 60, 10).next;
  assert.equal(state.confirm, true);
  const confirmView = computeReviewView(state, 60, 10);
  assert.equal(confirmView.canWrite, true);
  assert.match(confirmView.title, /Write reviewed project settings\?/);
  assert.equal(reduceReviewState(state, "cancel", 60, 10).decision, false);

  // Y confirms write when viewport fits.
  res = reduceReviewState(state, "confirm_write", 60, 10);
  assert.equal(res.decision, true);
});

test("review state blocks writing when viewport is too small or destination cannot fit", () => {
  let state = createReviewState(
    { ...sampleChange, path: `/${"a".repeat(300)}/.peanut.json` },
    "personal",
  );
  // Viewport < 40x8 cannot confirm.
  const tiny = computeReviewView(state, 30, 6);
  assert.match(tiny.title, /Resize to 40x8/);
  assert.equal(tiny.canWrite, false);
  assert.equal(
    reduceReviewState(state, "open_confirm", 30, 6).next.confirm,
    false,
  );

  // Destination wraps past rows - 5 on 40x8 -> refuses write.
  state = reduceReviewState(state, "open_confirm", 40, 8).next;
  const cramped = computeReviewView(state, 40, 8);
  assert.match(cramped.title, /Resize to show destination/);
  assert.equal(cramped.canWrite, false);
  assert.equal(
    reduceReviewState(state, "confirm_write", 40, 8).decision,
    undefined,
  );
});

test("TSX entrypoints declare @jsxImportSource @opentui/solid pragma for node_modules Bun loading", async () => {
  const { readFileSync } = await import("node:fs");
  for (const file of ["../src/tui.tsx", "../src/review-panel.tsx"]) {
    const source = readFileSync(new URL(file, import.meta.url), "utf8");
    assert.ok(
      source.startsWith("/** @jsxImportSource @opentui/solid */"),
      `${file} must carry the @jsxImportSource pragma because Bun ignores tsconfig.json inside node_modules`,
    );
  }
});
