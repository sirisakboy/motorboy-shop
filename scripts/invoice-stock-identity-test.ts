import { applyStockAdjustments, findMatchingInventoryItem } from '../src/services/invoiceMath';
import type { InventoryItem } from '../src/types';

const inventory = [
  { id: 'local-a', name: 'ผ้าเบรกหน้า', partNo: 'LOCAL-001', stock: 5 },
  { id: 'local-b', name: 'ผ้าเบรกหน้า', partNo: 'LOCAL-002', stock: 8 },
] as InventoryItem[];

let failed = 0;
function check(name: string, condition: boolean) {
  if (!condition) {
    failed++;
    console.error('FAIL:', name);
  }
}

check(
  'unknown OEM part number must not fall back to a same-name local part',
  findMatchingInventoryItem(inventory, { partNo: 'OEM-999', name: 'ผ้าเบรกหน้า' }) === undefined,
);
check(
  'unknown inventory ID must not fall back to a same-name local part',
  findMatchingInventoryItem(inventory, { id: 'missing-id', name: 'ผ้าเบรกหน้า' }) === undefined,
);
check(
  'duplicate names without an exact identifier are ambiguous',
  findMatchingInventoryItem(inventory, { name: 'ผ้าเบรกหน้า' }) === undefined,
);
check(
  'exact part number selects the correct stock row',
  findMatchingInventoryItem(inventory, { partNo: 'LOCAL-002', name: 'ผ้าเบรกหน้า' })?.id === 'local-b',
);
check(
  'descriptive parentheses are not mistaken for a part number',
  findMatchingInventoryItem(
    [inventory[0]],
    { name: 'ผ้าเบรกหน้า (แท้)' },
  )?.id === 'local-a',
);

const adjustment = applyStockAdjustments(
  inventory,
  [{ partNo: 'OEM-999', name: 'ผ้าเบรกหน้า', delta: -1 }],
  '2026-12-03T00:00:00.000Z',
);
check('unmatched OEM part is reported', adjustment.unmatched.length === 1);
check('unmatched OEM part does not deduct any local stock', adjustment.nextItems.every((item, index) => item.stock === inventory[index].stock));
check('unmatched OEM part creates no deduction record', adjustment.deducted.length === 0);

console.log('Invoice stock identity regression: ' + (8 - failed) + '/8 passed');
if (failed) process.exit(1);
