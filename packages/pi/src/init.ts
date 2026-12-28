import { mkdirSync } from "node:fs";
import type { ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import {
  checkProject,
  ConfigurationError,
  resolveProjectConfig,
} from "peanut-core/config";
import {
  discoverProject,
  requireProjectDirectory,
} from "peanut-core/project-discover";
import { readExisting, saveChange } from "peanut-core/setup";
import { review } from "./review.ts";

export { requireProjectDirectory };

export async function projectInit(ctx: ExtensionCommandContext) {
  const cancel = "Peanut init cancelled; nothing written.";
  if (!ctx.isProjectTrusted())
    return ctx.ui.notify(
      "Trust the project before initializing Peanut; nothing written.",
      "info",
    );
  const target = resolveProjectConfig(ctx.cwd);
  const { path, dir } = target;
  try {
    if (target.legacy) requireProjectDirectory(dir);
    const baseline = readExisting(path);
    if (baseline instanceof ConfigurationError) throw baseline;
    const existing = baseline.object;
    checkProject(existing, path);

    const { lockfile, manager, testDirs, hasTest, hasCheck } = discoverProject(
      ctx.cwd,
    );
    const checks = { ...existing.checks };
    const paths = { ...existing.paths };
    const preserved = [
      ...Object.keys(checks).map((key) => `checks.${key}`),
      ...Object.keys(paths).map((key) => `paths.${key}`),
    ];
    let enteredTest = false;
    if (checks.test === undefined) {
      if (hasTest) checks.test = `${manager} test`;
      else {
        const answer = await ctx.ui.input(
          `Test command: which command runs the tests? (${manager} test)`,
        );
        if (!answer?.trim()) return ctx.ui.notify(cancel, "info");
        checks.test = answer.trim();
        enteredTest = true;
      }
    }
    if (hasCheck) checks.static ??= `${manager} run check`;
    if (!checks.static) {
      const answer = await ctx.ui.input("Which command runs static checks?");
      if (!answer?.trim()) return ctx.ui.notify(cancel, "info");
      checks.static = answer.trim();
    }
    if (testDirs.length) paths.tests ??= testDirs.map((dir) => `${dir}/**`);
    if (!paths.tests) {
      const pattern = await ctx.ui.input(
        "Which project-relative glob matches tests? (e.g. spec/**)",
      );
      if (!pattern?.trim()) return ctx.ui.notify(cancel, "info");
      paths.tests = [pattern.trim()];
    }
    const merged = { ...existing, checks };
    if (Object.keys(paths).length) merged.paths = paths;
    checkProject(merged, path);
    const json = `${JSON.stringify(merged, null, 2)}\n`;
    const scripts = [
      hasTest && "scripts.test",
      hasCheck && "scripts.check",
    ].filter(Boolean);
    const preview = [
      `Project setup for ${path}`,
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
    if (
      !(await review(
        ctx,
        { path, before: baseline.text, json },
        "project",
        preview,
      )) ||
      ctx.signal?.aborted ||
      !ctx.isProjectTrusted()
    )
      return ctx.ui.notify(cancel, "info");
    if (target.legacy) {
      requireProjectDirectory(dir);
      mkdirSync(dir, { recursive: true });
    }
    const error = saveChange({ path, before: baseline.text, json });
    if (error) throw error;
    ctx.ui.notify(`Wrote project settings to ${path}.`, "info");
  } catch (error) {
    if (error instanceof Error && "code" in error)
      return ctx.ui.notify(error.message, "error");
    throw error;
  }
}
