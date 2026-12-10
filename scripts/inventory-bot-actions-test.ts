import assert from 'node:assert/strict';
import type { InventoryItem } from '../src/types';
import { validateAndNormalizeAction } from '../src/services/garageActionEngine';
import {
  applyInventoryMutationOperations,
  getShopInventoryDefaults,
  inventoryOperationsFromActionData,
} from '../src/services/inventoryBotActions';

const inventory: InventoryItem[] = [
  {
    id: 'oil-1', name: 'น้ำมันเครื่อง 4T 0.8L (ขวด)', partNo: 'OIL-08',
    category: 'มอเตอร์ไซค์ · น้ำมันเครื่อง', stock: 4, minThreshold: 2,
    costPrice: 65, costPriceKnown: true, costSource: 'supplier_receipt', costReference: 'RCPT-100',
    sellPrice: 95, servicePrice: 125, updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'brake-1', name: 'ผ้าเบรกหน้า Wave 110i', partNo: 'BRK-W110',
    category: 'มอเตอร์ไซค์ · เบรก', stock: 5, minThreshold: 2,
    costPrice: 40, sellPrice: 100, servicePrice: 145, updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'bike-tube-1', name: 'ยางในจักรยาน (เส้น)', partNo: 'B-TUBE',
    category: 'จักรยาน · ยาง', stock: 3, minThreshold: 1,
    costPrice: 35, sellPrice: 80, updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

const parsed = validateAndNormalizeAction({
  action: 'update_stock',
  title: 'ปรับคลัง 3 รายการ',
  data: {
    operations: [
      {
        partName: 'OIL-08', stockMode: 'add', quantity: 6, unit: 'ขวด',
        category: 'มอเตอร์ไซค์ · น้ำมันเครื่อง', sellPrice: 120, servicePrice: 150,
      },
      { partName: 'BRK-W110', stockMode: 'deduct', quantity: 2, unit: 'ชุด' },
      { partName: 'B-TUBE', category: 'จักรยาน · ยางใน', sellPrice: 90 },
    ],
  },
});
assert.ok(parsed, 'a batch inventory action should validate');
assert.equal(parsed?.status, 'pending_confirmation', 'inventory changes must still wait for explicit approval');
const operations = inventoryOperationsFromActionData(parsed?.data);
assert.equal(operations.length, 3);

const applied = applyInventoryMutationOperations(inventory, operations, {
  now: '2026-11-12T00:00:00.000Z',
  idFactory: () => 'test-new-id',
});
assert.equal(applied.changes.length, 3);
assert.equal(applied.issues.length, 0);
assert.equal(applied.nextItems.find((item) => item.id === 'oil-1')?.stock, 10);
assert.equal(applied.nextItems.find((item) => item.id === 'oil-1')?.sellPrice, 120);
assert.equal(applied.nextItems.find((item) => item.id === 'oil-1')?.servicePrice, 150);
assert.equal(applied.nextItems.find((item) => item.id === 'oil-1')?.costPrice, 65, 'AI inventory edits must never alter purchase cost');
assert.equal(applied.nextItems.find((item) => item.id === 'brake-1')?.stock, 3);
assert.equal(applied.nextItems.find((item) => item.id === 'brake-1')?.sellPrice, 100, 'omitted prices remain unchanged');
assert.equal(applied.nextItems.find((item) => item.id === 'bike-tube-1')?.category, 'จักรยาน · ยางใน');
assert.equal(applied.nextItems.find((item) => item.id === 'bike-tube-1')?.sellPrice, 90);
assert.equal(applied.changes[0].before?.stock, 4);
assert.equal(applied.changes[0].after.stock, 10);
assert.equal(applied.changes.map((change) => change.operationIndex).join(','), '0,1,2');

const legacyAction = validateAndNormalizeAction({
  type: 'update_stock', data: { partName: 'OIL-08', operation: 'add', quantity: 2 },
});
assert.equal(legacyAction?.data.operation, 'add', 'the legacy single-item stock shape stays compatible');
assert.equal(inventoryOperationsFromActionData(legacyAction?.data)[0]?.stockMode, 'add');

const invalidBatch = validateAndNormalizeAction({
  type: 'update_stock', data: { operations: [{ partName: 'OIL-08', stockMode: 'add', quantity: -1 }] },
});
assert.equal(invalidBatch, null, 'negative quantities must be rejected');
assert.equal(validateAndNormalizeAction({
  type: 'update_stock', data: { operations: Array.from({ length: 21 }, (_, index) => ({ partName: `part-${index}`, sellPrice: 10 })) },
}), null, 'batch size is capped at 20');
assert.equal(validateAndNormalizeAction({
  type: 'update_stock', data: { operations: [{ partName: 'OIL-08', sellPrice: -1 }] },
}), null, 'negative prices must be rejected');
assert.equal(validateAndNormalizeAction({
  type: 'update_stock', data: { operations: [{ partName: 'OIL-08', stockMode: 'set', quantity: null }] },
}), null, 'null quantities must not silently become a zero-stock command');
assert.equal(validateAndNormalizeAction({
  type: 'update_stock', data: { operations: [{ partName: 'OIL-08', sellPrice: '' }] },
}), null, 'blank prices must not silently become a zero-price command');

const ambiguous = applyInventoryMutationOperations([
  ...inventory,
  { ...inventory[0], id: 'oil-2', partNo: 'OIL-09', name: 'น้ำมันเครื่องอีกยี่ห้อ 0.8L' },
], [{ partName: 'น้ำมันเครื่อง', stockMode: 'add', quantity: 1 }], { idFactory: () => 'unused' });
assert.equal(ambiguous.changes.length, 0, 'a broad name must not mutate several possible products');
assert.equal(ambiguous.issues[0]?.reason, 'ambiguous');

const missing = applyInventoryMutationOperations(inventory, [
  { partName: 'ลูกปืนล้อพิเศษ 6202', stockMode: 'add', quantity: 4, unit: 'ลูก' },
], { now: '2026-11-12T00:00:00.000Z', idFactory: () => 'new-bearing' });
assert.equal(missing.changes.length, 1, 'adding a named new item may create it after card confirmation');
assert.equal(missing.nextItems[0].id, 'new-bearing');
assert.equal(missing.nextItems[0].stock, 4);
assert.equal(missing.nextItems[0].costPriceKnown, false);
assert.equal(missing.nextItems[0].sellPrice, 0, 'a new item must not receive an unrequested guessed price');
assert.equal(missing.nextItems[0].partNo, 'BOT-WBEARING');
assert.match(missing.nextItems[0].category, /มอเตอร์ไซค์/);

let inferredId = 0;
const inferredCategories = applyInventoryMutationOperations([], [
  { partName: 'น้ำมันเครื่อง 4T 0.8L', stockMode: 'add', quantity: 2 },
  { partName: 'ผ้าเบรก Wave 110i', stockMode: 'add', quantity: 1 },
  { partName: 'ผ้าเบรกจักรยาน', stockMode: 'add', quantity: 1 },
  { partName: 'ยางในจักรยาน', stockMode: 'add', quantity: 1 },
  { partName: 'ยางนอกจักรยาน', stockMode: 'add', quantity: 1 },
], { idFactory: () => `inferred-${inferredId++}` });
const categoryFor = (name: string) => inferredCategories.nextItems.find((item) => item.name === name)?.category;
assert.equal(categoryFor('น้ำมันเครื่อง 4T 0.8L'), 'มอเตอร์ไซค์ · น้ำมันเครื่อง');
assert.equal(categoryFor('ผ้าเบรก Wave 110i'), 'มอเตอร์ไซค์ · เบรก');
assert.equal(categoryFor('ผ้าเบรกจักรยาน'), 'จักรยาน · เบรก');
assert.equal(categoryFor('ยางในจักรยาน'), 'จักรยาน · ยางใน');
assert.equal(categoryFor('ยางนอกจักรยาน'), 'จักรยาน · ยางนอก');

const fractionalPrice = applyInventoryMutationOperations([
  { ...inventory[2], sellPrice: 0.5 },
], [{ partName: 'ยางในจักรยาน', autoPrice: 'fill_missing' }]);
assert.equal(fractionalPrice.nextItems.find((item) => item.id === 'bike-tube-1')?.sellPrice, 0.5,
  'fill-missing pricing must not treat a fractional nonzero price as empty');

const shortfall = applyInventoryMutationOperations(inventory, [
  { partName: 'BRK-W110', stockMode: 'deduct', quantity: 9 },
], { now: '2026-11-12T00:00:00.000Z' });
assert.equal(shortfall.nextItems.find((item) => item.id === 'brake-1')?.stock, 0);
assert.deepEqual(shortfall.changes[0].shortfall, { requested: 9, available: 5 });
assert.ok(shortfall.warnings.some((warning) => warning.includes('ตัด')));

const catalogDefaults = getShopInventoryDefaults('ยางในจักรยาน');
assert.equal(catalogDefaults.vehicleType, 'bicycle', 'e-bike/bicycle detection should select the correct local catalog');
assert.equal(catalogDefaults.sellPrice, 80);
assert.equal(catalogDefaults.category, 'จักรยาน · ยาง');
assert.ok(catalogDefaults.servicePrice === undefined || catalogDefaults.servicePrice >= catalogDefaults.sellPrice);

console.log('Inventory bot actions: batch validation, previewable changes, category/prices, conservative matching, legacy stock actions, and safe costs pass.');
