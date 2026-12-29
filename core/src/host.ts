import type { ObserveUsage } from "./accounting.ts";

export const THINKING_LEVELS = [
  "off",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
] as const;

export type ThinkingLevel = (typeof THINKING_LEVELS)[number];

export type CatalogModel = {
  provider: string;
  id: string;
  contextWindow: number;
  reasoning?: boolean;
  cost?: { input: number };
  thinkingLevelMap?: Record<string, unknown>;
  variants?: readonly string[];
};

export type ThinkingAdapter = {
  supported(model: CatalogModel): ThinkingLevel[];
  clamp(model: CatalogModel, level: ThinkingLevel): ThinkingLevel;
};

const STANDARD_LEVELS: ThinkingLevel[] = [
  "off",
  "minimal",
  "low",
  "medium",
  "high",
];

function variantToThinking(variant: string): ThinkingLevel | undefined {
  if (variant === "none") return "off";
  if ((THINKING_LEVELS as readonly string[]).includes(variant))
    return variant as ThinkingLevel;
  return undefined;
}

export function clampToSupported(
  supported: readonly ThinkingLevel[],
  requested: ThinkingLevel,
): ThinkingLevel {
  if (supported.includes(requested)) return requested;
  if (!supported.length) return "off";
  const index = THINKING_LEVELS.indexOf(requested);
  let best = supported[0];
  let bestDistance = Math.abs(THINKING_LEVELS.indexOf(best) - index);
  for (const candidate of supported.slice(1)) {
    const distance = Math.abs(THINKING_LEVELS.indexOf(candidate) - index);
    if (
      distance < bestDistance ||
      (distance === bestDistance &&
        THINKING_LEVELS.indexOf(candidate) > THINKING_LEVELS.indexOf(best))
    ) {
      best = candidate;
      bestDistance = distance;
    }
  }
  return best;
}

export const defaultThinking: ThinkingAdapter = {
  supported(model) {
    if (model.variants) {
      const levels = [
        ...new Set(
          model.variants
            .map(variantToThinking)
            .filter((v): v is ThinkingLevel => v !== undefined),
        ),
      ];
      return levels.length
        ? levels.sort(
            (a, b) => THINKING_LEVELS.indexOf(a) - THINKING_LEVELS.indexOf(b),
          )
        : ["off"];
    }
    if (!model.reasoning) return ["off"];
    const map = model.thinkingLevelMap;
    if (!map) return [...STANDARD_LEVELS];
    const levels: ThinkingLevel[] = [];
    for (const level of THINKING_LEVELS) {
      if (level in map) {
        if (map[level] !== null && map[level] !== undefined) levels.push(level);
      } else if (STANDARD_LEVELS.includes(level)) {
        levels.push(level);
      }
    }
    return levels.length ? levels : ["off"];
  },
  clamp(model, level) {
    if (model.reasoning === undefined && model.variants === undefined)
      return level;
    return clampToSupported(defaultThinking.supported(model), level);
  },
};

export type ToolMap = {
  /** Convert canonical Peanut role tools to host tool names. */
  toHost(canonical: readonly string[]): string[];
  /** Display names shown to the model in contract/coordination prompts. */
  display(canonical: readonly string[]): string[];
  /** Whether a host tool name is managed by role enforcement. */
  isManaged(hostTool: string): boolean;
  /** Whether a host tool is read-only (does not invalidate a verified conclude). */
  isReadOnly(hostTool: string): boolean;
  /** Whether a host tool (or permission action) is allowed by the role's canonical tools. */
  isAllowed(hostTool: string, allowedCanonical: readonly string[]): boolean;
};

const PI_MANAGED = new Set([
  "read",
  "grep",
  "find",
  "ls",
  "edit",
  "write",
  "bash",
  "dispatch",
  "workshop",
]);

const PI_READ_ONLY = new Set([
  "read",
  "grep",
  "find",
  "ls",
  "conclude",
  "switch_role",
  "workshop",
]);

export const piToolMap: ToolMap = {
  toHost: (canonical) => [...canonical],
  display: (canonical) => [...canonical],
  isManaged: (tool) => PI_MANAGED.has(tool),
  isReadOnly: (tool) => PI_READ_ONLY.has(tool),
  isAllowed: (tool, allowed) => allowed.includes(tool),
};

const OPENCODE_MAP: Record<string, string[]> = {
  read: ["read"],
  grep: ["grep"],
  find: ["glob"],
  ls: ["read"],
  edit: ["edit", "patch"],
  write: ["write", "patch"],
  bash: ["shell"],
  dispatch: ["dispatch"],
  workshop: ["workshop"],
};

const OPENCODE_MANAGED = new Set([
  "read",
  "grep",
  "glob",
  "edit",
  "write",
  "patch",
  "shell",
  "dispatch",
  "workshop",
  "subagent",
]);

const OPENCODE_READ_ONLY = new Set([
  "read",
  "grep",
  "glob",
  "conclude",
  "switch_role",
  "workshop",
]);

export const opencodeToolMap: ToolMap = {
  toHost(canonical) {
    return [...new Set(canonical.flatMap((name) => OPENCODE_MAP[name] ?? []))];
  },
  display(canonical) {
    return [...new Set(canonical.flatMap((name) => OPENCODE_MAP[name] ?? []))];
  },
  isManaged: (tool) => OPENCODE_MANAGED.has(tool),
  isReadOnly: (tool) => OPENCODE_READ_ONLY.has(tool),
  isAllowed(tool, allowed) {
    if (tool === "subagent") return allowed.includes("dispatch");
    return opencodeToolMap.toHost(allowed).includes(tool);
  },
};

export type ChildOptions = {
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

export type ChildResult = {
  status: "done" | "blocked" | "refused" | "failed";
  failureReason?: "missing-finish";
  summary: string;
  cost: number;
  tokens: number;
  usageIncomplete?: true;
};

export type SpawnChild = (options: ChildOptions) => Promise<ChildResult>;

export type BoolQuestion = {
  type: "bool";
  instructions: string;
  criteria: { true: string; false: string };
};

export type ClassifierReading = {
  stopReason: string;
  answers: Record<string, { type?: string; probability?: number } | undefined>;
  usage?: import("./accounting.ts").Reading;
};

export type ClassifierPort = {
  has(classifier: string | undefined): boolean;
  classify(
    classifier: string,
    state: Record<string, unknown>,
    questions: Record<string, BoolQuestion>,
    signal?: AbortSignal,
  ): Promise<ClassifierReading>;
};
