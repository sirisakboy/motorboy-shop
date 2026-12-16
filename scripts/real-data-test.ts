import assert from 'node:assert/strict';

class TestStorage {
  private values = new Map<string, string>();
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, String(value)); }
  removeItem(key: string) { this.values.delete(key); }
  clear() { this.values.clear(); }
}

(globalThis as any).localStorage = new TestStorage();
const storage = (globalThis as any).localStorage as TestStorage;
const { AIMemoryService, removeLegacyAIMemorySamples } = await import('../src/services/aiMemoryService');
const { MEMORY_LOCAL_STORAGE_KEY } = await import('../src/services/memoryAdapters');

const legacySample = {
  id: 'mem-1',
  category: 'shop_rule',
  title: 'นโยบายน้ำมันเครื่องร้านบอย อะไหล่ยนต์',
  content: 'น้ำมันเครื่อง 4 จังหวะของร้าน แนะนำเกรด 10W-30 หรือ 10W-40 กึ่งสังเคราะห์/สังเคราะห์แท้ บริการเปลี่ยนถ่ายฟรีค่าแรงเมื่อซื้อน้ำมันที่ร้าน',
  tags: ['น้ำมันเครื่อง', '4T', 'ฟรีค่าแรง'],
  source: 'owner_taught',
  createdAt: '2026-01-01T00:00:00.000Z',
  confidence: 1,
  syncedToGoogleDrive: false,
};
const shopEditedSample = {
  ...legacySample,
  content: `${legacySample.content} — แก้โดยร้านจริง`,
  updatedAt: '2026-02-01T00:00:00.000Z',
};

storage.setItem(MEMORY_LOCAL_STORAGE_KEY, JSON.stringify([legacySample, shopEditedSample]));
const migrated = new AIMemoryService();
assert.deepEqual(migrated.getMemories().map((memory) => memory.content), [shopEditedSample.content],
  'remove an untouched fabricated starter record but preserve the same record after a shop edit');
assert.deepEqual(JSON.parse(storage.getItem(MEMORY_LOCAL_STORAGE_KEY) || '[]').map((memory: any) => memory.content), [shopEditedSample.content],
  'persist the safe migration locally');

const migration = removeLegacyAIMemorySamples([legacySample, shopEditedSample]);
assert.equal(migration.removed, 1);
assert.equal(migration.values.length, 1);

storage.removeItem(MEMORY_LOCAL_STORAGE_KEY);
const freshShop = new AIMemoryService();
assert.deepEqual(freshShop.getMemories(), [], 'a new shop starts with no fabricated policy, repair, price, or customer memories');

const mainSource = await import('node:fs').then(({ readFileSync }) => readFileSync('src/main.tsx', 'utf8'));
assert.match(mainSource, /import\.meta\.env\.DEV\s*&&[^;]*mascot-wardrobe/s,
  'wardrobe candidate preview must be developer-only');
assert.match(mainSource, /import\.meta\.env\.DEV\s*&&[^;]*mascot-demo/s,
  'fake mascot state/statistics must be developer-only');

console.log('Real-data boundaries: empty new-shop memory, safe legacy sample cleanup, edited record preservation, and dev-only previews — PASS');
