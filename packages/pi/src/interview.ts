// Non-AI recovery path. The interactive agent uses normal pi turns instead.
import type { ExtensionCommandContext as Context } from "@earendil-works/pi-coding-agent";
import { checkMapping, ConfigurationError } from "peanut-core/config";
import {
  key,
  recommend,
  type Answers,
  type CatalogModel,
} from "peanut-core/setup";
import { piThinking } from "./thinking.ts";

async function pick(
  ctx: Context,
  title: string,
  options: Map<string, string>,
  initial: string[],
) {
  const selected = new Set(initial);
  for (const id of initial)
    if (!options.has(id)) options.set(id, "not currently eligible");
  const provider = (id: string) =>
    id.startsWith("Prefer ") ? id.slice(7) : id.split("/")[0];
  const providers = [...new Set([...options.keys()].map(provider))];
  let filter: string | undefined;
  for (;;) {
    const done = `Done — ${selected.size} selected`;
    const toggle = filter
      ? `Show all providers (currently ${filter})`
      : "Filter by provider…";
    const labels = new Map(
      [...options]
        .filter(([id]) => !filter || provider(id) === filter)
        .sort(([a], [b]) => Number(selected.has(b)) - Number(selected.has(a)))
        .map(([id, detail]) => [
          `[${selected.has(id) ? "x" : " "}] ${id} — ${detail}`,
          id,
        ]),
    );
    const choice = await ctx.ui.select(
      title + "\nSelect to toggle, then choose Done.",
      [
        done,
        ...(options.size > 12 && providers.length > 1 ? [toggle] : []),
        ...labels.keys(),
      ],
    );
    if (choice === done) return [...selected];
    if (choice === toggle) {
      if (filter) filter = undefined;
      else {
        filter = await ctx.ui.select(
          "Show models from which provider?",
          providers,
        );
        if (!filter) return;
      }
      continue;
    }
    const id = choice && labels.get(choice);
    if (!id) return;
    if (selected.has(id)) selected.delete(id);
    else selected.add(id);
  }
}
export async function manual(
  ctx: Context,
  models: CatalogModel[],
  existing: Record<string, unknown>,
  path: string,
  minimum: number,
  sort: boolean,
) {
  try {
    checkMapping(existing, path);
  } catch (error) {
    if (error instanceof ConfigurationError) return error;
    throw error;
  }
  const answers: Answers = {
    local: existing.setup?.local ?? [],
    providers: existing.setup?.providers ?? [],
    subscriptions: existing.subscriptions ?? [],
    priority: existing.setup?.priority ?? "quality",
  };
  if (sort) {
    const ids = [...models]
      .sort(
        (a, b) =>
          b.contextWindow - a.contextWindow || key(a).localeCompare(key(b)),
      )
      .map(key);
    return {
      answers,
      policy: {
        capability: { light: ids, standard: ids, strong: ids },
        reasons: [
          "Explicit descending context rule, model ID breaks ties. Not a quality ranking.",
        ],
      },
    };
  }
  const configured = new Set(Object.values(existing.capability ?? {}).flat());
  const options = new Map(
    models.map((m) => [
      key(m),
      `${configured.has(key(m)) ? "currently configured · " : ""}${m.contextWindow} context`,
    ]),
  );
  const yes = "Yes — choose models",
    no = "No — no local preference",
    help = "Not sure — explain how to tell";
  const choice = await ctx.ui.select(
    "Do you run AI models on your own hardware?",
    answers.local.length
      ? [`Keep ${answers.local.join(", ")}`, yes, no, help]
      : [no, yes, help],
  );
  if (!choice) return;
  if (choice === no) answers.local = [];
  if (choice === yes || choice === help) {
    const local = await pick(
      ctx,
      (choice === help
        ? "Local means a model server on hardware you manage. If unsure leave unchecked.\n"
        : "") + "Local models — select in order of preference for light work",
      options,
      answers.local,
    );
    if (!local) return;
    answers.local = local;
  }
  const prefix = "Prefer ";
  const coverage = new Map(
    [...new Set(models.map((m) => m.provider))].map((p) => [
      prefix + p,
      "preference only, not coverage",
    ]),
  );
  const selection = await pick(
    ctx,
    "Subscription — check only models included in your plan. Prefer a provider if unsure.",
    new Map([...coverage, ...options]),
    [...answers.subscriptions, ...answers.providers.map((p) => prefix + p)],
  );
  if (!selection) return;
  answers.subscriptions = selection.filter((s) => !s.startsWith(prefix));
  answers.providers = selection
    .filter((s) => s.startsWith(prefix))
    .map((s) => s.slice(prefix.length));
  const choices = [
    "Quality — leave more room for large tasks",
    "Economy — favor lower listed input prices",
  ];
  if (answers.priority === "economy") choices.reverse();
  const priority = await ctx.ui.select(
    "Which priority should guide fallback choices?",
    choices,
  );
  if (!priority) return;
  answers.priority = priority.startsWith("Economy") ? "economy" : "quality";
  const policy = recommend(
    models,
    answers,
    ctx.model && key(ctx.model as CatalogModel),
    minimum,
    piThinking,
  );
  if (policy) return { answers, policy };
}
