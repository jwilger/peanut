import { lstatSync, mkdirSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  CONFIG_DIR_NAME,
  type ExtensionCommandContext,
} from "@earendil-works/pi-coding-agent";
import {
  checkProject,
  ConfigurationError,
  parseJson,
  readOptionalText,
} from "./config.ts";
import { readExisting, saveChange } from "./setup.ts";
import { review } from "./review.ts";

const TEST_DIRS = ["test", "tests", "spec", "__tests__"];

const LOCKFILES = [
  ["package-lock.json", "npm"],
  ["pnpm-lock.yaml", "pnpm"],
  ["yarn.lock", "yarn"],
] as const;

function discover(cwd: string) {
  const path = join(cwd, "package.json");
  const text = readOptionalText(path);
  const pkg = text === undefined ? {} : parseJson(text, path);
  const scripts =
    pkg && typeof pkg === "object" && !Array.isArray(pkg) ? pkg.scripts : null;
  const hasScript = (name: string) => {
    if (!scripts || typeof scripts !== "object" || Array.isArray(scripts))
      return false;
    const script = scripts[name];
    return typeof script === "string" && script.trim().length > 0;
  };
  const [lockfile, manager = "npm"] =
    LOCKFILES.find(([file]) =>
      statSync(join(cwd, file), { throwIfNoEntry: false })?.isFile(),
    ) ?? [];
  const testDirs = TEST_DIRS.filter((dir) =>
    statSync(join(cwd, dir), { throwIfNoEntry: false })?.isDirectory(),
  );
  return {
    lockfile,
    manager,
    testDirs,
    hasTest: hasScript("test"),
    hasCheck: hasScript("check"),
  };
}

export function requireProjectDirectory(dir: string) {
  // lstat also sees dangling links; never follow one for project settings.
  const stat = lstatSync(dir, { throwIfNoEntry: false });
  if (stat?.isSymbolicLink())
    throw new ConfigurationError(
      "write",
      dir,
      `${dir}: is a symlink; refusing to write.`,
    );
  if (stat && !stat.isDirectory())
    throw new ConfigurationError("write", dir, `${dir}: is not a directory.`);
}

export async function projectInit(ctx: ExtensionCommandContext) {
  const path = join(ctx.cwd, CONFIG_DIR_NAME, "peanut.json");
  const cancel = "Peanut init cancelled; nothing written.";
  if (!ctx.isProjectTrusted())
    return ctx.ui.notify(
      "Trust the project before initializing Peanut; nothing written.",
      "info",
    );
  const dir = join(ctx.cwd, CONFIG_DIR_NAME);
  try {
    requireProjectDirectory(dir);
    const baseline = readExisting(path);
    if (baseline instanceof ConfigurationError) throw baseline;
    const existing = baseline.object;
    checkProject(existing, path);

    const { lockfile, manager, testDirs, hasTest, hasCheck } = discover(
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
    requireProjectDirectory(dir);
    mkdirSync(dir, { recursive: true });
    const error = saveChange({ path, before: baseline.text, json });
    if (error) throw error;
    ctx.ui.notify(`Wrote project settings to ${path}.`, "info");
  } catch (error) {
    if (error instanceof Error && "code" in error)
      return ctx.ui.notify(error.message, "error");
    throw error;
  }
}
