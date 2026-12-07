import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  rememberFicheDiagramItems,
  type KnowledgeStore,
} from '../src/lib/partsKnowledge';
import {
  ficheFactsForPrompt,
  fichePartSearchAliases,
  groundedShopPartsAnswer,
  relevantFicheKnowledge,
  shopDictionaryFactsForPrompt,
  shopPartSearchAliases,
  shopPartSearchBlocked,
} from '../src/lib/shopKnowledgeBridge';

class MemoryStore implements KnowledgeStore {
  private value: string | null = null;
  get(): string | null { return this.value; }
  set(value: string): void { this.value = value; }
}

const chatUi = readFileSync(new URL('../src/components/chat/AIChatAnalyzer.tsx', import.meta.url), 'utf-8');
assert.ok(!chatUi.includes('ShopDictionaryPanel'), 'dictionary panel must not be rendered in chat UI');
assert.ok(!chatUi.includes('เปิดแผงศัพท์ร้าน'), 'dictionary entry point must remain hidden');

const slangFacts = shopDictionaryFactsForPrompt('โซ่ดัง');
assert.ok(slangFacts.includes('ชุดโซ่สเตอร์'), 'customer slang should resolve to the shop canonical part');
assert.ok(slangFacts.includes('ห้ามสรุปผิดเป็น'), 'slang anti-confusion rule should reach AI context');
assert.ok(!slangFacts.includes('คำมาตรฐานร้าน: โซ่ ('), 'slang mapping must not collapse to a generic single chain');

const unsafeTwoStrokeValve = groundedShopPartsAnswer('วาล์วยัน 2T');
assert.ok(unsafeTwoStrokeValve?.includes('ห้าม AI เสนออะไหล่จากการอนุมานนี้'), 'offline resolver must enforce engine-specific prohibitions');
assert.ok(!unsafeTwoStrokeValve?.includes('ชื่ออะไหล่มาตรฐาน: วาล์วไอดี'), 'blocked 2T valve inference must not expose a part recommendation');
assert.deepEqual(shopPartSearchAliases('วาล์วยัน 2T'), [], 'blocked engine terms must not trigger market searches');
assert.equal(shopPartSearchBlocked('วาล์วยัน 2T'), true, 'engine rule violations must be detected before BigGo lookup');
assert.equal(shopPartSearchBlocked('ตัวกรองไอ'), false, 'unknown dictionary terms must still be allowed to search the catalog');
assert.equal(ficheFactsForPrompt('วาล์วยัน 2T', [{ source: 'fiche', q: 'วาล์วไอดี', names: ['วาล์วไอดี (14711-KYZ-900)'], ts: 1 }]), '', 'blocked engine terms must not attach incompatible OEM records');

const ambiguousFacts = shopDictionaryFactsForPrompt('ซีลรั่ว');
assert.ok(ambiguousFacts.includes('ต้องถามเพิ่ม'), 'ambiguous seal leak must ask for location');

assert.equal(shopDictionaryFactsForPrompt('เปิดหน้าตารางวาล์ว'), '', 'UI navigation commands must not receive dictionary context');

const store = new MemoryStore();
rememberFicheDiagramItems(
  store,
  { modelName: 'Wave 125i', year: '2018', pageName: 'Cylinder Head', pageNo: 3 },
  [{ name: 'โซ่ขับ', partNo: '40540-KYZ-900', marker: '7' }],
  1_800_000_000_000,
);
const ficheHits = relevantFicheKnowledge('โซ่ดัง', store);
assert.equal(ficheHits.length, 1, 'shop slang should resolve to a matching OEM part name');
const ficheFacts = ficheFactsForPrompt('โซ่ดัง', ficheHits);
assert.ok(ficheFacts.includes('OEM Fiche'), 'matched fiche evidence should be formatted for AI context');
assert.ok(ficheFacts.includes('โซ่ขับ'), 'shop slang should link to the OEM fiche part name');
const ficheSearch = fichePartSearchAliases('โซ่ดัง Wave 125i 2018', store);
assert.deepEqual(fichePartSearchAliases('โซ่ดัง', store), [], 'OEM Part Number must not be selected without model and year');
assert.ok(ficheSearch.includes('โซ่ขับ'), 'OEM official part name should be available to BigGo search');
assert.ok(ficheSearch.includes('40540-KYZ-900'), 'OEM Part Number should be available to BigGo search');
assert.ok(ficheSearch[0].includes('40540-KYZ-900'), 'BigGo primary query should combine OEM name and Part Number');

const ambiguousStore = new MemoryStore();
rememberFicheDiagramItems(
  ambiguousStore,
  { modelName: 'Wave 125i', year: '2018', pageName: 'Drive Chain', pageNo: 4 },
  [
    { name: 'โซ่ขับ', partNo: '40540-KYZ-900', marker: '1' },
    { name: 'ชุดโซ่สเตอร์', partNo: '06401-KYZ-900', marker: '2' },
  ],
);
assert.deepEqual(fichePartSearchAliases('โซ่ดัง Wave 125i 2018', ambiguousStore), [], 'multiple OEM Part Numbers must not be auto-selected for catalog search');
const offlineAnswer = groundedShopPartsAnswer('โซ่ดัง', ficheHits);
assert.ok(offlineAnswer?.includes('40540-KYZ-900'), 'offline AI answer should include the matching OEM Part Number');
assert.ok(offlineAnswer?.includes('Wave 125i'), 'offline AI answer should preserve OEM model context');
assert.ok(ficheHits[0].names[0].includes('40540-KYZ-900'), 'OEM Part Number must be retained');
assert.ok(ficheHits[0].names[0].includes('Wave 125i'), 'OEM model provenance must be retained');
assert.ok(ficheHits[0].names[0].includes('ตำแหน่ง 7'), 'diagram marker provenance must be retained');

console.log('Hidden shop/OEM knowledge bridge tests passed.');
