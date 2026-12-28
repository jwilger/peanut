import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { RecordAttempt } from "peanut-core/accounting";
import type { Brief, Outcome, Role } from "peanut-core/runtime";
import { runRole, type Interactive, type Settings } from "peanut-core/session";
import { child } from "./child.ts";
import { piClassifierPort } from "./triage.ts";

export function run(
  ctx: ExtensionContext,
  s: Settings,
  role: Role,
  verifier: Role,
  brief: Brief,
  signal?: AbortSignal,
  interactive?: Interactive,
  spawn: typeof child = child,
  measure?: RecordAttempt,
): Promise<Outcome> {
  return runRole(
    {
      cwd: ctx.cwd,
      isProjectTrusted: () => ctx.isProjectTrusted(),
      signal: ctx.signal,
      classifier: piClassifierPort(ctx),
    },
    s,
    role,
    verifier,
    brief,
    spawn,
    signal,
    interactive,
    measure,
  );
}
