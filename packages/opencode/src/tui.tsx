/** @jsxImportSource @opentui/solid */
import { Plugin, usePlugin } from "@opencode/plugin/tui";
import type { PanelInput } from "@opencode/plugin/tui/context";
import { createSignal, Show } from "solid-js";
import type { Change } from "peanut-core/setup";
import { runManualPersonal, runManualProject } from "./manual-ui.ts";
import { ReviewPanel, type ActiveReview } from "./review-panel.tsx";
import type { ReviewScope } from "./review-state.ts";
import { PeanutRpc } from "./rpc.ts";

type SessionStatus = {
  role?: string;
  mode: "auto" | "pinned" | "off";
  setupActive: boolean;
};

function OutputPanel(props: { panel: PanelInput; message: string }) {
  const context = usePlugin();
  context.keymap.layer(() => ({
    commands: [
      { id: "peanut.output.close", bind: "escape", run: props.panel.close },
    ],
  }));

  return (
    <box flexDirection="column" width="100%" height="100%" paddingX={1}>
      <text fg={context.theme.text.base}>
        <b>Peanut</b>
      </text>
      <scrollbox flexGrow={1} minHeight={0} focused={props.panel.focused}>
        <text fg={context.theme.text.base} wrapMode="word">
          {props.message}
        </text>
      </scrollbox>
      <text fg={context.theme.text.muted}>↑/↓ Scroll · Esc Close</text>
    </box>
  );
}

export default Plugin.define({
  id: "peanut.tui",
  setup(context) {
    const rpc = context.client.rpc(PeanutRpc);
    const [statusBySession, updateStatus] = context.storage.memory<
      Record<string, SessionStatus>
    >("peanut.status", { initial: {} });
    const [activeReview, setActiveReview] = createSignal<
      ActiveReview | undefined
    >(undefined);
    const [output, setOutput] = createSignal<{
      sessionID: string;
      message: string;
    }>();

    const activeSessionID = () => {
      const route = context.ui.router.current();
      return route.type === "session" ? route.sessionID : undefined;
    };

    const syncSession = async (sessionID: string) => {
      try {
        const state = (await rpc.getState({ sessionID })) as {
          role?: string;
          mode: "auto" | "pinned" | "off";
          setupActive: boolean;
        };
        updateStatus((draft) => {
          draft[sessionID] = {
            role: state.role,
            mode: state.mode,
            setupActive: state.setupActive,
          };
        });
      } catch {
        // Server plugin may not be loaded for this location.
      }
    };

    const openReview = (
      sessionID: string,
      scope: ReviewScope,
      change: Change,
      notes: string,
    ): Promise<boolean> => {
      return new Promise((resolve) => {
        const previous = activeReview();
        if (previous) previous.resolve(false);
        setActiveReview({ sessionID, scope, change, notes, resolve });
        const opened = context.ui.panel.open("peanut.review", {
          presentation: "fullscreen",
        });
        if (!opened) {
          setActiveReview(undefined);
          context.ui.toast.show({
            message: "Open a session before reviewing Peanut settings.",
            variant: "warning",
          });
          resolve(false);
        }
      });
    };

    const stopState = rpc.events.on("stateChanged", (event) => {
      const data = event.data as {
        sessionID: string;
        role?: string;
        mode: "auto" | "pinned" | "off";
        setupActive: boolean;
      };
      updateStatus((draft) => {
        draft[data.sessionID] = {
          role: data.role,
          mode: data.mode,
          setupActive: data.setupActive,
        };
      });
    });

    const stopNotify = rpc.events.on("notify", (event) => {
      const data = event.data as {
        sessionID: string;
        message: string;
        variant: "info" | "warning" | "error" | "success";
      };
      if (
        data.variant === "info" &&
        data.message.length > 240 &&
        data.sessionID === activeSessionID()
      ) {
        setOutput(data);
        if (
          context.ui.panel.open("peanut.output", { presentation: "fullscreen" })
        )
          return;
        setOutput(undefined);
      }
      context.ui.toast.show({
        title: "Peanut",
        message: data.message,
        variant: data.variant,
        sessionID: data.sessionID,
      });
    });

    const stopOutputSlot = context.ui.slot({
      append: "session.panel",
      render: (panel) => (
        <Show
          keyed
          when={
            panel.name === "peanut.output" &&
            output()?.sessionID === panel.sessionID &&
            output()
          }
        >
          {(result) => <OutputPanel panel={panel} message={result.message} />}
        </Show>
      ),
    });

    const stopPanelSlot = context.ui.slot({
      append: "session.panel",
      render: (panel) => (
        <Show
          when={
            panel.name === "peanut.review" &&
            activeReview() &&
            activeReview()!.sessionID === panel.sessionID
              ? activeReview()
              : undefined
          }
        >
          {(review) => (
            <ReviewPanel
              panel={panel}
              review={review()}
              onFinish={(approved) => {
                const current = activeReview();
                if (current === review()) setActiveReview(undefined);
                review().resolve(approved);
              }}
            />
          )}
        </Show>
      ),
    });

    const stopFooterSlot = context.ui.slot({
      append: "prompt.footer.status",
      render: (input) => {
        const sid = input.sessionID;
        if (sid && !statusBySession[sid]) void syncSession(sid);
        const label = () => {
          if (!sid) return "";
          const s = statusBySession[sid];
          if (!s) return "";
          if (s.setupActive) return "peanut: Setup · /peanut done";
          if (s.role) return `peanut: ${s.role}`;
          return "";
        };
        return (
          <Show when={label()}>
            {(text) => <text fg={context.theme.text.muted}>{text()}</text>}
          </Show>
        );
      },
    });

    const runReviewFlow = async (sessionID: string, scope: ReviewScope) => {
      try {
        const draft = (await rpc.getPendingDraft({ sessionID, scope })) as {
          change: Change;
          notes: string;
        };
        const approved = await openReview(
          sessionID,
          scope,
          draft.change,
          draft.notes,
        );
        if (!approved) {
          context.ui.toast.show({
            message: "Nothing written. Continue discussing or reopen review.",
            variant: "info",
          });
          return;
        }
        const result = (await rpc.commitDraft({ sessionID, scope })) as {
          message: string;
        };
        context.ui.toast.show({
          message: result.message,
          variant: "success",
        });
      } catch (error) {
        context.ui.toast.show({
          message: error instanceof Error ? error.message : String(error),
          variant: "error",
        });
      }
    };

    const runManualFlow = async (sessionID: string, target: string) => {
      try {
        if (target === "project")
          return await runManualProject(context, sessionID, openReview);
        if (target === "personal" || target === "sort")
          return await runManualPersonal(
            context,
            sessionID,
            target === "sort",
            openReview,
          );
        context.ui.toast.show({
          message: "Use /peanut manual personal, project or sort.",
          variant: "info",
        });
      } catch (error) {
        context.ui.toast.show({
          message: error instanceof Error ? error.message : String(error),
          variant: "error",
        });
      }
    };

    context.keymap.layer(() => ({
      mode: "global",
      commands: [
        {
          id: "peanut.review.personal",
          title: "Peanut: Review personal draft",
          group: "Peanut",
          palette: true,
          run: async () => {
            const sid = activeSessionID();
            if (!sid) return;
            await runReviewFlow(sid, "personal");
          },
        },
        {
          id: "peanut.review.project",
          title: "Peanut: Review project draft",
          group: "Peanut",
          palette: true,
          run: async () => {
            const sid = activeSessionID();
            if (!sid) return;
            await runReviewFlow(sid, "project");
          },
        },
        {
          id: "peanut.manual.personal",
          title: "Peanut: Manual personal setup",
          group: "Peanut",
          palette: true,
          run: async () => {
            const sid = activeSessionID();
            if (!sid) return;
            await runManualFlow(sid, "personal");
          },
        },
        {
          id: "peanut.manual.project",
          title: "Peanut: Manual project init",
          group: "Peanut",
          palette: true,
          run: async () => {
            const sid = activeSessionID();
            if (!sid) return;
            await runManualFlow(sid, "project");
          },
        },
        {
          id: "peanut.slash",
          title: "Peanut command",
          group: "Peanut",
          slash: { name: "peanut", arguments: true },
          run: async (input) => {
            const sid = activeSessionID();
            if (!sid) return;
            const trimmed = (input ?? "").trim();
            const [action, arg] = trimmed.split(/\s+/);
            if (action === "review") {
              if (arg !== "personal" && arg !== "project") {
                context.ui.toast.show({
                  message:
                    "Use /peanut review personal or /peanut review project.",
                  variant: "info",
                });
                return;
              }
              await runReviewFlow(sid, arg);
              return;
            }
            if (action === "manual") {
              await runManualFlow(sid, arg ?? "");
              return;
            }
            try {
              await rpc.runPeanutCommand({ sessionID: sid, args: trimmed });
            } catch (error) {
              context.ui.toast.show({
                message: error instanceof Error ? error.message : String(error),
                variant: "error",
              });
            }
          },
        },
      ],
    }));

    return () => {
      stopState();
      stopNotify();
      stopOutputSlot();
      stopPanelSlot();
      stopFooterSlot();
    };
  },
});
