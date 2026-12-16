import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  rememberFicheDiagramItems,
  type KnowledgeStore,
} from '../src/lib/partsKnowledge';
import { isShopPriceListPart, partMarketSearchQueries } from '../src/lib/partSearchDictionary';
import { biggoService } from '../src/services/biggoService';
import { shopPartsForSeed } from '../src/services/shopPriceList';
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

// Marketplace query translator: translate shop/OCR terms but keep fitment and size details.
assert.equal(
  biggoService.cleanPartSearchQuery('น้ำมันเครื่องฮอนด้า 0.8L'),
  'น้ำมันเครื่องมอเตอร์ไซค์ 4T 0.8L ฮอนด้า',
  'Thai-to-market translation should preserve brand and oil volume',
);
assert.equal(
  biggoService.cleanPartSearchQuery('แบตเตอรี่ลิเธียม 48V 12Ah'),
  'แบตเตอรี่ลิเธียม e-bike 48V 12Ah',
  'battery translation should preserve chemistry, voltage, and capacity',
);
assert.equal(
  biggoService.cleanPartSearchQuery('น้ำมันเครื่อง 2T 0.5L'),
  'น้ำมันออโต้ลูป 2T 0.5L มอเตอร์ไซค์',
  '2-stroke oil must not be translated as 4T engine oil',
);
assert.ok(biggoService.cleanPartSearchQuery('น้ำมันเกียร์ เทรน 1.0L')?.includes('เทรน'), 'an uncertain shop/OCR token should be preserved instead of guessed away');
assert.equal(
  biggoService.cleanPartSearchQuery('โซ่ธรรมดา (เส้น)'),
  'โซ่มอเตอร์ไซค์ แบบธรรมดา',
  'plain motorcycle chain must not collapse into a chain-and-sprocket kit',
);
assert.equal(
  biggoService.cleanPartSearchQuery('โซ่จักรยาน (เส้น)'),
  'โซ่จักรยาน bicycle chain',
  'bicycle chain must not translate to a motorcycle chain kit',
);
assert.equal(
  biggoService.cleanPartSearchQuery('ฮอลล์เซนเซอร์มอเตอร์ (Hall Sensor ชุด 3 ตัว)'),
  'ฮอลล์เซนเซอร์มอเตอร์จักรยานไฟฟ้า hall sensor 3 ตัว',
  'hall-sensor translation should retain the 3-piece count',
);
assert.equal(
  biggoService.cleanPartSearchQuery('ลูกปืนล้อ (ตลับ 6200-6304)'),
  'ลูกปืนล้อ wheel bearing 6200-6304 มอเตอร์ไซค์',
  'bearing sizes must remain part of the search phrase, not be mistaken for an OEM number',
);
assert.equal(biggoService.cleanPartSearchQuery('กรองอากาศมอเตอร์ไซค์'), 'ไส้กรองอากาศมอเตอร์ไซค์ air filter', 'air-filter aliases must not be discarded by the cleaner');
assert.equal(biggoService.cleanPartSearchQuery('กรองอากาศ Honda Wave 110i'), 'ไส้กรองอากาศมอเตอร์ไซค์ air filter Honda Wave 110i', 'air-filter translation should survive the word อากาศ and retain the bike model');
assert.equal(biggoService.cleanPartSearchQuery('ยางนอก IRC 2.25-17 Wave 110i'), 'ยางนอกมอเตอร์ไซค์ motorcycle tire IRC 2.25-17 Wave 110i', 'motorcycle model context should disambiguate a generic outer-tire alias');
assert.equal(biggoService.cleanPartSearchQuery('ยางนอก bicycle 26'), 'ยางนอกจักรยาน bicycle tire 26', 'bicycle context should disambiguate a generic outer-tire alias');
assert.equal(biggoService.cleanPartSearchQuery('ยางนอก e-bike 20x4'), 'ยางนอกจักรยานไฟฟ้า e-bike tire 20x4', 'e-bike context should disambiguate a generic outer-tire alias');
assert.equal(partMarketSearchQueries('electric bike tire 26 inch')[0], 'ยางนอกจักรยานไฟฟ้า e-bike tire 26 inch', 'English electric-bike context should not resolve to a bicycle tire');
assert.equal(partMarketSearchQueries('electric bicycle inner tube 26 inch')[0], 'ยางในจักรยานไฟฟ้า e-bike inner tube 26 inch', 'electric-bicycle context must beat the bicycle inner-tube alias');
assert.equal(partMarketSearchQueries('electric bike tube 26 inch')[0], 'ยางในจักรยานไฟฟ้า e-bike inner tube 26 inch', 'a contextual English tube query should map to an e-bike inner tube');
assert.equal(partMarketSearchQueries('bike tube 26 inch')[0], 'ยางในจักรยาน bicycle inner tube 26 inch', 'bike tube should map to a bicycle inner tube rather than the broad tire synonym');
assert.equal(partMarketSearchQueries('motorbike tube 17 inch')[0], 'ยางในมอเตอร์ไซค์ motorcycle inner tube 17 inch', 'motorbike tube should map to a motorcycle inner tube');
assert.equal(partMarketSearchQueries('electric bike tire lever')[0], 'ที่งัดยาง tire lever จักรยานไฟฟ้า e-bike', 'a specific e-bike tire-lever query must not be treated as an outer tire');
assert.equal(partMarketSearchQueries('bicycle tire lever')[0], 'ที่งัดยาง tire lever จักรยาน', 'a specific bicycle tire-lever query must not be treated as an outer tire');
assert.equal(partMarketSearchQueries('tire 10 inch motorcycle')[0], 'ยางนอกมอเตอร์ไซค์ motorcycle tire 10 inch', 'vehicle context after the part name should disambiguate tire searches');
assert.equal(partMarketSearchQueries('motorbike tire 90/90-17')[0], 'ยางนอกมอเตอร์ไซค์ motorcycle tire 90/90-17', 'motorcycle tire sizing with a slash must be preserved');
assert.deepEqual(partMarketSearchQueries('electric bike tire and tube 26 inch'), [
  'ยางนอกจักรยานไฟฟ้า e-bike tire 26 inch',
  'ยางในจักรยานไฟฟ้า e-bike inner tube 26 inch',
], 'a query requesting both tire and tube should produce separate contextual candidates');
assert.deepEqual(partMarketSearchQueries('tire 26 inch'), ['tire 26 inch'], 'an unqualified English tire query must remain unambiguous');
assert.deepEqual(partMarketSearchQueries('tube 26 inch'), ['tube 26 inch'], 'an unqualified English tube query must not inherit tire synonyms');
assert.deepEqual(partMarketSearchQueries('inner tube 26 inch'), ['inner tube 26 inch'], 'an unqualified inner-tube query must remain unambiguous');
assert.deepEqual(partMarketSearchQueries('ช่วยค้นหา tire 90/90-17'), ['tire 90/90-17'], 'clean unqualified tire queries without destroying slash-separated sizing');
assert.equal(biggoService.cleanPartSearchQuery('ยางนอก'), 'ยางนอก', 'an unqualified tire query must not expand into the ambiguous phrase tire/tube');
assert.equal(biggoService.cleanPartSearchQuery('ด้ายเบรกหน้า/หลัก (เส้น)'), 'สายเบรกมอเตอร์ไซค์ brake cable หน้า หลัง', 'the noisy front/rear brake-cable seed should normalize to both sides');
assert.equal(biggoService.cleanPartSearchQuery('ฟิล์มกระจกมอเตอร์ไซค์ (ข้าง)'), 'ฟิล์มกันฝ้ากันน้ำติดกระจกมองข้างมอเตอร์ไซค์ motorcycle anti-fog mirror film ต่อข้าง', 'mirror-film terms must not be mislabeled as motorcycle electrical parts');
assert.equal(biggoService.cleanPartSearchQuery('ยางนอกขอบ 17 (เส้น)'), 'ยางนอกมอเตอร์ไซค์ motorcycle tire 17 นิ้ว', 'motorcycle rim size must remain in the market query');
assert.ok(biggoService.cleanPartSearchQuery('ดิสก์เบรก (โฟโค 160/180มม.)')?.includes('160/180มม'), 'bicycle rotor diameters should remain in the query');
assert.ok(biggoService.cleanPartSearchQuery('ลูกปืนดุมมอเตอร์ (6000/6200/6201 ซีลกันน้ำ) (ลูก)')?.includes('6000/6200/6201 ซีลกันน้ำ'), 'hub-bearing sizes and waterproof seals should remain in the query');
assert.ok(biggoService.cleanPartSearchQuery('คอนเนกเตอร์/ปลั๊กกันน้ำ (XT60, หัวจั๊ก 3 ขา) (ชุด)')?.includes('3 ขา'), 'connector pin count should remain in the query');
assert.equal(biggoService.cleanPartSearchQuery('ฟิวส์เมน + กล่องฟิวส์ (30-40A) (ชุด)'), 'ฟิวส์เมนจักรยานไฟฟ้า e-bike main fuse 30-40A', 'fuse-current range should remain intact');
assert.ok(biggoService.cleanPartSearchQuery('DC-DC Converter 48V ลง 12V (ไฟหน้า/แตร/ไฟเลี้ยว)')?.includes('48V to 12V'), 'DC-DC conversion direction should remain explicit');
assert.equal(biggoService.cleanPartSearchQuery('สวัสดี ช่วยด้วย'), null, 'dictionary lookup must not turn general conversation into a part query');
assert.equal(biggoService.cleanPartSearchQuery('CUT-OFF'), null, 'a generic hyphenated word must not be mistaken for an OEM part number');
assert.equal(biggoService.cleanPartSearchQuery('สวิตช์ตัดไฟเบรก (Brake Cut-off)'), 'สวิตช์ตัดไฟเบรกจักรยานไฟฟ้า e-bike brake lever cut-off switch', 'Brake Cut-off should translate as a part term rather than an OEM code');
assert.equal(biggoService.cleanPartSearchQuery('06455-KWB-601'), '06455-KWB-601', 'a genuine OEM code should remain unchanged');
const seededParts = shopPartsForSeed().map((part) => `${part.name}${part.unit ? ` (${part.unit})` : ''}`);
assert.equal(seededParts.length, 88, 'the starter parts seed count remains known');
assert.ok(seededParts.every((name) => isShopPriceListPart(name) && partMarketSearchQueries(name).length > 0), 'every starter-seed part should yield at least one translated/direct market query');
const batterySearchUrl = new URL(biggoService.getSearchUrl('แบตเตอรี่ลิเธียม 48V 12Ah'));
assert.equal(batterySearchUrl.searchParams.get('q'), 'แบตเตอรี่ลิเธียม e-bike 48V 12Ah', 'the translated term should feed the actual BigGo text-search link');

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
