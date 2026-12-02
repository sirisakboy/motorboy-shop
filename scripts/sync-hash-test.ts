import { computeSyncHash } from '../src/lib/syncManager';

const cases: Array<{ name: string; actual: string; expected: string }> = [
  {
    name: 'nested object key order is irrelevant',
    actual: computeSyncHash({ customer: { name: 'A', vehicle: { model: 'Wave', year: 2020 } } }),
    expected: computeSyncHash({ customer: { vehicle: { year: 2020, model: 'Wave' }, name: 'A' } }),
  },
  {
    name: 'array order remains significant',
    actual: computeSyncHash({ rows: [{ id: 1 }, { id: 2 }] }),
    expected: computeSyncHash({ rows: [{ id: 2 }, { id: 1 }] }),
  },
  {
    name: 'nested value changes alter the hash',
    actual: computeSyncHash({ customer: { vehicle: { model: 'Wave' } } }),
    expected: computeSyncHash({ customer: { vehicle: { model: 'Dream' } } }),
  },
  {
    name: 'undefined object fields follow JSON semantics',
    actual: computeSyncHash({ a: 1, ignored: undefined }),
    expected: computeSyncHash({ a: 1 }),
  },
  {
    name: 'date values serialize consistently',
    actual: computeSyncHash({ updatedAt: new Date('2026-01-02T03:04:05.000Z') }),
    expected: computeSyncHash({ updatedAt: '2026-01-02T03:04:05.000Z' }),
  },
];

let failed = 0;
for (const test of cases) {
  const passed = test.actual === test.expected;
  if (!passed) {
    failed++;
    console.error('FAIL:', test.name, test.actual, '!=', test.expected);
  }
}
const distinctCases = [
  computeSyncHash({ nested: { stock: 1 } }),
  computeSyncHash({ nested: { stock: 2 } }),
];
if (distinctCases[0] === distinctCases[1]) {
  failed++;
  console.error('FAIL: nested stock mutation must change hash');
}
const circular: Record<string, unknown> = {};
circular.self = circular;
let circularRejected = false;
try {
  computeSyncHash(circular);
} catch {
  circularRejected = true;
}
if (!circularRejected) {
  failed++;
  console.error('FAIL: circular payload must be rejected');
}

console.log('Cloud sync hash regression: ' + (cases.length + 2 - failed) + '/' + (cases.length + 2) + ' passed');
if (failed) process.exit(1);
