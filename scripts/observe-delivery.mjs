// Project adapter only. No writes, GitHub mutations, private npm API or user-controlled URLs.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";

const repo = "jwilger/peanut";
const target = `${repo}:main`;
const workflow = ".github/workflows/release.yml";
const registry = "https://registry.npmjs.org";
const ids = new Set(JSON.parse(process.env.PEANUT_DELIVERY_IDS ?? "[]"));
const read = (cmd, ...args) =>
  execFileSync(cmd, args, {
    encoding: "utf8",
    maxBuffer: 8 * 1024 * 1024,
    timeout: 8000,
  }).trim();
const api = (path, ...args) =>
  JSON.parse(
    read(
      "gh",
      "api",
      "--hostname",
      "github.com",
      `repos/${repo}/${path}`,
      ...args,
    ),
  );
const get = (path) =>
  JSON.parse(read("curl", "-q", "-fsS", `${registry}/${path}`));
const oid = (s) => {
  assert.match(s, /^[a-f0-9]{40}$/);
  return s;
};

function matchesPR(run, pr) {
  if (
    run.head_branch !== pr.head.ref ||
    run.head_repository?.full_name !== repo
  )
    return false;
  const matches = (p) =>
    p.number === pr.number &&
    p.head.sha === pr.head.sha &&
    p.base.ref === "main" &&
    p.base.sha === pr.base.sha;
  if (run.pull_requests.length) return run.pull_requests.some(matches);
  // GitHub can clear run associations after the release branch is deleted.
  if (!pr.merged) return false;
  const linked = api(
    `commits/${pr.head.sha}/pulls?per_page=100`,
    "--paginate",
    "--slurp",
  ).flat();
  return linked.length === 1 && matches(linked[0]);
}

function passed(sha, event, pr) {
  const { total_count, workflow_runs: runs } = api(
    `actions/runs?head_sha=${oid(sha)}&per_page=100`,
  );
  assert.equal(runs.length, total_count);
  const checks = runs.filter(
    (r) =>
      r.event === event &&
      (event !== "push" || r.head_branch === "main") &&
      (r.path === ".github/workflows/ci.yml" ||
        (event === "push" && r.path === workflow)),
  );
  return (
    checks.some((r) => r.path === ".github/workflows/ci.yml") &&
    checks.every(
      (r) =>
        r.head_sha === sha &&
        (!pr || matchesPR(r, pr)) &&
        r.status === "completed" &&
        r.conclusion === "success",
    )
  );
}

function transition(result, type) {
  const moves = api("activity?ref=refs%2Fheads%2Fmain&per_page=100").filter(
    (m) => m.ref === "refs/heads/main" && m.after === result,
  );
  assert.equal(moves.length, 1);
  assert.equal(moves[0].activity_type, type);
  return oid(moves[0].before);
}

function direct(id, base) {
  const tip = oid(api("branches/main").commit.sha);
  const row = { id, base, owner: "assignment", target, opened: 1 };
  if (tip === base)
    return {
      ...row,
      source: oid(read("git", "rev-parse", "HEAD")),
      state: "open",
      status: "Awaiting main push",
    };
  assert.equal(transition(tip, "push"), base);
  const checked = passed(tip, "push") ? tip : undefined;
  return {
    ...row,
    source: tip,
    state: "merged",
    before: base,
    result: tip,
    checked,
    status: checked ? "Main checks passed" : "Main checks not green",
  };
}

// Require the registry's own integrity and provenance to identify the release build.
function publication(result) {
  const manifest = JSON.parse(
    read("git", "show", `${result}:.release-please-manifest.json`),
  );
  const version = manifest["."];
  assert.match(version, /^\d+\.\d+\.\d+$/);
  const tag = `v${version}`;
  // A checked merge can be observed before the release exists. A missing
  // historical tag is not acceptance, but it need not hide the checked merge.
  let release;
  try {
    release = api(`releases/tags/${tag}`);
  } catch (error) {
    if (!String(error.stderr).includes("(HTTP 404)")) throw error;
    return {};
  }
  if (
    release.tag_name !== tag ||
    release.target_commitish !== result ||
    release.draft ||
    release.prerelease ||
    api(`git/ref/tags/${tag}`).object.sha !== result
  )
    return {};
  const name = `pi-peanut@${version}`;
  const { dist, name: pkg, version: published } = get(`pi-peanut/${version}`);
  assert.equal(pkg, "pi-peanut");
  assert.equal(published, version);
  const tarball = `${registry}/pi-peanut/-/pi-peanut-${version}.tgz`;
  assert.equal(dist.tarball, tarball);
  const bytes = execFileSync("curl", ["-q", "-fsS", tarball], {
    maxBuffer: 8 * 1024 * 1024,
    timeout: 8000,
  });
  const hash = createHash("sha512").update(bytes).digest();
  assert.equal(dist.integrity, `sha512-${hash.toString("base64")}`);
  const { attestations } = get(`-/npm/v1/attestations/${name}`);
  const proof = attestations.find(
    (a) => a.predicateType === "https://slsa.dev/provenance/v1",
  );
  const statement = JSON.parse(
    Buffer.from(proof.bundle.dsseEnvelope.payload, "base64").toString(),
  );
  const build = statement.predicate.buildDefinition;
  const job = build.externalParameters.workflow;
  if (
    job.repository !== `https://github.com/${repo}` ||
    job.path !== workflow ||
    !["refs/heads/main", `refs/tags/v${version}`].includes(job.ref) ||
    !build.resolvedDependencies.some(
      (d) =>
        d.uri === `git+${job.repository}@${job.ref}` &&
        d.digest.gitCommit === result,
    ) ||
    !statement.subject.some(
      (s) =>
        s.name === `pkg:npm/${name}` &&
        s.digest.sha512 === hash.toString("hex"),
    )
  )
    return {};
  return { publication: name, accepted: result };
}

function pull(pr) {
  const id = `pr:${pr.number}`;
  const owned =
    pr.user.login === "github-actions[bot]" &&
    pr.head.repo?.full_name === repo &&
    pr.base.repo.full_name === repo &&
    pr.base.ref === "main" &&
    pr.head.ref === "release-please--branches--main--components--pi-peanut";
  const source = oid(pr.head.sha);
  const row = {
    id,
    owner: owned ? "assignment" : "unknown",
    target: `${repo}:${pr.base.ref}`,
    base: oid(pr.base.sha),
    source,
    opened: Date.parse(pr.created_at),
  };
  const green = owned && passed(source, "pull_request", pr);
  if (pr.state === "open")
    return {
      ...row,
      state: "open",
      checked: green ? source : undefined,
      status: !owned
        ? "Resolve ownership"
        : `${green ? "PR checks passed" : "PR checks not green"}; inspect reviews and mergeability`,
    };
  assert.ok(owned && pr.merged);
  const result = oid(pr.merge_commit_sha);
  const before = transition(result, "pr_merge");
  const checked = green && passed(result, "push") ? result : undefined;
  const receipt = checked ? publication(result) : {};
  return {
    ...row,
    state: "merged",
    result,
    before,
    checked,
    ...receipt,
    status: receipt.accepted
      ? "Release verified"
      : checked
        ? "Publication not verified"
        : "PR or main checks not green",
  };
}

const open = api("pulls?state=open&per_page=100", "--paginate", "--slurp");
assert.ok(open.length && open.every(Array.isArray));
const items = open.flat().map(pull);
for (const id of ids) {
  if (items.some((i) => i.id === id)) continue;
  if (/^pr:[1-9]\d*$/.test(id)) {
    const row = pull(api(`pulls/${id.slice(3)}`));
    assert.equal(row.id, id);
    items.push(row);
  } else if (id.startsWith("main:")) items.push(direct(id, oid(id.slice(5))));
  else assert.ok(!id.startsWith("pr:")); // Other IDs are local-only.
}
console.log(
  JSON.stringify({
    complete: true,
    policy:
      "Peanut main: single fast-forward push or Release Please PR. Exact Actions checks; review findings and owner authorization separately.",
    items,
  }),
);
