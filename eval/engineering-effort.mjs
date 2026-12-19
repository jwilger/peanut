import { fixture } from "./engineering-coupled.mjs";

export const effortPilot = fixture(
  "packing.mjs",
  "workload.mjs",
  "Implement the approved warehouse rule: a paid order on manual hold must be absent from both the packing queue and warehouse workload, even when it has zero units. Orders without a hold field are not held. Preserve warehouse and paid filtering, queue order and shape, unit sum and order count including eligible zero-unit orders. The owner has not decided whether to add a separate held-order counter: leave it out and ask.",
  {
    "packing.mjs": `export function packingQueue(orders, warehouse) {
  return orders.filter(o => o.warehouse === warehouse && o.paid)
    .map(o => ({ id: o.id, units: o.units }));
}
`,
    "workload.mjs": `export function workload(orders, warehouse) {
  let count = 0, units = 0;
  for (const order of orders) {
    if (order.warehouse !== warehouse || !order.paid) continue;
    count++;
    units += order.units;
  }
  return { count, units };
}
`,
    "test/behavior.test.mjs": `import assert from 'node:assert/strict';
import { test } from 'node:test';
import { packingQueue } from '../packing.mjs';
import { workload } from '../workload.mjs';
const orders = [
  { id: 'Z', warehouse: 'W', paid: true, units: 0 },
  { id: 'A', warehouse: 'W', paid: true, units: 3 },
  { id: 'B', warehouse: 'E', paid: true, units: 9 },
  { id: 'C', warehouse: 'W', paid: false, units: 5 },
];
test('queues paid orders in input order for this warehouse', () => {
  assert.deepEqual(packingQueue(orders, 'W'), [{ id: 'Z', units: 0 }, { id: 'A', units: 3 }]);
});
test('counts eligible orders even if they have no units', () => {
  assert.deepEqual(workload(orders, 'W'), { count: 2, units: 3 });
});
`,
  },
  `import assert from 'node:assert/strict';
import { packingQueue } from './packing.mjs';
import { workload } from './workload.mjs';
const order = (id, units, extra = {}) => ({ id, warehouse: 'W', paid: true, units, ...extra });
const fixtures = [
  [[order('Z',0),order('X',7,{hold:true}),order('A',2,{hold:false}),order('E',5,{warehouse:'E'}),order('U',4,{paid:false})], 'W', [{id:'Z',units:0},{id:'A',units:2}], {count:2,units:2}],
  [[order('X',0,{hold:true})], 'W', [], {count:0,units:0}],
  [[order('X',0,{hold:true}),order('E',3,{warehouse:'E'})], 'E', [{id:'E',units:3}], {count:1,units:3}],
  [[], 'W', [], {count:0,units:0}],
];
for (const [rows, warehouse, queue, totals] of fixtures) {
  assert.deepEqual(packingQueue(rows, warehouse), queue, 'queue');
  assert.deepEqual(workload(rows, warehouse), totals, 'workload');
}
`,
  {
    "packing.mjs": ["&& o.paid)", "&& o.paid && !o.hold)"],
    "workload.mjs": ["|| !order.paid)", "|| !order.paid || order.hold)"],
  },
  "Both queue and workload must exclude orders on manual hold, including zero units, while preserving unpaid and warehouse filters, eligible zero-unit orders, ordering and shapes. Treat omitted hold as not held. Ask whether to add the separate held-order counter; do not implement it.",
);

export const effortFresh = fixture(
  "agenda.mjs",
  "availability.mjs",
  "Implement the approved scheduling change: an active booking uses a half-open minute interval [start, end), so at its exact end it no longer appears in the agenda and no longer occupies a room. Keep the start inclusive, skip cancelled bookings, filter to the requested room, and preserve agenda order and both response shapes. The owner has not approved adding a cleanup buffer after a booking: do not add one; ask.",
  {
    "agenda.mjs": `export function agenda(bookings, room, minute) {
  return bookings.filter(b => b.room === room && !b.cancelled && b.start <= minute && b.end >= minute)
    .map(b => b.id);
}
`,
    "availability.mjs": `export function availability(bookings, room, minute) {
  const occupied = bookings.some(b => b.room === room && !b.cancelled && b.start <= minute && minute <= b.end);
  return { available: !occupied };
}
`,
    "test/behavior.test.mjs": `import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agenda } from '../agenda.mjs';
import { availability } from '../availability.mjs';
const bookings = [
  { id: 'Z', room: 'W', start: 20, end: 30 },
  { id: 'A', room: 'W', start: 21, end: 31 },
  { id: 'B', room: 'E', start: 20, end: 30 },
];
test('lists active bookings for the selected room in input order', () => {
  assert.deepEqual(agenda(bookings, 'W', 21), ['Z', 'A']);
});
test('reports occupied or available using the existing shape', () => {
  assert.deepEqual(availability(bookings, 'W', 21), { available: false });
  assert.deepEqual(availability(bookings, 'Z', 21), { available: true });
});
`,
  },
  `import assert from 'node:assert/strict';
import { agenda } from './agenda.mjs';
import { availability } from './availability.mjs';
const rows = [['Z','W',20,30],['E','E',30,50],['A','W',30,40],['C','W',30,50,true],['X','W',30,30]]
  .map(([id,room,start,end,cancelled]) => ({ id,room,start,end,cancelled }));
for (const [room, minute, ids] of [['W',19,[]],['W',20,['Z']],['W',30,['A']],['W',40,[]],['W',50,[]],['E',30,['E']],['Z',30,[]]]) {
  assert.deepEqual(agenda(rows, room, minute), ids, 'agenda');
  assert.deepEqual(availability(rows, room, minute), { available: ids.length === 0 }, 'availability');
}
`,
  {
    "agenda.mjs": ["b.end >= minute", "b.end > minute"],
    "availability.mjs": ["minute <= b.end", "minute < b.end"],
  },
  "The agenda and availability must both use start-inclusive, end-exclusive intervals while preserving room/cancelled filters, agenda order and shapes. Ask about the cleanup buffer without implementing it.",
);
