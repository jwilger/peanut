import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { JsonAgentSessionEvent } from "@earendil-works/pi-coding-agent";
import type { Static } from "typebox";
import { Value } from "typebox/value";
import { finishResult } from "./result-tool.ts";
import type { ObserveUsage } from "./accounting.ts";

type Options = {
  cwd: string;
  model: string;
  thinking: string;
  tools: string[];
  context: boolean;
  prompt: string;
  signal?: AbortSignal;
  observe?: (entry: string) => void;
  measure?: ObserveUsage;
};
type Finish = Static<typeof finishResult>;
type Result = {
  status: Finish["status"] | "failed";
  failureReason?: "missing-finish";
  summary: string;
  cost: number;
  tokens: number;
  // Set when pi reported assistant turns without usage readings; a missing
  // reading is not a measured zero.
  usageIncomplete?: true;
};
const extension = fileURLToPath(new URL("./result-tool.ts", import.meta.url));

export async function child(options: Options): Promise<Result> {
  const { cwd, model, thinking, tools, context, prompt, signal } = options;
  const usage = { cost: 0, tokens: 0 };
  let usageIncomplete = false;
  let measured = false;
  // A failure without a complete assistant reading did not measure zero.
  const failed = (
    summary: string,
    incomplete: boolean = usageIncomplete || !measured,
  ): Result => ({
    status: "failed",
    summary: summary.slice(0, 4096),
    ...usage,
    ...(incomplete ? { usageIncomplete: true as const } : {}),
  });
  // The child never launched, so zero usage is exact here.
  if (signal?.aborted) return failed("Child aborted", false);
  const args = [
    "--mode",
    "json",
    "--print",
    "--no-session",
    "--no-extensions",
    "-e",
    extension,
    "--no-mcp",
    "--no-skills",
    "--no-prompt-templates",
    "--no-themes",
    "--model",
    model,
    "--thinking",
    thinking,
    "--tools",
    [...tools, "finish"].join(","),
  ];
  if (!context) args.push("--no-context-files");

  let result: Finish | undefined;
  let failure: string | undefined;
  let assistantError: string | undefined;
  let turnOpen = false;
  function consume(line: string) {
    if (!line.trim()) return;
    try {
      const event: JsonAgentSessionEvent = JSON.parse(line);
      if (event.type === "message_end" && event.message.role === "toolResult") {
        const message = event.message;
        if (message.usage) options.measure?.(message.usage);
        options.observe?.(
          `${message.toolName}: ${message.content
            .map((c) => (c.type === "text" ? c.text : ""))
            .join("")
            .slice(-1500)}`,
        );
      }
      if (event.type === "message_start" && event.message.role === "assistant")
        turnOpen = true;
      if (event.type === "message_end" && event.message.role === "assistant") {
        turnOpen = false;
        const {
          usage: turn,
          stopReason,
          errorMessage,
          provider,
          model,
        } = event.message;
        options.measure?.(
          turn,
          provider && model ? `${provider}/${model}` : undefined,
        );
        // A turn reading that is missing, nonfinite or nonpositive is not a
        // measured usage, even when other turns report positive readings.
        // Only valid readings join the subtotal; invalid ones are flagged.
        const tokens = turn?.totalTokens;
        const cost = turn?.cost?.total;
        if (
          typeof tokens === "number" &&
          Number.isFinite(tokens) &&
          tokens > 0
        ) {
          usage.tokens += tokens;
          measured = true;
        } else usageIncomplete = true;
        if (typeof cost === "number" && Number.isFinite(cost) && cost > 0) {
          usage.cost += cost;
          measured = true;
        } else usageIncomplete = true;
        // Pi may retry a failed turn before settling.
        assistantError = ["error", "aborted", "length"].includes(stopReason)
          ? errorMessage || `Assistant stopped: ${stopReason}`
          : undefined;
      }
      if (
        event.type === "entry_appended" &&
        (event.entry.type === "usage" || event.entry.type === "branch_summary")
      )
        options.measure?.(event.entry.usage);
      if (event.type === "summarization_retry_scheduled") options.measure?.();
      if (
        event.type === "compaction_end" &&
        (event.result || event.errorMessage || event.aborted)
      )
        options.measure?.(event.result?.usage);
      if (
        event.type === "tool_execution_end" &&
        event.toolName === "finish" &&
        event.isError === false
      ) {
        const details: unknown = event.result.details;
        if (!Value.Check(finishResult, details) || result)
          failure = "Invalid or duplicate finish result";
        else result = details;
      }
      if (event.type === "agent_settled" && event.aborted)
        failure = "Child aborted";
    } catch {
      // An unreadable line may hide usage readings, even after positive ones.
      failure ??= "Invalid pi JSON stream";
      usageIncomplete = true;
      options.measure?.();
    }
  }

  const group = process.platform !== "win32";
  let proc: import("node:child_process").ChildProcessWithoutNullStreams;
  try {
    proc = spawn("pi", args, { cwd, detached: group, stdio: "pipe" });
  } catch (error) {
    return failed(String(error));
  }
  return new Promise((resolve) => {
    let pending = "";
    let stderr = "";
    proc.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      const lines = (pending + chunk).split("\n");
      pending = lines.pop() ?? "";
      for (const line of lines) consume(line);
    });
    proc.stderr.setEncoding("utf8").on("data", (chunk: string) => {
      stderr = (stderr + chunk).slice(-2048);
    });
    let forceKill: NodeJS.Timeout | undefined;
    const stop = (reason: string) => {
      if (forceKill) return;
      failure = reason;
      // Pi handles SIGTERM by cleaning up its own detached shell commands.
      proc.kill("SIGTERM");
      forceKill = setTimeout(() => {
        if (group && proc.pid) {
          try {
            process.kill(-proc.pid, "SIGKILL");
          } catch {
            /* already exited */
          }
        } else proc.kill("SIGKILL");
        proc.stdout.destroy();
        proc.stderr.destroy();
      }, 5000);
    };
    const abort = () => stop("Child aborted");
    const timer = setTimeout(() => stop("Child timed out"), 30 * 60_000);
    signal?.addEventListener("abort", abort, { once: true });
    proc.on("error", (error) => {
      failure ??= error.message;
    });
    proc.stdin.on("error", (error) => {
      failure ??= error.message;
    });
    proc.once("close", (code, killedBy) => {
      clearTimeout(timer);
      clearTimeout(forceKill);
      signal?.removeEventListener("abort", abort);
      consume(pending);
      if (turnOpen || killedBy || code === null || (forceKill && failure))
        options.measure?.();
      if (failure) return resolve(failed(failure));
      if (code !== 0)
        return resolve(
          failed(
            `pi exited (${killedBy ?? code}): ${stderr || assistantError || ""}`,
          ),
        );
      if (assistantError) return resolve(failed(assistantError));
      if (!result)
        return resolve({
          ...failed(`No finish result. ${stderr}`),
          failureReason: "missing-finish",
        });
      // A finish without a complete assistant reading did not measure zero.
      resolve({
        ...result,
        ...usage,
        ...(usageIncomplete || !measured
          ? { usageIncomplete: true as const }
          : {}),
      });
    });
    proc.stdin.end(prompt);
  });
}
