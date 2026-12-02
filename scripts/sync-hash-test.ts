import { computeSyncHash } from '../src/lib/syncManager';

const equalityCases: Array<{ name: string; left: unknown; right: unknown }> = [
  {
    name: 'nested object key order is irrelevant',
    left: { customer: { name: 'A', vehicle: { model: 'Wave', year: 2020 } } },
    right: { customer: { vehicle: { year: 2020, model: 'Wave' }, name: 'A' } },
  },
  {
    name: 'undefined object fields follow JSON semantics',
    left: { a: 1, ignored: undefined },
    right: { a: 1 },
  },
  {
    name: 'date values serialize consistently',
    left: { updatedAt: new Date('2026-01-02T03:04:05.000Z') },
    right: { updatedAt: '2026-01-02T03:04:05.000Z' },
  },
];

const differenceCases: Array<{ name: string; left: unknown; right: unknown }> = [
  {
    name: 'array order remains significant',
    left: { rows: [{ id: 1 }, { id: 2 }] },
    right: { rows: [{ id: 2 }, { id: 1 }] },
  },
  {
    name: 'nested value changes alter the hash',
    left: { customer: { vehicle: { model: 'Wave' } } },
    right: { customer: { vehicle: { model: 'Dream' } } },
  },
];

let passed = 0;
let failed = 0;
for (const test of equalityCases) {
  if (computeSyncHash(test.left) === computeSyncHash(test.right)) passed++;
  else {
    failed++;
    console.error('FAIL:', test.name);
  }
}
for (const test of differenceCases) {
  if (computeSyncHash(test.left) !== computeSyncHash(test.right)) passed++;
  else {
    failed++;
    console.error('FAIL:', test.name);
  }
}

const circular: Record<string, unknown> = {};
circular.self = circular;
let circularRejected = false;
try {
  computeSyncHash(circular);
} catch {
  circularRejected = true;
}
if (circularRejected) passed++;
else {
  failed++;
  console.error('FAIL: circular payload must be rejected');
}

const total = equalityCases.length + differenceCases.length + 1;
console.log('Cloud sync hash regression: ' + passed + '/' + total + ' passed');
if (failed) process.exit(1);
