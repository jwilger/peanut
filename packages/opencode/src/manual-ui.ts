import type { Context } from "@opencode/plugin/tui/context";
import type { Answers, CatalogModel, Change } from "peanut-core/setup";
import { key } from "peanut-core/setup";
import { PeanutRpc } from "./rpc.ts";
import type { ReviewScope } from "./review-state.ts";

type ReviewLauncher = (
  sessionID: string,
  scope: ReviewScope,
  change: Change,
  notes: string,
) => Promise<boolean>;

async function pickMulti(
  ui: Context["ui"],
  title: string,
  options: Map<string, string>,
  initial: string[],
): Promise<string[] | undefined> {
  const selected = new Set(initial);
  for (const id of initial)
    if (!options.has(id)) options.set(id, "not currently eligible");
  const providerOf = (id: string) =>
    id.startsWith("Prefer ") ? id.slice(7) : id.split("/")[0];
  const providers = [...new Set([...options.keys()].map(providerOf))];
  let filter: string | undefined;

  for (;;) {
    const doneValue = "__done__";
    const toggleValue = "__toggle__";
    const items = [
      { title: `Done — ${selected.size} selected`, value: doneValue },
      ...(options.size > 12 && providers.length > 1
        ? [
            {
              title: filter
                ? `Show all providers (currently ${filter})`
                : "Filter by provider…",
              value: toggleValue,
            },
          ]
        : []),
      ...[...options]
        .filter(([id]) => !filter || providerOf(id) === filter)
        .sort(([a], [b]) => Number(selected.has(b)) - Number(selected.has(a)))
        .map(([id, detail]) => ({
          title: `[${selected.has(id) ? "x" : " "}] ${id}`,
          description: detail,
          value: id,
        })),
    ];
    const choice = await ui.dialog.select({
      title: `${title} (select to toggle, then Done)`,
      options: items,
    });
    if (!choice) return undefined;
    if (choice === doneValue) return [...selected];
    if (choice === toggleValue) {
      if (filter) filter = undefined;
      else {
        filter = await ui.dialog.select({
          title: "Show models from which provider?",
          options: providers.map((p) => ({ title: p, value: p })),
        });
        if (!filter) return undefined;
      }
      continue;
    }
    if (selected.has(choice)) selected.delete(choice);
    else selected.add(choice);
  }
}

export async function runManualPersonal(
  context: Context,
  sessionID: string,
  sort: boolean,
  openReview: ReviewLauncher,
) {
  const rpc = context.client.rpc(PeanutRpc);
  const cancel = "Peanut setup cancelled; nothing written.";
  const inputs = (await rpc.getManualPersonalInputs({ sessionID })) as {
    path: string;
    before?: string;
    existing: Record<string, unknown>;
    current?: string;
    minimum: number;
    models: CatalogModel[];
  };

  const existingSetup = (inputs.existing.setup ?? {}) as Partial<Answers>;
  const answers: Answers = {
    local: existingSetup.local ?? [],
    providers: existingSetup.providers ?? [],
    subscriptions:
      (inputs.existing.subscriptions as string[] | undefined) ?? [],
    priority: existingSetup.priority ?? "quality",
  };

  if (!sort) {
    const configured = new Set(
      Object.values(
        (inputs.existing.capability as Record<string, string[]> | undefined) ??
          {},
      ).flat(),
    );
    const options = new Map(
      inputs.models.map((m) => [
        key(m),
        `${configured.has(key(m)) ? "currently configured · " : ""}${m.contextWindow} context`,
      ]),
    );
    const localChoice = await context.ui.dialog.select({
      title: "Do you run AI models on your own hardware?",
      options: [
        ...(answers.local.length
          ? [{ title: `Keep ${answers.local.join(", ")}`, value: "keep" }]
          : []),
        { title: "No — no local preference", value: "no" },
        { title: "Yes — choose models", value: "yes" },
        { title: "Not sure — explain how to tell", value: "help" },
      ],
    });
    if (!localChoice)
      return context.ui.toast.show({ message: cancel, variant: "info" });
    if (localChoice === "no") answers.local = [];
    if (localChoice === "yes" || localChoice === "help") {
      const local = await pickMulti(
        context.ui,
        localChoice === "help"
          ? "Local models (hardware you manage; leave unchecked if unsure)"
          : "Local models — select in order of preference for light work",
        options,
        answers.local,
      );
      if (!local)
        return context.ui.toast.show({ message: cancel, variant: "info" });
      answers.local = local;
    }

    const prefix = "Prefer ";
    const coverage = new Map(
      [...new Set(inputs.models.map((m) => m.provider))].map((p) => [
        prefix + p,
        "preference only, not coverage",
      ]),
    );
    const selection = await pickMulti(
      context.ui,
      "Subscription — check only models included in your plan",
      new Map([...coverage, ...options]),
      [...answers.subscriptions, ...answers.providers.map((p) => prefix + p)],
    );
    if (!selection)
      return context.ui.toast.show({ message: cancel, variant: "info" });
    answers.subscriptions = selection.filter((s) => !s.startsWith(prefix));
    answers.providers = selection
      .filter((s) => s.startsWith(prefix))
      .map((s) => s.slice(prefix.length));

    const priority = await context.ui.dialog.select({
      title: "Which priority should guide fallback choices?",
      current: answers.priority,
      options: [
        {
          title: "Quality — leave more room for large tasks",
          value: "quality" as const,
        },
        {
          title: "Economy — favor lower listed input prices",
          value: "economy" as const,
        },
      ],
    });
    if (!priority)
      return context.ui.toast.show({ message: cancel, variant: "info" });
    answers.priority = priority;
  }

  const prepared = (await rpc.prepareManualPersonal({
    sessionID,
    sort,
    answers,
    path: inputs.path,
    ...(inputs.before !== undefined ? { before: inputs.before } : {}),
    existing: inputs.existing,
  })) as { change: Change; notes: string };

  const approved = await openReview(
    sessionID,
    "personal",
    prepared.change,
    prepared.notes,
  );
  if (!approved)
    return context.ui.toast.show({ message: cancel, variant: "info" });

  const committed = (await rpc.commitManualChange({
    sessionID,
    scope: "personal",
    change: prepared.change,
  })) as { message: string };
  context.ui.toast.show({ message: committed.message, variant: "success" });
}

export async function runManualProject(
  context: Context,
  sessionID: string,
  openReview: ReviewLauncher,
) {
  const rpc = context.client.rpc(PeanutRpc);
  const cancel = "Peanut init cancelled; nothing written.";
  const inputs = (await rpc.getManualProjectInputs({ sessionID })) as {
    path: string;
    legacy: boolean;
    before?: string;
    existing: {
      checks?: Record<string, string>;
      paths?: Record<string, string[]>;
    };
    discovery: {
      lockfile?: string;
      manager: string;
      testDirs: string[];
      hasTest: boolean;
      hasCheck: boolean;
    };
  };

  const { lockfile, manager, testDirs, hasTest, hasCheck } = inputs.discovery;
  const checks: Record<string, string> = { ...inputs.existing.checks };
  const paths: Record<string, string[]> = { ...inputs.existing.paths };
  const preserved = [
    ...Object.keys(checks).map((k) => `checks.${k}`),
    ...Object.keys(paths).map((k) => `paths.${k}`),
  ];

  let enteredTest = false;
  if (checks.test === undefined) {
    if (hasTest) checks.test = `${manager} test`;
    else {
      const answer = await context.ui.dialog.prompt({
        title: "Test command",
        description: `Which command runs the tests? (${manager} test)`,
        placeholder: `${manager} test`,
      });
      if (!answer?.trim())
        return context.ui.toast.show({ message: cancel, variant: "info" });
      checks.test = answer.trim();
      enteredTest = true;
    }
  }
  if (hasCheck) checks.static ??= `${manager} run check`;
  if (!checks.static) {
    const answer = await context.ui.dialog.prompt({
      title: "Static check command",
      description: "Which command runs static checks?",
      placeholder: `${manager} run check`,
    });
    if (!answer?.trim())
      return context.ui.toast.show({ message: cancel, variant: "info" });
    checks.static = answer.trim();
  }
  if (testDirs.length) paths.tests ??= testDirs.map((dir) => `${dir}/**`);
  if (!paths.tests) {
    const pattern = await context.ui.dialog.prompt({
      title: "Test path glob",
      description: "Which project-relative glob matches tests?",
      placeholder: "spec/**",
    });
    if (!pattern?.trim())
      return context.ui.toast.show({ message: cancel, variant: "info" });
    paths.tests = [pattern.trim()];
  }

  const scripts = [
    hasTest && "scripts.test",
    hasCheck && "scripts.check",
  ].filter(Boolean);
  const preview = [
    `Project setup for ${inputs.path}`,
    "",
    lockfile
      ? `Package manager: ${manager} (detected ${lockfile})`
      : `Package manager: ${manager} (default; no supported lockfile found)`,
    `package.json: ${scripts.join(", ") || "no test or check scripts detected"}`,
    `Conventional test directories: ${testDirs.join(", ") || "none detected"}`,
    ...(preserved.length
      ? [`Preserved from existing settings: ${preserved.join(", ")}`]
      : []),
    ...(enteredTest ? ["checks.test: entered at the prompt"] : []),
    "",
    "Exact JSON:",
  ].join("\n");

  const prepared = (await rpc.prepareManualProject({
    sessionID,
    path: inputs.path,
    ...(inputs.before !== undefined ? { before: inputs.before } : {}),
    existing: inputs.existing,
    checks,
    paths,
    preview,
  })) as { change: Change; notes: string };

  const approved = await openReview(
    sessionID,
    "project",
    prepared.change,
    prepared.notes,
  );
  if (!approved)
    return context.ui.toast.show({ message: cancel, variant: "info" });

  const committed = (await rpc.commitManualChange({
    sessionID,
    scope: "project",
    change: prepared.change,
    legacy: inputs.legacy,
  })) as { message: string };
  context.ui.toast.show({ message: committed.message, variant: "success" });
}
