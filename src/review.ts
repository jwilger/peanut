import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
  matchesKey,
  sliceByColumn,
  visibleWidth,
  truncateToWidth,
} from "@earendil-works/pi-tui";
import { diffLines } from "diff";
import type { Change } from "./setup.ts";

// Never interpret terminal controls or bidi overrides from filenames or old files.
const printable = (text: string) =>
  text.replace(
    /[\p{Cc}\p{Bidi_Control}]/gu,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
const lines = (s: string) => s.replace(/\n$/, "").split("\n").map(printable);
// Prose word wrapping drops whitespace at breaks; preserve JSON string contents.
function wrap(line: string, width: number) {
  const chunks: string[] = [];
  const size = visibleWidth(line);
  for (let at = 0; at < size;) {
    const chunk = sliceByColumn(line, at, width, true);
    const used = visibleWidth(chunk);
    if (!used) throw Error("Cannot display the complete line safely.");
    chunks.push(chunk);
    at += used;
  }
  return chunks.length ? chunks : [""];
}
function changes({ before, json }: Change) {
  return diffLines(before ?? "", json).flatMap((part) =>
    lines(part.value).map(
      (line) => (part.added ? "+ " : part.removed ? "- " : "  ") + line,
    ),
  );
}

export async function review(
  ctx: ExtensionContext,
  change: Change,
  scope: "project" | "personal",
  notes = "",
) {
  if (ctx.mode && ctx.mode !== "tui") {
    ctx.ui.notify(
      "Review requires an interactive pi terminal. Nothing written.",
      "warning",
    );
    return false;
  }
  const path = printable(change.path);
  const file = [
    ...lines(path),
    ...(notes ? lines(notes) : []),
    ...lines(change.json),
  ];
  return ctx.ui.custom<boolean>(
    (tui, theme, _keys, done) => {
      let diff = false,
        confirm = false,
        position = 0,
        height = 0,
        last = 0,
        columns = 0,
        rows = 0,
        canWrite = false;
      let delta: string[] | undefined;
      let cache: { width: number; diff: boolean; body: string[] } | undefined;
      function bar(text: string) {
        return theme.style(truncateToWidth(` ${text}`, columns, "…", true), {
          bold: true,
          inverse: true,
        });
      }
      // Pi composites only the rows we return. Cover the editor even when
      // the draft is short, and keep actions where the prompt used to be.
      function screen(title: string, body: string[], hints: string[] = []) {
        return [
          bar(title),
          ...body,
          ...Array<string>(rows - 1 - body.length - hints.length).fill(""),
          ...hints,
        ];
      }
      function render(width: number) {
        columns = width;
        rows = tui.terminal.rows;
        canWrite = false;
        if (width < 40 || rows < 8) {
          confirm = false;
          return rows > 0 ? screen("Resize to 40x8 · Esc exits", []) : [];
        }
        if (confirm) {
          const destination = wrap(path, width);
          canWrite =
            destination.length <= rows - 5 &&
            destination.every((line) => visibleWidth(line) <= width);
          if (!canWrite)
            return screen(
              "Resize to show destination",
              [],
              [bar("Esc: return without writing")],
            );
          return screen(`Write reviewed ${scope} settings?`, destination, [
            bar("Enter / Esc: No, discuss"),
            bar("Y: Yes, write this exact file"),
          ]);
        }
        if (!cache || cache.width !== width || cache.diff !== diff) {
          const source = diff ? [path, ...(delta ??= changes(change))] : file;
          cache = {
            width,
            diff,
            body: source.flatMap((line) => wrap(line, width)),
          };
        }
        const body = cache.body;
        height = rows - 4;
        last = Math.max(0, body.length - height);
        position = Math.max(0, Math.min(position, last));
        const end = Math.min(body.length, position + height);
        return screen(
          `Review · ${scope} ${diff ? "diff" : "file"}  ${position + 1}-${end}/${body.length}`,
          body.slice(position, end),
          [
            theme.style(" ↑↓ PgUp/PgDn Home/End  D: file/diff", { bold: true }),
            bar("R: review write  Esc: discuss"),
          ],
        );
      }
      return {
        render,
        invalidate() {
          cache = undefined;
          canWrite = false;
        },
        handleInput(key: string) {
          if (matchesKey(key, "escape") || matchesKey(key, "enter"))
            return done(false);
          if (
            tui.terminal.rows !== rows ||
            tui.terminal.columns !== columns ||
            columns < 40 ||
            rows < 8
          ) {
            canWrite = false;
            tui.requestRender();
            return;
          }
          if (confirm) {
            if (
              canWrite &&
              (matchesKey(key, "y") || matchesKey(key, "shift+y"))
            )
              done(true);
            return;
          }
          if (matchesKey(key, "r") || matchesKey(key, "shift+r"))
            confirm = true;
          else if (matchesKey(key, "d") || matchesKey(key, "shift+d")) {
            diff = !diff;
            position = 0;
          } else if (matchesKey(key, "home")) position = 0;
          else if (matchesKey(key, "end")) position = last;
          else if (matchesKey(key, "up")) position--;
          else if (matchesKey(key, "down")) position++;
          else if (matchesKey(key, "pageUp")) position -= height;
          else if (matchesKey(key, "pageDown")) position += height;
          tui.requestRender();
        },
      };
    },
    {
      overlay: true,
      overlayOptions: { width: "100%", anchor: "top-left" },
      blocked: { kind: "permission", message: `Review ${scope} settings` },
    },
  );
}
