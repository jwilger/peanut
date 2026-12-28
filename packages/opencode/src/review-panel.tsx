/** @jsxImportSource @opentui/solid */
import { usePlugin } from "@opencode/plugin/tui";
import type { PanelInput } from "@opencode/plugin/tui/context";
import { createMemo, createSignal, For } from "solid-js";
import type { Change } from "peanut-core/setup";
import {
  computeReviewView,
  createReviewState,
  reduceReviewState,
  type ReviewAction,
  type ReviewScope,
} from "./review-state.ts";

export type ActiveReview = {
  sessionID: string;
  scope: ReviewScope;
  change: Change;
  notes: string;
  resolve: (approved: boolean) => void;
};

export function ReviewPanel(props: {
  panel: PanelInput;
  review: ActiveReview;
  onFinish: (approved: boolean) => void;
}) {
  const context = usePlugin();
  const [state, setState] = createSignal(
    createReviewState(
      props.review.change,
      props.review.scope,
      props.review.notes,
    ),
  );

  const columns = () => Math.max(1, props.panel.width);
  const rows = () =>
    Math.max(1, (context.renderer as { height?: number }).height ?? 24);
  const view = createMemo(() => computeReviewView(state(), columns(), rows()));

  const dispatch = (action: ReviewAction) => {
    const { next, decision } = reduceReviewState(
      state(),
      action,
      columns(),
      rows(),
    );
    setState(next);
    if (decision !== undefined) {
      props.panel.close();
      props.onFinish(decision);
    }
  };

  context.keymap.layer(() => ({
    commands: [
      {
        id: "peanut.review.cancel.esc",
        bind: "escape",
        run: () => dispatch("cancel"),
      },
      {
        id: "peanut.review.cancel.enter",
        bind: "return",
        run: () => dispatch("cancel"),
      },
      {
        id: "peanut.review.confirm",
        bind: "r",
        run: () => dispatch("open_confirm"),
      },
      {
        id: "peanut.review.confirm.shift",
        bind: "shift+r",
        run: () => dispatch("open_confirm"),
      },
      {
        id: "peanut.review.yes",
        bind: "y",
        run: () => dispatch("confirm_write"),
      },
      {
        id: "peanut.review.yes.shift",
        bind: "shift+y",
        run: () => dispatch("confirm_write"),
      },
      {
        id: "peanut.review.diff",
        bind: "d",
        run: () => dispatch("toggle_diff"),
      },
      {
        id: "peanut.review.diff.shift",
        bind: "shift+d",
        run: () => dispatch("toggle_diff"),
      },
      { id: "peanut.review.up", bind: "up", run: () => dispatch("up") },
      { id: "peanut.review.down", bind: "down", run: () => dispatch("down") },
      {
        id: "peanut.review.pgup",
        bind: "pageup",
        run: () => dispatch("page_up"),
      },
      {
        id: "peanut.review.pgdn",
        bind: "pagedown",
        run: () => dispatch("page_down"),
      },
      { id: "peanut.review.home", bind: "home", run: () => dispatch("home") },
      { id: "peanut.review.end", bind: "end", run: () => dispatch("end") },
    ],
  }));

  return (
    <box flexDirection="column" width="100%" height="100%">
      <box paddingLeft={1} paddingRight={1}>
        <text fg={context.theme.text.base}>
          <b>{view().title}</b>
        </text>
      </box>
      <box flexDirection="column" flexGrow={1} paddingLeft={1} paddingRight={1}>
        <For each={view().body}>
          {(line) => <text fg={context.theme.text.base}>{line}</text>}
        </For>
      </box>
      <box flexDirection="column" paddingLeft={1} paddingRight={1}>
        <For each={view().hints}>
          {(hint) => <text fg={context.theme.text.muted}>{hint}</text>}
        </For>
      </box>
    </box>
  );
}
