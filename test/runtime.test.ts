import test from "node:test";
import assert from "node:assert/strict";
import { parseRole, dispatch, verdict, type Ports } from "../src/runtime.ts";

const source = `---
name: maker
description: Fix
needs: {capability: standard, effort: medium}
mode: dispatched
tools: [read, edit]
knowledge: [testing]
pre: [{say: red, check: {run: test, expect: fail}}]
post: [{say: green, check: {run: test, expect: pass}}, {say: correct}]
verify: independent
---
Fix it.`;
const role = parseRole(source, () => "Black box");
const brief = { objective: "fix", boundary: "src", result: "works" };
test("only named knowledge; malformed checks and unsafe topics refused", () => {
  assert.match(role.prompt, /Black box/);
  for (const bad of ["testing", "expect: pass", "standard", "independent"])
    assert.throws(() => parseRole(source.replace(bad, "../bad"), () => ""));
});
function fixture() {
  const events: string[] = [];
  const ports: Ports = {
    check: async (c) => ({ ok: true, evidence: JSON.stringify(c) }),
    work: async (retry, level) => {
      events.push(`work ${level} ${retry}`);
      return { status: "done", summary: "made" };
    },
    verify: async () => {
      events.push("verify");
      return null;
    },
  };
  return { ports, events };
}
test("pre failure refuses with reason before spending", async () => {
  const { ports, events } = fixture();
  ports.check = async () => ({ ok: false, evidence: "all passed" });
  const result = await dispatch(role, brief, ports, 1);
  console.log(result);
  assert.equal(result.status, "refused");
  assert.match(result.summary, /all passed/);
  assert.deepEqual(events, []);
});
test("failed live check causes repair, independent rejection causes escalation", async () => {
  const { ports, events } = fixture();
  let checks = 0,
    reviews = 0;
  ports.check = async () => ({
    ok: ++checks !== 2,
    evidence: "assertion failed",
  });
  ports.verify = async () => {
    events.push("verify");
    return ++reviews === 1 ? "src:3 incorrect" : null;
  };
  const result = await dispatch(role, brief, ports, 1);
  console.log(events, result);
  assert.equal(result.status, "done");
  assert.equal(events.length, 5);
  assert.match(events[1], /assertion failed/);
  assert.match(events[3], /work 1 .*src:3/);
});
test("bounded failures never become success; refusal is terminal", async () => {
  const { ports, events } = fixture();
  ports.verify = async () => "wrong";
  assert.equal((await dispatch(role, brief, ports, 0)).status, "failed");
  assert.equal(events.length, 2);
  ports.work = async () => ({ status: "refused", summary: "no intent" });
  assert.equal((await dispatch(role, brief, ports, 1)).status, "refused");
});
test("requires explicit complete verdicts with evidence", () => {
  assert.equal(verdict("1 PASS src:2", 1), null);
  for (const s of [
    "1 PASS src:2",
    "1 FAIL src:2\n2 PASS test:3",
    "PASS",
    "1 PASS src:2\n1 PASS src:2",
  ])
    assert.ok(verdict(s, 2));
});
