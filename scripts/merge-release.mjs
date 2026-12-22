import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const repo = "jwilger/peanut";
const oid = /^[a-f0-9]{40}$/;

function gh(args, input) {
  const result = spawnSync("gh", args, { encoding: "utf8", input });
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error(result.stderr.trim() || `gh exited with ${result.status}`);
  return JSON.parse(result.stdout);
}

function api(endpoint, ...args) {
  return [
    "api",
    "--hostname",
    "github.com",
    `repos/${repo}/${endpoint}`,
    ...args,
  ];
}

function parseArgs(args) {
  const apply = args[0] === "--apply";
  const expectedPreview = apply ? args[1] : undefined;
  const [number, head, base, file, ...extra] = apply ? args.slice(2) : args;
  if (
    (apply && !/^[a-f0-9]{64}$/.test(expectedPreview ?? "")) ||
    !/^[1-9]\d*$/.test(number ?? "") ||
    !oid.test(head ?? "") ||
    !oid.test(base ?? "") ||
    !file ||
    extra.length
  )
    throw new Error(
      "Usage: node scripts/merge-release.mjs [--apply PREVIEW_ID] PR HEAD_SHA BASE_SHA RATIONALE_FILE",
    );

  return { expectedPreview, number, head, base, file };
}

function readRationale(file) {
  const body = readFileSync(file, "utf8").replace(/\r\n/g, "\n").trim();
  if (!body) throw new Error("A release rationale is required.");
  if (body.includes("\0") || /^[ \t]*co-authored-by\s*:/im.test(body))
    throw new Error(
      "The rationale must be plain text without Co-authored-by trailers.",
    );

  return body;
}

function readReleaseSubject(number, head, base) {
  const pr = gh([
    "pr",
    "view",
    number,
    "--repo",
    `github.com/${repo}`,
    "--json",
    "title,state,isDraft,isCrossRepository,author,headRefName,baseRefName,headRefOid,baseRefOid,mergeStateStatus,statusCheckRollup",
  ]);
  const subject = pr.title;
  if (
    pr.state !== "OPEN" ||
    pr.isDraft !== false ||
    pr.isCrossRepository !== false ||
    pr.author?.login !== "app/github-actions" ||
    pr.author?.is_bot !== true ||
    pr.headRefName !==
      "release-please--branches--main--components--pi-peanut" ||
    pr.baseRefName !== "main" ||
    !/^chore\(main\): release \d+\.\d+\.\d+$/.test(subject)
  )
    throw new Error(`#${number} is not an open Peanut release PR.`);
  if (pr.headRefOid !== head)
    throw new Error("Release PR head has changed; review it again.");
  if (pr.baseRefOid !== base)
    throw new Error("Release PR base has changed; review it again.");
  const ci = pr.statusCheckRollup.filter(
    (check) => check.workflowName === "CI" && check.name === "check",
  );
  if (
    pr.mergeStateStatus !== "CLEAN" ||
    !ci.length ||
    ci.some(
      (check) => check.status !== "COMPLETED" || check.conclusion !== "SUCCESS",
    )
  )
    throw new Error("A clean release PR with passing CI is required.");

  return subject;
}

function run(args) {
  const { expectedPreview, number, head, base, file } = parseArgs(args);
  const body = readRationale(file);
  const subject = readReleaseSubject(number, head, base);
  const payload = JSON.stringify({
    sha: head,
    merge_method: "squash",
    commit_title: subject,
    commit_message: body,
  });
  const preview = createHash("sha256")
    .update(JSON.stringify([repo, number, base, payload]))
    .digest("hex");
  if (expectedPreview && preview !== expectedPreview)
    throw new Error(
      "The release message differs from the preview; preview again before merging.",
    );

  console.log(
    `${repo} #${number} (head ${head}, base ${base})\n\n${subject}\n\n${body}`,
  );
  if (!expectedPreview) {
    console.log(
      `\nPreview ID: ${preview}\nPreview only. Use --apply after completing the release checklist and obtaining approval to publish.`,
    );
    return;
  }

  const sha = squash(number, payload);
  verifySquash(sha, base, `${subject}\n\n${body}`);
  console.log(
    `\nMerged ${sha} with the verified release message and parent. Verify main CI and publication separately.`,
  );
}

function squash(number, payload) {
  let merged;
  try {
    merged = gh(
      api(`pulls/${number}/merge`, "--method", "PUT", "--input", "-"),
      payload,
    );
  } catch (error) {
    throw new Error(
      `Merge request failed. Check PR #${number} on GitHub before retrying: ${error.message}`,
    );
  }
  if (merged.merged !== true || !oid.test(merged.sha))
    throw new Error(
      `Merge was not confirmed; check PR #${number} on GitHub before retrying.`,
    );

  return merged.sha;
}

function verifySquash(sha, base, message) {
  let commit;
  try {
    commit = gh(api(`commits/${sha}`));
  } catch (error) {
    throw new Error(
      `Merged ${sha}, but could not verify its message: ${error.message}`,
    );
  }
  if (commit.commit?.message?.trimEnd() !== message)
    throw new Error(
      `Merged ${sha}, but the GitHub commit message differs from the approved message.`,
    );
  if (commit.parents?.length !== 1 || commit.parents[0].sha !== base)
    throw new Error(
      `Merged ${sha}, but the squash parent differs from the reviewed base.`,
    );
}

try {
  run(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
