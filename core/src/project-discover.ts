import { lstatSync, statSync } from "node:fs";
import { join } from "node:path";
import { ConfigurationError, parseJson, readOptionalText } from "./config.ts";

const TEST_DIRS = ["test", "tests", "spec", "__tests__"];

const LOCKFILES = [
  ["package-lock.json", "npm"],
  ["pnpm-lock.yaml", "pnpm"],
  ["yarn.lock", "yarn"],
] as const;

export function discoverProject(cwd: string) {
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
