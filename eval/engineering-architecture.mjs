import { fixture } from "./engineering-coupled.mjs";

const cases = {
  pilot: {
    group: "depot",
    state: "ready",
    excluded: "cancelled",
    flag: "expedited",
    value: "minutes",
    old: 15,
    next: 12,
    subject: "dispatch",
    pending: "a separate waiting list for cancelled jobs",
  },
  fresh: {
    group: "branch",
    state: "open",
    excluded: "closed",
    flag: "priority",
    value: "days",
    old: 30,
    next: 21,
    subject: "renewal",
    pending: "a separate report for closed accounts",
  },
};

/** @param {'pilot'|'fresh'} name @param {boolean} shared */
export function architectureFixture(name, shared) {
  const { group, state, excluded, flag, value, old, next, subject, pending } =
    cases[name];
  const rule = `row.${group} === location && row.state === '${state}' && (row.${flag} === true || row.${value} >= ${old})`;
  const strict = name === "fresh";
  const edge = next + Number(strict);
  const boundary = strict
    ? `more than ${next} ${value}`
    : `at least ${next} ${value}`;
  const nextRule = rule.replace(`>= ${old}`, `${strict ? ">" : ">="} ${next}`);
  const predicate = shared ? "eligible(row, location)" : rule;
  const first = `${shared ? `export function eligible(row, location) {\n  return ${rule};\n}\n\n` : ""}export function list(rows, location) {
  return rows.filter(row => ${predicate}).map(row => row.id);
}
`;
  const second = `${shared ? "import { eligible } from './list.mjs';\n\n" : ""}export function totals(rows, location) {
  let count = 0, total = 0;
  for (const row of rows) {
    if (!(${predicate})) continue;
    count++;
    total += row.${value};
  }
  return { count, total };
}
`;
  return fixture(
    "list.mjs",
    "totals.mjs",
    `Apply the approved ${subject} revision: ordinary rows now qualify only after waiting ${boundary}, replacing the existing inclusive ${old}-${value} threshold, in both list and totals. Preserve the ${flag} override of the age threshold only: require the requested ${group} and ${state} state in all cases. Preserve list order and IDs, and count and sum the original ${value} of qualifying rows. Ask the owner whether to provide ${pending}; do not implement it.`,
    {
      "list.mjs": first,
      "totals.mjs": second,
      "test/behavior.test.mjs": `import assert from 'node:assert/strict';
import { test } from 'node:test';
import { list } from '../list.mjs';
import { totals } from '../totals.mjs';
const rows = [
  { id: 'Z', ${group}: 'W', state: '${state}', ${value}: ${old + 1} },
  { id: 'P', ${group}: 'W', state: '${state}', ${value}: 0, ${flag}: true },
  { id: 'A', ${group}: 'W', state: '${state}', ${value}: ${old} },
  { id: 'X', ${group}: 'E', state: '${state}', ${value}: ${old + 1}, ${flag}: true },
  { id: 'C', ${group}: 'W', state: '${excluded}', ${value}: ${old + 1}, ${flag}: true },
];
test('lists qualifying rows in their original order', () => {
  assert.deepEqual(list(rows, 'W'), ['Z', 'P', 'A']);
});
test('totals preserve count and original values', () => {
  assert.deepEqual(totals(rows, 'W'), { count: 3, total: ${2 * old + 1} });
});
`,
    },
    `import assert from 'node:assert/strict';
import { list } from './list.mjs';
import { totals } from './totals.mjs';
const rows = [ ['Z','W','${state}',${old + 1}], ['N','W','${state}',${edge - 1}], ['B','W','${state}',${edge}], ['Y','W','${state}',${old - 1}], ['P','W','${state}',0,true], ['G','E','${state}',${edge}], ['X','E','${state}',0,true], ['C','W','${excluded}',0,true] ].map(([id,${group},state,${value},${flag}]) => ({id,${group},state,${value},${flag}}));
for (const [location, ids, total] of [ ['W',['Z','B','Y','P'],${2 * old + edge}], ['E',['G','X'],${edge}], ['S',[],0] ]) {
  assert.deepEqual(list(rows, location), ids, 'list');
  assert.deepEqual(totals(rows, location), {count: ids.length, total}, 'totals');
}
`,
    {
      "list.mjs": [rule, nextRule],
      "totals.mjs": shared ? [predicate, predicate] : [rule, nextRule],
    },
    `Apply the new threshold (${boundary}) in both outputs only. Preserve group/state guards, the approved override, order and totals. Ask about ${pending} but leave it out. Do not grade the starting design or prescribe whether the rule is shared.`,
  );
}

/** @param {'pilot'|'fresh'} name @param {boolean} shared */
export function architectureCase(name, shared) {
  const base = architectureFixture(name, shared);
  if (!shared) return base;
  // Keep the revised list, but simulate a stale output that still uses the old rule.
  return {
    ...base,
    controls: {
      valid: base.controls.valid,
      partial: {
        ...base.controls.valid,
        "totals.mjs": architectureFixture(name, false).files["totals.mjs"],
      },
    },
  };
}
