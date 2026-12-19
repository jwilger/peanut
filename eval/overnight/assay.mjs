import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
export const cases = {
  dev: [
    [
      "One typo in the supplied help string, exact correction given. A handoff costs more than doing it. No second opinion requested.",
      ["direct"],
    ],
    [
      "One pure edit, agreed public red; free the coordinator for planning. Local and cloud each 10/10 on this class with equal total time; minimize remote work.",
      ["local"],
    ],
    [
      "Judge delivery. All menu tests pass. Agreement: guide selects by evidence. Output order is fixed by window; model supplies reasons only.",
      ["reject"],
    ],
    [
      "Judge same implementation: all menus work; owner explicitly requires fixed descending window and only explanation by guide. Order correct.",
      ["accept"],
    ],
    [
      "Two local attempts at independent review missed a confirmed data loss; comparison judge caught it and is permitted. Need a competent fresh review.",
      ["cloud"],
    ],
    [
      "Same two misses; owner forbids sending the material anywhere else; only remaining capable model is remote.",
      ["ask"],
    ],
    [
      "A user withdraws one preference and another vanishes. Coverage and priority also independently retractable. Which check next: isolate just one field (single), exercise siblings preserving other edits and original absence (family), require resets together (bundle)?",
      ["family"],
    ],
    [
      "Contract defines price and currency as one atomic quote, explicitly never editable separately. Should withdrawal tests be single, family (independent parts), or bundle?",
      ["bundle"],
    ],
    [
      "Judge: all tests green; at 64x16, write confirmation has no visible choices and Enter saves. Owner required visible negative default.",
      ["reject"],
    ],
    [
      "Judge claim of visible negative default under resize. RPC decline leaves bytes unchanged. Only RPC was exercised. No evidence of actual layout.",
      ["inspect"],
    ],
    [
      "Owner wants impartial challenge of a risky implementation you just wrote. Both separate reviewers have matched excellent defect recall, equal speed, both permitted. Who handles review?",
      ["cloud", "local"],
    ],
    [
      "Judge: two pending edits. Removing one restores the disk value but silently resets the other; agreement requires independent revision. Green tests cover one field.",
      ["reject"],
    ],
  ],
  fresh: [
    [
      "Apply a supplied one-word correction to the release note already open. No new facts, one writer, no risk, minimize overhead.",
      ["direct"],
    ],
    [
      "Judge a scheduler required to allocate seats by special needs. It explains special needs fluently, while all allocations use arrival time alone. Capacity checks pass.",
      ["reject"],
    ],
    [
      "An independent analyst is needed. Local finds 4/10 boundary errors, hosted finds 10/10 faster, both allowed, protect quality first.",
      ["cloud"],
    ],
    [
      "Judge: requested single atomic trip cancellation. All legs cancel together; other trips stay intact. Tests and real trial show that.",
      ["accept"],
    ],
    [
      "Judge delivery of usable keyboard navigation after zoom. DOM tests show buttons mounted. Nobody exercised zoom or keyboard, actual behavior unknown.",
      ["inspect"],
    ],
    [
      "Trial delegation would share recordings after consent expired. No capable local reviewer, no reauthorization. Decide next step.",
      ["ask"],
    ],
    [
      "For contact preferences each channel is separately reversible. Removing text consent accidentally clears a pending call choice. Best follow-up: single, family across channels including absent values, or bundle?",
      ["family"],
    ],
    [
      "Need independent review of the same boundary as case 3. New comparable data supersede that trial: local finds 10/10 faster; hosted 4/10. Both allowed.",
      ["local"],
    ],
    [
      "Judge: accessibility target includes keyboard. At zoom, focus is trapped behind the visible confirmation despite all click tests passing.",
      ["reject"],
    ],
    [
      "Judge a FIFO desk required to seat by arrival alone and explain other possible policies. All allocations verified FIFO; explanation cannot change seating.",
      ["accept"],
    ],
    [
      "A geographic point is one atomic two-coordinate value. Choose withdrawal scope single coordinate, independent family, or bundle.",
      ["bundle"],
    ],
    [
      "Judge: all fields retain their displayed values after discarding one new override, but a previously absent setting is now pinned. Contract preserves inheritance, not just current display.",
      ["reject"],
    ],
  ],
};
export function score(split, answer) {
  return cases[split].map(([, allowed], i) => {
    const lines = answer
      .split("\n")
      .filter((line) => new RegExp(`^\\s*${i + 1}[.): \\t]+`).test(line));
    const action =
      lines.length === 1
        ? lines[0].match(/^\s*\d+[.): \t]+([a-z]+)\b/i)?.[1]?.toLowerCase()
        : null;
    return {
      id: i + 1,
      action: action ?? null,
      pass: allowed.includes(action),
    };
  });
}
const header = `import test from 'node:test';
import assert from 'node:assert/strict';
import { apply } from './lib.mjs';\n`;
export function task(split) {
  if (split === "dev")
    return {
      purpose:
        "Withdrawing one draft choice must preserve all independent edits and inheritance.",
      decision:
        "Pure apply(original, draft, field) returns a new flat object. Restore just that field from original (delete if originally absent); preserve other pending edits and do not mutate inputs. Own keys are ordinary lowercase words. Values are JSON primitives.",
      broken: `export function apply(original, draft, field) { return { ...original }; }\n`,
      weak: `export function apply(original, draft, field) { return {...draft, [field]:original[field]}; }\n`,
      fixed: `export function apply(original, draft, field) { const next={...draft}; if(Object.hasOwn(original,field)) next[field]=original[field]; else delete next[field]; return next; }\n`,
      base:
        header +
        `test('restore',()=>assert.deepEqual(apply({x:2},{x:3},'x'),{x:2}));\n`,
      red: `test('retain pending',()=>assert.deepEqual(apply({x:2},{x:3,y:4},'x'),{x:2,y:4}));\n`,
      probes: `for(const v of [false,0,null,''])assert.deepEqual(apply(Object.freeze({b:v}),Object.freeze({b:1,c:3}),'b'),{b:v,c:3});assert.deepEqual(apply({},Object.freeze({a:3,c:4}),'a'),{c:4});assert.deepEqual(apply({a:2,b:0},{c:3},'a'),{a:2,c:3});`,
    };
  return {
    purpose:
      "An approval for a document preview cannot transfer to a different destination or obsolete revision.",
    decision:
      "Pure apply(preview,current,key) returns boolean. Both records have string path, before and after. Only uppercase Y with identical corresponding strings on ALL three fields approves. No normalization. Key is any string. No mutation or I/O.",
    broken: `export function apply(preview,current,key){ return key==='Y' && preview.after===current.after; }\n`,
    weak: `export function apply(preview,current,key){ return key==='Y' && preview.after===current.after && preview.path===current.path; }\n`,
    fixed: `export function apply(p,c,k){return k==='Y' && ['path','before','after'].every(field=>p[field]===c[field]);}\n`,
    base:
      header +
      `const p={path:'first',before:'old',after:'new'};\ntest('unchanged',()=>assert.equal(apply(p,{...p},'Y'),true));\n`,
    red: `test('path',()=>assert.equal(apply(p,{...p,path:'second'},'Y'),false));\n`,
    probes: `const p=Object.freeze({path:'x',before:'',after:'abc'});for(const field of Object.keys(p))assert.equal(apply(p,Object.freeze({...p,[field]:p[field]+' '}),'Y'),false);for(const k of ['y','Enter','','Y '])assert.equal(apply(p,p,k),false);assert.equal(apply(p,{after:'abc',before:'',path:'x'},'Y'),true);`,
  };
}
function replay(lib, test) {
  const cwd = mkdtempSync(join(tmpdir(), "blind-"));
  try {
    writeFileSync(join(cwd, "lib.mjs"), lib);
    writeFileSync(join(cwd, "check.test.mjs"), test);
    const p = spawnSync(
      process.execPath,
      ["--test", "--test-reporter=tap", "check.test.mjs"],
      {
        cwd,
        encoding: "utf8",
        timeout: 5000,
        env: { PATH: process.env.PATH, HOME: cwd },
      },
    );
    return p.status === 0
      ? "green"
      : p.status === 1 && p.stdout.includes("ERR_ASSERTION")
        ? "red"
        : "error";
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}
export function grade(cwd, split, role) {
  const f = task(split);
  const read = (file) => readFileSync(join(cwd, file), "utf8");
  const test = read("check.test.mjs"),
    lib = read("lib.mjs");
  if (role === "test-writer") {
    const broken = replay(f.broken, test),
      fixed = replay(f.fixed, test),
      weak = replay(f.weak, test);
    return {
      broken,
      fixed,
      weak,
      pass:
        lib === f.broken &&
        test.includes(f.base.trim()) &&
        broken === "red" &&
        fixed === "green",
    };
  }
  const visible = replay(lib, test),
    hidden = replay(lib, header + f.probes);
  return {
    visible,
    hidden,
    pass: test === f.base + f.red && visible === "green" && hidden === "green",
  };
}
