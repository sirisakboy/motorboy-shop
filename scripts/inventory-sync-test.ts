import {
  INVENTORY_TOMBSTONES_STORAGE_KEY,
  MAX_CLOUD_INVENTORY_ITEMS,
  inventorySyncHash,
  loadInventoryTombstones,
  mergeCloudInventory,
  normalizeCloudInventoryItem,
  recordInventoryTombstone,
  saveInventoryTombstones,
} from '../src/lib/inventorySync';
import type { InventoryItem } from '../src/types';

let passed = 0;
const failures: string[] = [];
function check(name: string, condition: boolean, detail = '') {
  if (condition) passed += 1;
  else failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
}

const earlier = '2026-11-01T00:00:00.000Z';
const later = '2026-11-02T00:00:00.000Z';
const localItem: InventoryItem = {
  id: 'brake-pad',
  name: 'ผ้าเบรกหน้า',
  partNo: 'BP-01',
  category: 'เบรก',
  stock: 4,
  minThreshold: 2,
  costPrice: 120,
  sellPrice: 190,
  servicePrice: 260,
  updatedAt: later,
  imageDataUrl: 'data:image/webp;base64,LOCAL_ONLY',
};
const olderRemote: InventoryItem = { ...localItem, stock: 9, updatedAt: earlier, imageDataUrl: undefined };

const normalized = normalizeCloudInventoryItem(localItem);
check('normalizer: allowlists inventory fields, preserves service-inclusive price, and removes local image data',
  Boolean(normalized) && !('imageDataUrl' in (normalized || {})) && normalized?.stock === 4 && normalized?.servicePrice === 260);
const legacyItem = normalizeCloudInventoryItem({ ...localItem, servicePrice: undefined });
check('normalizer: legacy inventory without service price remains valid and does not invent one',
  Boolean(legacyItem) && legacyItem?.servicePrice === undefined);
const changedServicePrice = normalizeCloudInventoryItem({ ...localItem, servicePrice: 280 });
check('sync hash: changing service-inclusive price marks inventory as changed',
  Boolean(changedServicePrice) && inventorySyncHash([normalized!], []) !== inventorySyncHash([changedServicePrice!], []));
check('normalizer: rejects invalid rows', normalizeCloudInventoryItem({ id: '', name: 'missing ID' }) === null);
const verifiedItem = normalizeCloudInventoryItem({
  ...localItem,
  costPriceKnown: true,
  costSource: 'purchase_invoice',
  costReference: 'receipt-2026-11',
  compatibleModels: ['Wave 110i', ' Wave 110i ', 'Click 125', ''],
});
check('normalizer: preserves verified-cost evidence and deduplicates confirmed vehicle fitment',
  verifiedItem?.costPriceKnown === true
    && verifiedItem.costSource === 'purchase_invoice'
    && verifiedItem.costReference === 'receipt-2026-11'
    && JSON.stringify(verifiedItem.compatibleModels) === JSON.stringify(['Wave 110i', 'Click 125']));
const incompleteCostItem = normalizeCloudInventoryItem({
  ...localItem,
  costPriceKnown: true,
  costSource: 'purchase_invoice',
  costReference: '   ',
});
check('normalizer: incomplete cost evidence cannot be marked or synced as verified',
  incompleteCostItem?.costPriceKnown === false && incompleteCostItem.costSource === undefined && incompleteCostItem.costReference === undefined);
const unknownCostItem = normalizeCloudInventoryItem({ ...localItem, costPriceKnown: false });
check('normalizer/hash: unknown cost remains explicitly unknown and metadata participates in sync hash',
  unknownCostItem?.costPriceKnown === false && verifiedItem !== null
    && inventorySyncHash([verifiedItem!], []) !== inventorySyncHash([unknownCostItem!], []));
check('limits: inventory cap is explicit and bounded', MAX_CLOUD_INVENTORY_ITEMS === 5_000);

const newerLocalMerge = mergeCloudInventory([localItem], [], [olderRemote], [], later);
check('merge: newer local stock edit wins over an older cloud value', newerLocalMerge.items[0]?.stock === 4);
check('merge: local part photo survives while shared item fields merge', newerLocalMerge.items[0]?.imageDataUrl === localItem.imageDataUrl);
check('merge: resolved cloud item has its source update timestamp', newerLocalMerge.items[0]?.updatedAt === later);

const remoteWins = mergeCloudInventory(
  [{ ...localItem, stock: 7, updatedAt: earlier, imageDataUrl: localItem.imageDataUrl }],
  [],
  [{ ...localItem, stock: 11, updatedAt: later, imageDataUrl: undefined }],
  [],
  later,
);
check('merge: newer remote edit wins and is copied to local state', remoteWins.items[0]?.stock === 11);
check('merge: remote winner does not erase the local-only photo', remoteWins.items[0]?.imageDataUrl === localItem.imageDataUrl);

const deletedTie = mergeCloudInventory(
  [{ ...localItem, updatedAt: later }],
  [],
  [],
  [{ id: localItem.id, deletedAt: later }],
  later,
);
check('merge: deletion wins an exact timestamp tie', deletedTie.items.length === 0 && deletedTie.tombstones[0]?.id === localItem.id);

const staleOfflineEdit = mergeCloudInventory(
  [{ ...localItem, stock: 2, updatedAt: earlier }],
  [],
  [],
  [{ id: localItem.id, deletedAt: later }],
  later,
);
check('merge: cloud tombstone prevents a stale offline device from resurrecting a deleted part',
  staleOfflineEdit.items.length === 0 && staleOfflineEdit.tombstones.length === 1);

const recreatedWithNewerWrite = mergeCloudInventory(
  [{ ...localItem, stock: 12, updatedAt: later }],
  [],
  [],
  [{ id: localItem.id, deletedAt: earlier }],
  later,
);
check('merge: an intentional newer re-add can supersede an older tombstone',
  recreatedWithNewerWrite.items[0]?.stock === 12 && recreatedWithNewerWrite.tombstones.length === 0);

const sameTimeA = { ...localItem, stock: 6, updatedAt: later };
const sameTimeB = { ...localItem, stock: 8, updatedAt: later };
const tieA = mergeCloudInventory([sameTimeA], [], [sameTimeB], [], later);
const tieB = mergeCloudInventory([sameTimeB], [], [sameTimeA], [], later);
check('merge: same-time concurrent edits converge deterministically on every device',
  inventorySyncHash(tieA.items, tieA.tombstones) === inventorySyncHash(tieB.items, tieB.tombstones));

const unicodeTieA = { ...localItem, name: '\uE000', updatedAt: later };
const unicodeTieB = { ...localItem, name: '😀', updatedAt: later };
const normalizedTieA = normalizeCloudInventoryItem(unicodeTieA)!;
const normalizedTieB = normalizeCloudInventoryItem(unicodeTieB)!;
const expectedBinaryWinner = Buffer.compare(
  Buffer.from(JSON.stringify(normalizedTieA), 'utf8'),
  Buffer.from(JSON.stringify(normalizedTieB), 'utf8'),
) > 0 ? unicodeTieA.name : unicodeTieB.name;
const unicodeMergeAB = mergeCloudInventory([unicodeTieA], [], [unicodeTieB], [], later);
const unicodeMergeBA = mergeCloudInventory([unicodeTieB], [], [unicodeTieA], [], later);
check('merge: same-time Unicode tie-break matches SQLite BINARY and converges for non-ASCII names',
  unicodeMergeAB.items[0]?.name === expectedBinaryWinner && unicodeMergeBA.items[0]?.name === expectedBinaryWinner);

const globals = globalThis as any;
const previousStorage = globals.localStorage;
const values = new Map<string, string>();
globals.localStorage = {
  getItem: (key: string) => values.get(key) ?? null,
  setItem: (key: string, value: string) => { values.set(key, String(value)); },
  removeItem: (key: string) => { values.delete(key); },
};
try {
  saveInventoryTombstones([{ id: 'gone-1', deletedAt: later }, { id: 'gone-1', deletedAt: earlier }]);
  check('tombstones: persist one newest deletion per ID', loadInventoryTombstones().length === 1 && loadInventoryTombstones()[0]?.deletedAt === later);
  recordInventoryTombstone('gone-2', later);
  check('tombstones: delete handler records a local tombstone for cloud sync',
    loadInventoryTombstones().some((item) => item.id === 'gone-2'));
  check('tombstones: use a dedicated local key', values.has(INVENTORY_TOMBSTONES_STORAGE_KEY));
} finally {
  if (typeof previousStorage === 'undefined') delete globals.localStorage;
  else globals.localStorage = previousStorage;
}

console.log(`\n📦 Inventory cloud-sync logic: ${passed} passed, ${failures.length} failed\n`);
for (const failure of failures) console.log(`  ❌ ${failure}`);
if (failures.length) process.exit(1);
