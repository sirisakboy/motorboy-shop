import assert from 'node:assert/strict';
import {
  defaultKnowledgeStore,
  rememberFicheDiagramItems,
  type KnowledgeStore,
} from '../src/lib/partsKnowledge';
import {
  relevantFicheKnowledge,
  shopDictionaryFactsForPrompt,
} from '../src/lib/shopKnowledgeBridge';

class MemoryStore implements KnowledgeStore {
  private value: string | null = null;
  get(): string | null { return this.value; }
  set(value: string): void { this.value = value; }
}

const slangFacts = shopDictionaryFactsForPrompt('โซ่ดัง');
assert.ok(slangFacts.includes('ชุดโซ่สเตอร์'), 'customer slang should resolve to the shop canonical part');
assert.ok(slangFacts.includes('ห้ามสรุปผิดเป็น'), 'slang anti-confusion rule should reach AI context');

const ambiguousFacts = shopDictionaryFactsForPrompt('ซีลรั่ว');
assert.ok(ambiguousFacts.includes('ต้องถามเพิ่ม'), 'ambiguous seal leak must ask for location');

assert.equal(shopDictionaryFactsForPrompt('เปิดหน้าตารางวาล์ว'), '', 'UI navigation commands must not receive dictionary context');

const store = new MemoryStore();
rememberFicheDiagramItems(
  store,
  { modelName: 'Wave 125i', year: '2018', pageName: 'Cylinder Head', pageNo: 3 },
  [{ name: 'โซ่ราวลิ้น', partNo: '14401-KYZ-900', marker: '7' }],
  1_800_000_000_000,
);
const ficheHits = relevantFicheKnowledge('โซ่ราวลิ้น', store);
assert.equal(ficheHits.length, 1, 'matching OEM part should be included in AI context');
assert.ok(ficheHits[0].names[0].includes('14401-KYZ-900'), 'OEM Part Number must be retained');
assert.ok(ficheHits[0].names[0].includes('Wave 125i'), 'OEM model provenance must be retained');
assert.ok(ficheHits[0].names[0].includes('ตำแหน่ง 7'), 'diagram marker provenance must be retained');

console.log('Hidden shop/OEM knowledge bridge tests passed.');
