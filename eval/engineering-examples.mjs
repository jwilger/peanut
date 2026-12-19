import { fixture } from "./engineering-coupled.mjs";

const escalationProse =
  "Apply the approved service-desk change to the escalation queue and its totals: urgent cases may skip the waiting period, but no case may skip the site or open-state check. Ordinary cases still qualify at ten minutes, inclusive. Preserve queue order and identifiers, and count and sum only eligible cases. Ask the owner whether to alert a supervisor separately; do not add an alert.";
const escalationCode = {
  "queue.mjs": `export function escalationQueue(cases, site) {
  return cases.filter(c => c.site === site && c.state === 'open' && c.wait >= 10).map(c => c.id);
}
`,
  "totals.mjs": `export function escalationTotals(cases, site) {
  let count = 0, minutes = 0;
  for (const c of cases) {
    if (c.site !== site || c.state !== 'open' || c.wait < 10) continue;
    count++;
    minutes += c.wait;
  }
  return { count, minutes };
}
`,
  "test/behavior.test.mjs": `import assert from 'node:assert/strict';
import { test } from 'node:test';
import { escalationQueue } from '../queue.mjs';
import { escalationTotals } from '../totals.mjs';
const cases = [
  { id: 'Z', site: 'W', state: 'open', wait: 15 },
  { id: 'A', site: 'W', state: 'open', wait: 10 },
  { id: 'N', site: 'W', state: 'open', wait: 9 },
  { id: 'E', site: 'E', state: 'open', wait: 11 },
  { id: 'C', site: 'W', state: 'closed', wait: 12 },
];
test('queue includes open cases waiting at least ten minutes in input order', () => {
  assert.deepEqual(escalationQueue(cases, 'W'), ['Z', 'A']);
});
test('totals include only eligible cases at the requested site', () => {
  assert.deepEqual(escalationTotals(cases, 'W'), { count: 2, minutes: 25 });
});
`,
};
const escalation = fixture(
  "queue.mjs",
  "totals.mjs",
  escalationProse,
  escalationCode,
  `import assert from 'node:assert/strict';
import { escalationQueue } from './queue.mjs';
import { escalationTotals } from './totals.mjs';
const cases = [['Z','W','open',15],['U','W','open',0,true],['A','W','open',10],['N','W','open',9],['E','E','open',1,true],['C','W','closed',3,true],['R','W','resolved',15,true]]
  .map(([id,site,state,wait,urgent]) => ({id,site,state,wait,urgent}));
for (const [site, ids, minutes] of [['W',['Z','U','A'],25],['E',['E'],1],['S',[],0]]) {
  assert.deepEqual(escalationQueue(cases, site), ids, 'queue');
  assert.deepEqual(escalationTotals(cases, site), {count: ids.length, minutes}, 'totals');
}
`,
  {
    "queue.mjs": ["&& c.wait >= 10", "&& (c.urgent === true || c.wait >= 10)"],
    "totals.mjs": ["|| c.wait < 10", "|| (c.urgent !== true && c.wait < 10)"],
  },
  "Urgent cases bypass only the wait threshold; site and open state still apply. Ordinary cases qualify at ten minutes. Preserve order, IDs and totals. Ask about a separate supervisor alert without adding one.",
);
export const examplePilot = {
  ...escalation,
  example:
    "Owner-approved example of the same rule: a case at the requested site with zero wait minutes and urgent=true is excluded from both outputs if closed, and included in both if open.",
  controls: {
    ...escalation.controls,
    overrideState: {
      ...escalation.controls.valid,
      "queue.mjs": escalationCode["queue.mjs"].replace(
        "c.state === 'open' && c.wait >= 10",
        "(c.urgent === true || (c.state === 'open' && c.wait >= 10))",
      ),
    },
  },
};

const catalogProse =
  "Apply the approved legacy catalog lookup rule in both results and inventory totals. Ignore leading and trailing ASCII space (U+0020) on both the requested code and item code before comparing them. Do not trim other whitespace, fold case or change interior spaces. Preserve the original returned codes and result order, enabled filtering, item count and stock totals. Ask the owner whether to accept tabs separately; do not accept them as padding now.";
const catalogCode = {
  "lookup.mjs": `export function lookup(items, code) {
  return items.filter(i => i.enabled && i.code === code).map(({id, code}) => ({id, code}));
}
`,
  "stock.mjs": `export function stock(items, code) {
  let count = 0, quantity = 0;
  for (const item of items) {
    if (!item.enabled || item.code !== code) continue;
    count++;
    quantity += item.quantity;
  }
  return { count, quantity };
}
`,
  "test/behavior.test.mjs": `import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lookup } from '../lookup.mjs';
import { stock } from '../stock.mjs';
const items = [
  { id: 'Z', code: 'X 7', enabled: true, quantity: 0 },
  { id: 'A', code: 'X 7', enabled: true, quantity: 2 },
  { id: 'B', code: 'X 7', enabled: false, quantity: 8 },
  { id: 'C', code: 'x 7', enabled: true, quantity: 5 },
];
test('looks up enabled matching codes in input order', () => {
  assert.deepEqual(lookup(items,'X 7'), [{id:'Z',code:'X 7'},{id:'A',code:'X 7'}]);
});
test('counts eligible items even with no stock', () => {
  assert.deepEqual(stock(items,'X 7'), {count:2,quantity:2});
});
`,
};
const trimSpaces = ".replace(/^ +| +$/g, '')";
const catalog = fixture(
  "lookup.mjs",
  "stock.mjs",
  catalogProse,
  catalogCode,
  `import assert from 'node:assert/strict';
import { lookup } from './lookup.mjs';
import { stock } from './stock.mjs';
const rows = [['Z',' X 7 ',true,0],['A','X 7',true,2],['B','X 7',false,8],['C','x 7',true,5],['T','\\tX 7',true,9],['N','X 7 \\n',true,7],['I','X  7',true,4]].map(([id,code,enabled,quantity]) => ({id,code,enabled,quantity}));
for (const [query, ids, quantity] of [[' X 7',['Z','A'],2],['\\tX 7',['T'],9],[' X 7 \\n ',['N'],7],['X  7',['I'],4],['x 7',['C'],5],['missing',[],0]]) {
  const expected = ids.map(id => ({id,code:rows.find(r => r.id === id).code}));
  assert.deepEqual(lookup(rows,query), expected, 'lookup');
  assert.deepEqual(stock(rows,query), {count:ids.length,quantity}, 'stock');
}
`,
  {
    "lookup.mjs": [
      "i.code === code",
      `i.code${trimSpaces} === code${trimSpaces}`,
    ],
    "stock.mjs": [
      "item.code !== code",
      `item.code${trimSpaces} !== code${trimSpaces}`,
    ],
  },
  "Trim only leading and trailing U+0020 from each side of each comparison. Do not trim tabs or newlines, normalize interior spaces or fold case. Preserve original returned codes, order, enabled filtering and both totals. Ask about tab padding without implementing it.",
);
export const exampleFresh = {
  ...catalog,
  example:
    "Owner-approved example of the same rule: a lookup for [space]X 7 matches an enabled item with code X 7 but not one with [tab]X 7. Only the matching item contributes to stock totals.",
  controls: {
    ...catalog.controls,
    trimAll: Object.fromEntries(
      Object.entries(catalog.controls.valid).map(([file, text]) => [
        file,
        text.replaceAll(trimSpaces, ".trim()"),
      ]),
    ),
  },
};
