import {
  lstatSync,
  mkdtempSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import type { ThinkingLevelMap } from "@earendil-works/pi-ai";
import {
  checkMapping,
  ConfigurationError,
  parseJson,
  readOptionalText,
} from "./config.ts";
import { supportedThinkingLevels } from "./thinking.ts";

export type CatalogModel = {
  provider: string;
  id: string;
  contextWindow: number;
  reasoning?: boolean;
  thinkingLevelMap?: ThinkingLevelMap;
  cost?: { input: number };
};
export type Answers = {
  local: string[];
  // Exact covered provider/id entries; a bare provider is a preference only.
  subscriptions: string[];
  providers: string[];
  priority: "quality" | "economy";
};
export type Existing = {
  text: string | undefined;
  object: Record<string, unknown>;
};
type Recommendation = {
  capability: { light: string[]; standard: string[]; strong: string[] };
  reasons: string[];
};

type Change = { path: string; before: string | undefined; json: string };

// Same rule as src/models.ts: a reasoning model needs room for the prompt
// plus its thinking, so the window must fit ceil(bytes/3) + 2048 tokens.
export const minContextFor = (bytes: number) => Math.ceil(bytes / 3) + 2048;
const MAX_PER_TIER = 3;
export const key = (m: CatalogModel) => `${m.provider}/${m.id}`;
const price = (m: CatalogModel) => m.cost?.input;

export function eligible(available: CatalogModel[], minContext: number) {
  return available.filter(
    (m) =>
      m.reasoning &&
      m.contextWindow >= minContext &&
      supportedThinkingLevels(m).some((level) => level !== "off"),
  );
}

/** Pure decision: ordered capability tiers from the user's answers. */
export function recommend(
  available: CatalogModel[],
  { local, subscriptions, providers, priority }: Answers,
  current: string | undefined,
  minContext: number,
): Recommendation | undefined {
  // A reasoning model that can only run with thinking off offers nothing a
  // plain model would not, so off-only models are excluded from tiers.
  const usable = eligible(available, minContext);
  if (!usable.length) return undefined;
  const covered = new Set(subscriptions ?? []);
  const providerPref = new Set(providers ?? []);
  const reasons: string[] = [];
  const leads = new Map<string, string[]>();
  const byPriority = (a: CatalogModel, b: CatalogModel) => {
    if (priority === "quality") {
      // Larger context is headroom, not a quality rating; price does not predict quality.
      return b.contextWindow - a.contextWindow;
    }
    const x = price(a),
      y = price(b);
    if (x === undefined) return y === undefined ? 0 : 1;
    if (y === undefined) return -1;
    return x - y;
  };
  const tier = (
    name: string,
    preference: string | undefined,
    source: string,
    matches: (m: CatalogModel) => boolean,
    ordered?: CatalogModel[],
  ) => {
    const preferred = ordered ?? usable.filter(matches).slice(0, MAX_PER_TIER);
    const fallbacks = usable.filter((m) => !matches(m)).sort(byPriority);
    const choices = [...preferred, ...fallbacks]
      .slice(0, MAX_PER_TIER)
      .map(key);
    const leader = choices[0];
    leads.set(leader, [...(leads.get(leader) ?? []), name]);
    reasons.push(
      preferred.length
        ? `${name}: ${preferred.map(key).join(", ")} first (${source}).`
        : `${name}: ${preference ? `no eligible match for ${source} ${preference}` : `no ${source} specified`}; using fallbacks.`,
    );
    return choices;
  };
  const coveredModels = usable
    .filter((m) => covered.has(key(m)))
    .sort(byPriority);
  const capability = {
    light: tier(
      "Light",
      local.join(", "),
      "local model",
      (m) => local.includes(key(m)),
      local
        .flatMap((id) => usable.filter((m) => key(m) === id))
        .slice(0, MAX_PER_TIER),
    ),
    standard: tier(
      "Standard",
      [...subscriptions, ...providers].join(", "),
      "subscription provider",
      (m) => covered.has(key(m)) || providerPref.has(m.provider),
      [
        ...coveredModels,
        ...usable
          .filter((m) => !covered.has(key(m)) && providerPref.has(m.provider))
          .sort(byPriority),
      ].slice(0, MAX_PER_TIER),
    ),
    strong: tier("Strong", current, "session model", (m) => key(m) === current),
  };
  // A model that leads several tiers needs a reason beyond the tier lists.
  // A fallback can lead a tier when no explicit preference fits.
  for (const [id, names] of leads) {
    if (names.length < 2) continue;
    const why =
      usable.length === 1
        ? "the only eligible reasoning model"
        : "the first eligible choice under the preferences and fallback priority above, not proof of equal capability";
    reasons.push(
      `${id} leads multiple tiers (${names.join(", ")}) because it is ${why}.`,
    );
  }
  // State each suggested model's own context and price (or unknown price) so
  // the preview is not just bare IDs.
  for (const id of new Set(Object.values(capability).flat())) {
    const m = available.find((x) => key(x) === id);
    if (!m) continue;
    reasons.push(
      `${id}: ${m.contextWindow.toLocaleString("en-US")} context, ${
        price(m) === undefined
          ? "price unknown"
          : `$${price(m)} input price per million tokens`
      }.`,
    );
    // Show the levels the model can actually run, so a clamped request is
    // predictable before any policy is written.
    reasons.push(
      `${id}: supported thinking levels ${supportedThinkingLevels(m).join(", ")}.`,
    );
  }
  reasons.push(
    priority === "economy"
      ? "Fallbacks use lower listed input prices first, with unknown prices last and catalogue order for ties. Price is a heuristic, not a billing estimate: subscription limits and local running costs are not known."
      : "Fallbacks prefer larger context windows first as headroom, with catalogue order for ties. Price does not predict quality, and context is not a capability rating.",
    `Only reasoning models with a context window of at least ${minContext} tokens are listed. Each tier lists at most ${MAX_PER_TIER} models.`,
  );
  return { capability, reasons };
}

export function preview(
  { capability, reasons }: Recommendation,
  change: Change,
) {
  const tiers = Object.entries(capability)
    .map(([tier, ids]) => `${tier}: ${ids.join(", ")}`)
    .join("\n");
  return `Personal model policy for ${change.path}\n\n${tiers}\n\n${reasons.join("\n")}\n\nExact JSON:\n${change.json}`;
}

/** Read the existing policy file once, before prompting, so the preview and staleness check share one baseline. */
export function readExisting(path: string): Existing | ConfigurationError {
  try {
    // Refuse symlinks (including dangling ones) before reading, so a link is
    // never followed or silently replaced.
    const stat = lstatSync(path, { throwIfNoEntry: false });
    if (stat?.isSymbolicLink())
      return new ConfigurationError(
        "read",
        path,
        `${path}: is a symlink; refusing to read or replace it`,
      );
  } catch (error) {
    return new ConfigurationError("read", path, `${path}: ${error}`, error);
  }
  try {
    const text = readOptionalText(path);
    if (text === undefined) return { text, object: {} };
    const parsed = parseJson(text, path);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed))
      return new ConfigurationError(
        "invalid-config",
        path,
        `${path}: existing file is not a JSON object`,
      );
    return { text, object: parsed as Record<string, unknown> };
  } catch (error) {
    if (error instanceof ConfigurationError) return error;
    throw error;
  }
}

/** Validate and serialize once so confirmation shows exactly what will be written. */
export function prepareChange(
  path: string,
  baseline: Existing,
  updates: {
    capability: Recommendation["capability"];
    setup: Omit<Answers, "subscriptions">;
    subscriptions?: string[];
  },
): Change | ConfigurationError {
  const merged = { ...baseline.object, ...updates };
  try {
    checkMapping(merged, path);
  } catch (error) {
    if (error instanceof ConfigurationError) return error;
    throw error;
  }
  return {
    path,
    before: baseline.text,
    json: `${JSON.stringify(merged, null, 2)}\n`,
  };
}

/** Atomically replace a confirmed file only if it still matches the preview baseline. */
export function saveChange({ path, before, json }: Change) {
  let tempDir: string | undefined;
  try {
    tempDir = mkdtempSync(`${path}.tmp-`);
    const tmp = join(tempDir, "config.json");
    writeFileSync(tmp, json, { mode: 0o600 });
    // Check for a symlink before the staleness read so a link swapped in
    // during confirmation is never followed by readFileSync.
    if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink())
      return new ConfigurationError(
        "write",
        path,
        `${path}: is a symlink; refusing to replace it`,
      );
    if (readOptionalText(path) !== before)
      return new ConfigurationError(
        "stale",
        path,
        `${path}: changed while setting up; rerun /peanut setup`,
      );
    renameSync(tmp, path);
  } catch (error) {
    if (error instanceof ConfigurationError) return error;
    return new ConfigurationError("write", path, `${path}: ${error}`, error);
  } finally {
    if (tempDir) {
      try {
        rmSync(tempDir, { recursive: true, force: true });
      } catch {
        // Cleanup is best-effort; don't obscure the outcome of the replacement.
      }
    }
  }
}
