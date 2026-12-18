/**
 * ชุดทดสอบ "การรองรับจักรยานไฟฟ้า/รถไฟฟ้า (E-Bike) รุ่นทั่วไป 350W" — รันออฟไลน์ 100%
 *
 * ทำไมต้องมีไฟล์นี้แยก: ร้านซ่อมทั้งรถน้ำมันและรถไฟฟ้า แต่ความรู้เดิมในแอปเป็นเครื่องยนต์สันดาปล้วน
 * ความเสี่ยงจริงคือ "ตอบผิดโลก" — เช่นเคสรถไฟฟ้าได้คำแนะนำตั้งวาล์ว หรือบิลเสนอหัวเทียนให้รถที่ไม่มีเครื่องยนต์
 * ชุดนี้จึงล็อกพฤติกรรมไว้ 3 ชั้น: (1) ตรวจจับรถ EV (2) ข้อมูล/ราคา/ค่าแรง/เครื่องมือเป็นของ EV จริง
 * (3) ไม่มีสเปกเครื่องยนต์สันดาปหลุดเข้าไปในงาน EV และงานรถน้ำมันต้องไม่พัง
 *
 * รัน: npm run test:ev
 */
import fs from 'fs';
import path from 'path';
import {
  EV_BIKE_DATABASE,
  EV_QUICK_SYMPTOMS,
  EV_SAFETY_RULES,
  buildEvSpecText,
  findEvBikeSpec,
  isEvBikeQuery,
} from '../src/data/evBikeDatabase.ts';
import { answerOfflineIsan } from '../src/lib/offlineIsanAi.ts';
import {
  EV_AI_RULES,
  EV_DIAGNOSTIC_FLOWS,
  EV_ERROR_CODES,
  EV_MAINTENANCE_SCHEDULE,
  EV_WIRING_COLORS,
  EV_WIRING_WARNING,
  EV_ERROR_CODE_WARNING,
  buildEvFallbackAnswer,
  buildEvPromptBlock,
  pickEvDiagnosticFlow,
} from '../src/data/evBikeManual.ts';
import { detectShopVehicle, matchShopEntries, SHOP_PRICE_LIST, shopPartsForSeed } from '../src/services/shopPriceList.ts';
import { LABOR_CATALOG, findLaborMatches, normLabor } from '../src/services/laborCatalog.ts';
import { createAutoBill, checkLaborCatalogCoverage } from '../src/services/autoBillService.ts';
import { getSuggestedTools, getJobPrecautions } from '../src/services/toolSuggestionEngine.ts';
import { POPULAR_PARTS_CATALOG } from '../src/services/biggoService.ts';
import { BASELINE_CENTRAL_KNOWLEDGE } from '../src/lib/centralKnowledgeService.ts';
import { VALID_OPEN_TOOLS } from '../src/services/garageActionEngine.ts';

let pass = 0;
const failures: string[] = [];
function check(name: string, cond: boolean, detail = '') {
  if (cond) pass++;
  else failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
}
function eq(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) pass++;
  else failures.push(`${name}\n     actual:   ${a}\n     expected: ${e}`);
}
function src(file: string): string {
  return fs.readFileSync(path.join(process.cwd(), file), 'utf-8');
}

// คำที่ถ้าโผล่ในงาน EV แปลว่าระบบเอาความรู้เครื่องยนต์สันดาปมาตอบ (ผิดโลก)
const COMBUSTION_MARKERS = ['หัวเทียน', 'ระยะห่างวาล์ว', 'น้ำมันเครื่อง', 'สายพาน CVT', 'กำลังอัด', 'ปั๊มติ๊ก', 'ไส้กรองอากาศ'];
const hasCombustion = (text: string) => COMBUSTION_MARKERS.filter((m) => text.includes(m));
// ชิ้นส่วนที่มีเฉพาะรถไฟฟ้า — ถ้าโผล่ในบิลรถน้ำมันแปลว่ากฎ EV รั่วข้ามโลก
const EV_MARKERS = ['คอนโทรลเลอร์', 'มอเตอร์ฮับ', 'แบตลิเธียม', 'สวิตช์ตัดไฟเบรก', 'ฮอลล์เซนเซอร์', 'แหวนกันหมุน', 'BMS'];
const hasEvMarker = (text: string) => EV_MARKERS.filter((m) => text.toLowerCase().includes(m.toLowerCase()));

// ---------- 1. ตรวจจับว่าเป็นงานรถไฟฟ้า ----------
{
  eq('จับ EV: ประโยคที่ลูกพี่ใช้จริง', detectShopVehicle('จักรยานไฟฟ้า รุ่นทั่วไป 350 วัต'), 'ebike');
  eq('จับ EV: 350W ตัวพิมพ์ใหญ่/เว้นวรรค', detectShopVehicle('จักรยานไฟฟ้า 350 W'), 'ebike');
  eq('จับ EV: 48V เฉยๆ', detectShopVehicle('รถไฟฟ้า 48V'), 'ebike');
  eq('จับ EV: คำเฉพาะชิ้นส่วน (คอนโทรลเลอร์)', detectShopVehicle('กล่องคอนโทรลเลอร์ไหม้'), 'ebike');
  eq('จับ EV: คำเฉพาะชิ้นส่วน (มือเร่ง)', detectShopVehicle('มือเร่งค้าง รถพุ่งเอง'), 'ebike');
  eq('จับ EV: คำเฉพาะชิ้นส่วน (ฮอลล์เซนเซอร์)', detectShopVehicle('ฮอลล์เซนเซอร์มอเตอร์เสีย'), 'ebike');
  eq('จับ EV: สกู๊ตเตอร์ไฟฟ้า 60V', detectShopVehicle('สกู๊ตเตอร์ไฟฟ้า 60V วิ่งสะดุด'), 'ebike');
  check('isEvBikeQuery: จับข้อความรวมรุ่น+อาการ', isEvBikeQuery('จักรยานไฟฟ้า 350W แบตเสื่อม'));
  check('isEvBikeQuery: ข้อความรถน้ำมันต้องไม่โดนจับเป็น EV', !isEvBikeQuery('Honda Wave 110i วาล์วดัง ควันขาว'));
  check('isEvBikeQuery: ข้อความว่างต้องไม่จับมั่ว', !isEvBikeQuery('') && !isEvBikeQuery('   '));
}
{
  // กัน regression: เดิม "จักรยานไฟฟ้า" โดนจับเป็น bicycle เพราะเช็คคำ 'จักรยาน' ก่อน
  eq('จักรยานธรรมดาต้องยังเป็น bicycle', detectShopVehicle('จักรยานยางรั่ว'), 'bicycle');
  eq('จักรยานโซ่หย่อนต้องยังเป็น bicycle', detectShopVehicle('จักรยานโซ่หย่อน ตั้งเกียร์'), 'bicycle');
  eq('มอเตอร์สตาร์ท (ไดสตาร์ทมอไซค์) ต้องไม่โดนจับเป็น EV', detectShopVehicle('มอเตอร์สตาร์ทไม่หมุน'), 'motorcycle');
  eq('รถน้ำมันปกติต้องยังเป็น motorcycle', detectShopVehicle('Wave 110i เบรกไม่อยู่'), 'motorcycle');
}

// ---------- 2. ฐานความรู้ EV ต้องครบและไม่มีช่องว่าง ----------
{
  const ids = EV_BIKE_DATABASE.map((s) => s.id);
  eq('id คลาสรถ EV ไม่ซ้ำกัน', new Set(ids).size, ids.length);
  check('มีคลาส 350W 48V (รุ่นที่ร้านเจอบ่อยสุด)', ids.includes('ev-350w-48v'));
  const bad = EV_BIKE_DATABASE.filter(
    (s) =>
      !s.className || !s.motor || !s.voltage || !s.battery.length || !s.controller ||
      !s.charger || !s.throttle || !s.brakeSystem || !s.tireSize || !s.performance ||
      !s.torqueSpecs.length || !s.commonIssues.length || !s.keywords.length,
  ).map((s) => s.id);
  eq('ทุกคลาสต้องเติมข้อมูลครบทุกฟิลด์ (ห้ามปล่อยว่าง)', bad, []);

  for (const s of EV_BIKE_DATABASE) {
    const text = buildEvSpecText(s);
    check(`สเปก ${s.id}: ไม่มี undefined/null`, !/undefined|null/.test(text));
    check(`สเปก ${s.id}: ไม่มีบรรทัดที่จบด้วย ":" หรือ "-" เปล่าๆ`, !/[:\-]\s*$/m.test(text));
    check(`สเปก ${s.id}: ระบุชัดว่าห้ามใช้สเปกเครื่องยนต์สันดาป`, text.includes('ห้ามใช้สเปกเครื่องยนต์สันดาป'));
    // บรรทัดสุดท้ายของสเปกคือ "ห้ามใช้สเปกเครื่องยนต์สันดาป..." ซึ่งต้องเอ่ยคำเหล่านั้นเพื่อห้าม — ตัดออกก่อนสแกน
    const specOnly = text.split('\n').filter((l) => !l.startsWith('- ห้ามใช้สเปกเครื่องยนต์สันดาป')).join('\n');
    check(`สเปก ${s.id}: ไม่มีคำเครื่องยนต์สันดาปหลุดเข้ามา`, hasCombustion(specOnly).length === 0, hasCombustion(specOnly).join(','));
  }

  eq('จับคลาสจากข้อความ: 350W 48V', findEvBikeSpec('จักรยานไฟฟ้า 350W 48V')?.id, 'ev-350w-48v');
  eq('จับคลาสจากข้อความ: 36V', findEvBikeSpec('จักรยานไฟฟ้า 36V มอเตอร์หน้า')?.id, 'ev-350w-36v');
  eq('ข้อความที่ไม่ใช่ EV ต้องคืน null (ห้ามเดา)', findEvBikeSpec('Honda Wave 110i'), null);
}
{
  eq('ลำดับวินิจฉัยมี 6 อาการหลัก', EV_DIAGNOSTIC_FLOWS.length, 6);
  const badFlow = EV_DIAGNOSTIC_FLOWS.filter(
    (f) => !f.symptom || f.steps.length < 4 || !f.likelyCauses.length || !f.safety || !f.relatedParts?.length,
  ).map((f) => f.id);
  eq('ทุกลำดับวินิจฉัยต้องมีขั้น+สาเหตุ+ความปลอดภัย+อะไหล่ที่เกี่ยวข้อง', badFlow, []);
  // ช่อง "แนะนำอะไหล่" ต้องเป็นชื่อชิ้น ไม่ใช่สาเหตุ (เคยใส่ likelyCauses ผิดช่อง ทำให้ tag RECOMMENDED_PARTS เพี้ยน)
  const causeWords = ['ค้าง', 'เสีย', 'เสื่อม', 'หลวม', 'ไม่สมดุล', 'ฝืด', 'แตก'];
  const wrongParts = EV_DIAGNOSTIC_FLOWS.flatMap((f) => f.relatedParts).filter((n) => causeWords.some((w) => n.endsWith(w)));
  eq('relatedParts ต้องเป็นชื่ออะไหล่ ไม่ใช่อาการ/สาเหตุ', wrongParts, []);
  eq('จับอาการ: มือเร่งค้าง (อันตรายสุด)', pickEvDiagnosticFlow('รถพุ่งเอง มือเร่งค้าง')?.id, 'ev-throttle-runaway');
  eq('จับอาการ: ชาร์จไม่เข้า', pickEvDiagnosticFlow('ชาร์จไม่เข้า ไฟเขียวตลอด')?.id, 'ev-no-charge');
  eq('จับอาการ: ไฟติดแต่ไม่วิ่ง', pickEvDiagnosticFlow('ไฟหน้าปัดติดแต่บิดไม่ไป')?.id, 'ev-power-no-drive');
  eq('จับอาการ: วิ่งสะดุด', pickEvDiagnosticFlow('วิ่งสะดุด ตัดไฟเป็นช่วง')?.id, 'ev-intermittent');
  eq('จับอาการ: แรงตก', pickEvDiagnosticFlow('แรงตก วิ่งไม่ไกล ขึ้นเนินไม่ไหว')?.id, 'ev-weak-short-range');
  eq('จับอาการ: มอเตอร์ดัง', pickEvDiagnosticFlow('มอเตอร์มีเสียงดัง สั่น ร้อน')?.id, 'ev-motor-noise');
  eq('อาการที่ไม่ใช่ EV ต้องคืน null', pickEvDiagnosticFlow('วาล์วดัง ควันขาว'), null);
  // สำเนียงอีสาน (ร้านเปิดโหมดอีสานได้) ต้องจับอาการได้เหมือนภาษากลาง
  eq('อีสาน: วิ่งบ่ไกล = แรงตก/ระยะสั้น', pickEvDiagnosticFlow('อีไบค์แบตเสื่อม วิ่งบ่ไกล')?.id, 'ev-weak-short-range');
  eq('อีสาน: ชาร์จบ่เข้า = ชาร์จไม่เข้า', pickEvDiagnosticFlow('จักรยานไฟฟ้า ชาร์จบ่เข้า')?.id, 'ev-no-charge');
  eq('อีสาน: ไฟติดแต่บิดบ่ไป = ไฟติดแต่ไม่วิ่ง', pickEvDiagnosticFlow('ไฟติดแต่บิดบ่ไป')?.id, 'ev-power-no-drive');
  eq('จับ EV จากข้อความอีสาน', detectShopVehicle('จักรยานไฟฟ้า วิ่งบ่ไกล ชาร์จบ่เข้า'), 'ebike');
  check('isEvBikeQuery: ข้อความอีสานล้วนยังจับได้', isEvBikeQuery('อีไบค์วิ่งบ่ไกล ชาร์จบ่เข้า'));
  check('isEvBikeQuery: คำว่าแบตเสื่อมก็นับเป็นบริบท EV', isEvBikeQuery('แบตเสื่อม วิ่งได้แป๊บเดียว'));

  check('ความปลอดภัย EV มีอย่างน้อย 8 ข้อ', EV_SAFETY_RULES.length >= 8);
  check('ความปลอดภัย: ห้ามสายเฟสแตะกัน (MOSFET พัง)', EV_SAFETY_RULES.some((r) => r.includes('สายเฟส') && r.includes('MOSFET')));
  check('ความปลอดภัย: แบตลิเธียมบวมห้ามชาร์จ/ห้ามผ่า', EV_SAFETY_RULES.some((r) => r.includes('บวม')));
  check('ความปลอดภัย: มีการทดสอบก่อนส่งรถ', EV_SAFETY_RULES.some((r) => r.includes('ก่อนส่งรถ')));
  const safetyModal = src('src/components/EvBikeManualModal.tsx');
  const riskIndexesMatch = safetyModal.match(/HIGH_RISK_SAFETY_RULE_INDEXES = new Set\(\[([^\]]*)\]\)/);
  const riskIndexes = riskIndexesMatch?.[1].split(',').map((index) => Number(index.trim())) || [];
  check('ความปลอดภัย: index อันตรายตรงกับกฎที่มีความเสี่ยงสูง รวมทั้งการชาร์จ',
    JSON.stringify(riskIndexes) === JSON.stringify([0, 1, 4, 5, 6, 7, 8, 9])
      && riskIndexes.every((index) => index >= 0 && index < EV_SAFETY_RULES.length)
      && EV_SAFETY_RULES[4].includes('แบตลิเธียม')
      && EV_SAFETY_RULES[6].includes('ฟิวส์')
      && EV_SAFETY_RULES[9].includes('ชาร์จ'));

  check('ตารางเช็คระยะ EV มีอย่างน้อย 3 ช่วง', EV_MAINTENANCE_SCHEDULE.length >= 3);
  const schedText = EV_MAINTENANCE_SCHEDULE.map((m) => m.items.join(' ')).join(' ');
  check('เช็คระยะ EV: ไม่มีถ่ายน้ำมันเครื่อง/ตั้งวาล์ว', !schedText.includes('น้ำมันเครื่อง') && !schedText.includes('ตั้งวาล์ว'));
  check('เช็คระยะ EV: มีขั้วแบต/แรงขัน/ผ้าเบรก/ลมยาง', schedText.includes('ขั้วแบต') && schedText.includes('แรงขัน') && schedText.includes('ผ้าเบรก') && schedText.includes('ลมยาง'));

  check('ตารางสีสายไฟ EV มีอย่างน้อย 7 วงจร', EV_WIRING_COLORS.length >= 7);
  eq('ทุกวงจร EV ต้องบอกวิธียืนยันด้วยการวัด', EV_WIRING_COLORS.filter((w) => !w.howToVerify || !w.wires).length, 0);
  check('เตือนว่าสีสาย EV ไม่มีมาตรฐานกลาง', EV_WIRING_WARNING.includes('ไม่มีมาตรฐานกลาง'));
  check('เตือนว่าโค้ดจอ EV ต่างกันตามยี่ห้อ', EV_ERROR_CODE_WARNING.includes('ไม่มาตรฐาน') && EV_ERROR_CODES.length >= 5);
}

// ---------- 3. บิลงาน EV: ต้องได้อะไหล่/ค่าแรง EV และไม่มีของเครื่องยนต์ ----------
{
  const bill = createAutoBill('จักรยานไฟฟ้า รุ่นทั่วไป 350 วัต ไฟติดแต่บิดแล้วไม่วิ่ง', 'motorcycle', 'x');
  eq('บิล EV: จัดประเภทรถเป็น ebike', bill.vehicleType, 'ebike');
  check('บิล EV: มีรายการอย่างน้อย 1 รายการ', bill.items.length >= 1, JSON.stringify(bill.items.map((i) => i.name)));
  const billText = bill.items.map((i) => i.name).join(' ');
  eq('บิล EV: ไม่มีอะไหล่เครื่องยนต์สันดาปหลุดเข้ามา', hasCombustion(billText), []);
  check('บิล EV: ไม่เสนอผ้าเบรก/โซ่สเตอร์มอไซค์', !/ผ้าเบรกหน้าแท้|ชุดโซ่สเตอร์|เม็ดตุ้ม/.test(billText));
}
{
  const bill = createAutoBill('จักรยานไฟฟ้า 48V แบตตัดเองบ่อย สงสัย bms', 'motorcycle', 'x');
  const names = bill.items.map((i) => i.name);
  check('บิล EV: เจอ BMS', names.some((n) => /bms/i.test(n)));
  const bmsParts = bill.items.filter((i) => i.kind === 'part' && /bms/i.test(i.name));
  eq('บิล EV: อะไหล่ BMS ต้องไม่โผล่ซ้ำ 2 ใบในบิลเดียว (ร้านเคยเจอ bug นี้)', bmsParts.length, 1);
  check('บิล EV: มีค่าแรงเปลี่ยน/บาลานซ์ BMS ประกบ', names.some((n) => /bms/i.test(n) && /ค่าแรง/.test(n)));
}
{
  const bill = createAutoBill('อีไบค์ มือเร่งค้าง รถพุ่งเอง', 'motorcycle', 'x');
  const names = bill.items.map((i) => i.name).join(' ');
  check('บิล EV: มือเร่งค้าง → เจอมือเร่ง', /มือเร่ง/.test(names));
  check('บิล EV: มือเร่งค้าง → ไม่ไปดึงคลัตช์มอไซค์', !/คลัตช์|คลัทช์/.test(names));
}
{
  // กฎอาการของ EV ต้องไม่รั่วไปงานรถน้ำมัน และกฎรถน้ำมันต้องไม่รั่วมางาน EV
  const evBill = createAutoBill('รถไฟฟ้า สตาร์ทไม่ติด', 'motorcycle', 'x');
  const evNames = evBill.items.map((i) => i.name).join(' ');
  check('EV "สตาร์ทไม่ติด": ไม่เสนอหัวเทียน', !evNames.includes('หัวเทียน'));

  const motoBill = createAutoBill('Wave 110i สตาร์ทไม่ติด', 'motorcycle', 'x');
  const motoNames = motoBill.items.map((i) => i.name).join(' ');
  eq('รถน้ำมัน "สตาร์ทไม่ติด": ไม่มีอะไหล่ EV ปนเข้ามา', hasEvMarker(motoNames), []);
  check('รถน้ำมัน: ยังได้แบต/ค่าแรงระบบไฟเหมือนเดิม (พฤติกรรมเดิมต้องไม่พัง)', /แบตเตอรี่/.test(motoNames) && motoBill.items.some((i) => i.kind === 'labor'));
}

// ---------- 4. ตารางราคาร้านฝั่ง EV ----------
{
  const evEntries = SHOP_PRICE_LIST.filter((e) => e.vehicleType === 'ebike');
  check('ตารางร้านมีรายการ EV อย่างน้อย 45 รายการ', evEntries.length >= 45, `มี ${evEntries.length}`);
  const needParts = ['มอเตอร์ฮับ', 'คอนโทรลเลอร์', 'แบตเตอรี่ลิเธียม', 'ที่ชาร์จ', 'มือเร่ง', 'ฮอลล์เซนเซอร์', 'สวิตช์ตัดไฟเบรก', 'ลูกปืนดุม', 'แหวนกันหมุน', 'fuc'.replace('fuc', 'ฟิวส์เมน')];
  for (const needle of needParts) {
    check(`ตารางร้าน EV มี "${needle}"`, evEntries.some((e) => e.name.includes(needle)), needle);
  }
  check('ตารางร้าน EV มีค่าแรงวินิจฉัยด้วยมิเตอร์', evEntries.some((e) => e.kind === 'labor' && /วินิจฉัย/.test(e.name)));
  eq('ทุกรายการ EV ต้องมีราคา > 0', evEntries.filter((e) => !(e.defaultPrice > 0)).length, 0);
  eq('รายการ EV ที่ใส่ช่วงราคา must min<=default<=max', evEntries.filter((e) => e.minPrice && e.maxPrice && (e.minPrice > e.defaultPrice || e.defaultPrice > e.maxPrice)).length, 0);
  // seed สต็อกต้องได้อะไหล่ EV ไปด้วย (หน้าคลังเปิดมาแล้วมีของ EV ให้ตั้งยอด)
  check('seed สต็อกมีอะไหล่ EV', shopPartsForSeed().some((e) => e.vehicleType === 'ebike' && /มอเตอร์ฮับ/.test(e.name)));
}
{
  const m = matchShopEntries('จักรยานไฟฟ้า วิ่งสะดุด ตัดไฟเป็นช่วง', 'ebike');
  check('match EV: อาการวิ่งสะดุดได้ค่าแรงไล่สาย/วินิจฉัย', m.items.some((i) => i.kind === 'labor' && /สายขาดใน|วินิจฉัย/.test(i.name)));
  eq('match EV: ไม่ดึงอะไหล่จักรยานธรรมดา', m.items.filter((i) => /โซ่จักรยาน|วีเบรก/.test(i.name)).length, 0);
}

// ---------- 5. ตารางค่าแรง: งาน EV ต้องผูกกับรถ ebike เท่านั้น ----------
{
  const evLabor = LABOR_CATALOG.filter((l) => l.category === 'รถไฟฟ้า');
  check('ตารางค่าแรงมีงาน EV อย่างน้อย 15 รายการ', evLabor.length >= 15, `มี ${evLabor.length}`);
  eq('งาน EV ทุกข้อต้องจำกัด vehicles = ebike', evLabor.filter((l) => !l.vehicles || !l.vehicles.includes('ebike')).map((l) => l.id), []);
  const ids = LABOR_CATALOG.map((l) => l.id);
  eq('id ค่าแรงไม่ซ้ำกัน', new Set(ids).size, ids.length);
  eq('กฎอาการทุกข้ออ้าง laborId ที่มีอยู่จริง', checkLaborCatalogCoverage(), []);
  // งาน EV ต้องไม่โผล่ในบิลรถน้ำมัน
  const motoHits = findLaborMatches(normLabor('wave 110i เปลี่ยนถ่ายน้ำมันเครื่อง ตั้งวาล์ว'), new Set(), new Set(), 'motorcycle');
  eq('รถน้ำมัน: ไม่มีค่าแรง EV โผล่', motoHits.filter((l) => l.category === 'รถไฟฟ้า').map((l) => l.id), []);
  const evHits = findLaborMatches(normLabor('จักรยานไฟฟ้า วิ่งสะดุด ตัดไฟเป็นช่วง'), new Set(), new Set(), 'ebike');
  check('EV: เจอค่าแรงวินิจฉัย/ไล่สายไฟ', evHits.some((l) => /วินิจฉัย|สายไฟ/.test(l.name)));
  const evNoVehicle = findLaborMatches(normLabor('จักรยานไฟฟ้า วิ่งสะดุด'), new Set(), new Set());
  check('ไม่ระบุ vehicle: ยังเห็นงาน EV (ใช้ตอนช่างเลือกมือ)', evNoVehicle.some((l) => l.category === 'รถไฟฟ้า'));
}

// ---------- 6. แคตตาล็อกอะไหล่ออนไลน์ (หมวดรถไฟฟ้า) ----------
{
  const evParts = POPULAR_PARTS_CATALOG.filter((p) => p.category === 'รถไฟฟ้า');
  check('แคตตาล็อกมีอะไหล่ EV อย่างน้อย 18 รายการ (เดิมมี 1)', evParts.length >= 18, `มี ${evParts.length}`);
  const ids = POPULAR_PARTS_CATALOG.map((p) => p.id);
  eq('id อะไหล่ในแคตตาล็อกไม่ซ้ำกัน', new Set(ids).size, ids.length);
  eq('อะไหล่ EV ทุกรายการมีราคา/แท็ก/ลิงก์ครบ', evParts.filter((p) => !(p.price > 0) || !(p.tags || []).length || !p.affiliateUrl).map((p) => p.id), []);
  for (const needle of ['มอเตอร์ฮับ', 'แบตลิเธียม', 'ที่ชาร์จ', 'มือเร่ง', 'ฮอลล์เซนเซอร์', 'bms', 'ลูกปืนดุม', 'แหวนกันหมุน', 'dc-dc', 'ฟิวส์เมน']) {
    check(`แคตตาล็อก EV มีแท็ก "${needle}"`, evParts.some((p) => (p.tags || []).some((t) => t.toLowerCase().includes(needle))), needle);
  }
  // แท็ก EV ต้องไม่ซ้ำกับแท็กอะไหล่มอไซค์แบบเป๊ะๆ (ไม่งั้น findCatalogPart จะหยิบของ EV ไปบิลรถน้ำมัน)
  const motoTags = new Set(POPULAR_PARTS_CATALOG.filter((p) => p.category !== 'รถไฟฟ้า' && p.category !== 'จักรยาน').flatMap((p) => (p.tags || []).map((t) => t.toLowerCase())));
  const collide = evParts.flatMap((p) => (p.tags || []).map((t) => t.toLowerCase())).filter((t) => motoTags.has(t));
  eq('แท็ก EV ต้องไม่ชนกับแท็กรถน้ำมัน (กันหยิบผิดโลก)', collide, []);
}

// ---------- 7. เครื่องมือแนะนำ: เดิม isEBike เป็น dead code ทำให้ EV ได้เครื่องมือเครื่องยนต์ ----------
{
  const tools = getSuggestedTools('จักรยานไฟฟ้า 350W 48V', 'ไฟติดแต่บิดแล้วไม่วิ่ง');
  const names = tools.map((t) => t.name).join(' ');
  check('เครื่องมือ EV: มีมัลติมิเตอร์', /มัลติมิเตอร์/.test(names));
  check('เครื่องมือ EV: มีประแจปอนด์ (ขันแกนมอเตอร์)', /ประแจปอนด์/.test(names));
  check('เครื่องมือ EV: มีแหวนกันหมุนแกนมอเตอร์', /แหวนกันหมุน/.test(names));
  check('เครื่องมือ EV: มีเครื่องมือฉนวน/ถุงมือกันไฟ', /ฉนวน/.test(names));
  check('เครื่องมือ EV: มีที่ชาร์จทดสอบตรงสเปก', /ที่ชาร์จทดสอบ/.test(names));
  check('เครื่องมือ EV: ไม่มีฟิลเลอร์เกจตั้งวาล์ว', !/ฟิลเลอร์เกจ/.test(names));
  check('เครื่องมือ EV: ไม่มีเครื่องมือหัวเทียน/คาร์บู', !/หัวเทียน|คาร์บู|ถอดสปาร์ค/.test(names));
  check('เครื่องมือ EV: ไม่มีอุปกรณ์ถ่ายน้ำมันเครื่อง', !/ถ่ายน้ำมันเครื่อง|กรวยเติม/.test(names));
  const tips = tools.map((t) => `${t.tip || ''} ${t.spec || ''}`).join(' ');
  check('เครื่องมือ EV: tip มีค่ามาตรฐานให้เทียบ (4.5-5.5V / 40-60 N.m)', /4\.5\s*-\s*5\.5V/.test(tips) || /40-60 N\.m/.test(tips));

  const moto = getSuggestedTools('Honda Wave 110i', 'วาล์วดัง เสียงแต๊กๆ');
  const motoNames = moto.map((t) => t.name).join(' ');
  check('รถน้ำมัน: ยังได้ฟิลเลอร์เกจตั้งวาล์วเหมือนเดิม', /ฟิลเลอร์เกจ/.test(motoNames));
  check('รถน้ำมัน: ไม่มีเครื่องมือ EV ปน', !/แหวนกันหมุน|ที่ชาร์จทดสอบ/.test(motoNames));
}
{
  const notes = getJobPrecautions('จักรยานไฟฟ้า 350W 48V', 'แบตเสื่อม');
  check('ข้อควรระวัง EV: มีเนื้อหา', notes.length >= 8, `มี ${notes.length}`);
  check('ข้อควรระวัง EV: บอกแรงขันแกนล้อ', notes.some((n) => /N\.m/.test(n)));
  check('ข้อควรระวัง EV: บอกการทดสอบก่อนส่งรถ', notes.some((n) => /ก่อนส่งรถ/.test(n)));
  eq('ข้อควรระวังของรถน้ำมันต้องว่าง (ไม่ยัดงาน EV มั่ว)', getJobPrecautions('Honda Wave 110i', 'วาล์วดัง'), []);
}

// ---------- 8. โหมดสำรองออฟไลน์ (AI ล่ม) ----------
{
  for (const dialect of ['central', 'isan']) {
    const ans = buildEvFallbackAnswer('จักรยานไฟฟ้า 350W ไฟติดแต่บิดแล้วไม่วิ่ง', dialect);
    check(`fallback EV (${dialect}): ระบุว่าเป็นงานรถไฟฟ้า`, ans.includes('งานรถไฟฟ้า'));
    check(`fallback EV (${dialect}): ให้ลำดับวินิจฉัยจริง`, ans.includes('สวิตช์ตัดไฟเบรก') || ans.includes('มือเร่ง'));
    check(`fallback EV (${dialect}): แนบความปลอดภัย`, ans.includes('ความปลอดภัย'));
    eq(`fallback EV (${dialect}): ไม่มีสเปกเครื่องยนต์สันดาป`, hasCombustion(ans), []);
    check(`fallback EV (${dialect}): ไม่ฟันธง ต้องวัดก่อน`, ans.includes('ยังไม่ฟันธง') || ans.includes('วัด'));
  }
  const generic = buildEvFallbackAnswer('จักรยานไฟฟ้า รุ่นทั่วไป 350 วัต', 'central');
  check('fallback EV (ไม่มีอาการเฉพาะ): ให้ค่ามาตรฐาน + ลำดับกลาง', generic.includes('54.6V') && generic.includes('ลำดับวินิจฉัยมาตรฐาน'));
  const isan = buildEvFallbackAnswer('อีไบค์แบตเสื่อม', 'isan');
  check('fallback EV (อีสาน): ใช้สำเนียงอีสาน', /เด้อ|บ่|ข้อย/.test(isan));

  const promptBlock = buildEvPromptBlock('จักรยานไฟฟ้า 48V ชาร์จไม่เข้า');
  check('บล็อก prompt EV: สั่งห้ามตอบด้วยสเปกเครื่องยนต์', promptBlock.includes('ห้ามตอบด้วยสเปกเครื่องยนต์สันดาป'));
  check('บล็อก prompt EV: มีสเปก + อาการที่พบบ่อย', promptBlock.includes('คอนโทรลเลอร์') && promptBlock.includes('อาการที่พบบ่อย'));
  check('บล็อก prompt EV: จับอาการชาร์จไม่เข้าได้', promptBlock.includes('ชาร์จไม่เข้า') || promptBlock.includes('ที่ชาร์จ'));
  check('บล็อก prompt EV: แนบคำเตือนสีสายไฟ/โค้ดจอ', promptBlock.includes(EV_WIRING_WARNING) && promptBlock.includes(EV_ERROR_CODE_WARNING));
  check('กฎ EV สำหรับ AI: ครอบคลุมลำดับวินิจฉัยและความปลอดภัย', EV_AI_RULES.includes('ลำดับวินิจฉัย') && EV_AI_RULES.includes('มือเร่งค้าง') && EV_AI_RULES.includes('vehicleType = ebike'));
  check('กฎ EV สำหรับ AI: แบตลิเธียมอันตรายห้ามสัมผัส/เคลื่อนย้ายและต้องถอยออก',
    EV_AI_RULES.includes('ห้ามสัมผัส เคลื่อนย้าย เจาะ หรือเปิดแพ็ก')
      && EV_AI_RULES.includes('กันคนออกจากพื้นที่')
      && !EV_AI_RULES.includes('แยกออกนอกอาคารและเปลี่ยนใหม่'));
}

// ---------- 9. ความรู้กลาง (Central Knowledge) มีงาน EV ----------
{
  const evCk = BASELINE_CENTRAL_KNOWLEDGE.filter((r) => /จักรยานไฟฟ้า|รถไฟฟ้า|มอเตอร์ดุม/.test(r.bikeModel));
  check('คลังความรู้กลางมีบันทึกงาน EV อย่างน้อย 4 รายการ', evCk.length >= 4, `มี ${evCk.length}`);
  eq('บันทึก EV ทุกข้อต้องมีช่วงราคาประเมินครบ', evCk.filter((r) => !(r.estimatedPartsMax > 0) || !(r.estimatedLaborMax > 0)).map((r) => r.id), []);
  const ids = BASELINE_CENTRAL_KNOWLEDGE.map((r) => r.id);
  eq('id คลังความรู้กลางไม่ซ้ำกัน', new Set(ids).size, ids.length);
  check('คลังความรู้กลาง: ระบบ motor (มอเตอร์ดุม) ถูกระบุในบันทึก EV', evCk.some((r) => r.system === 'motor'));
}

// ---------- 10. สาย AI ฝั่ง Express ใช้ Cloudflare chat prompt ร่วมกัน ----------
{
  const s = src('server.ts');
  const chatRoute = src('functions/api/chat.ts');
  check('server.ts: ใช้ตัวสร้าง system prompt ร่วมกับ Cloudflare', s.includes('import { buildSystemInstruction } from "./functions/api/chat.ts"'));
  check('server.ts: ส่ง system prompt ผ่านข้อมูล EV ของเคส', s.includes('await buildSystemInstruction(body, finalMessage)'));
  check('chat route: prompt กลางแนบกฎ EV', chatRoute.includes('${EV_AI_RULES}') || chatRoute.includes('EV_PROMPT_RULES'));
  check('chat route: prompt กลางสั่งเปิดคู่มือ EV', chatRoute.includes('"tool": "ev_manual"') || chatRoute.includes('open_tool ev_manual'));
  const s2 = src('src/lib/offlineIsanAi.ts');
  check('offlineIsanAi: โหมดสำรองมีสาขา EV (ภาษาอีสาน)', s2.includes('evIsan()'));
  // สาขาต่างๆ อยู่ในกลุ่ม composeOfflineIsan (answerOfflineIsan เป็นแค่ตัวครอบแท็ก/คำเตือน)
  const iAns = s2.indexOf('function composeOfflineIsan');
  const evRun = s2.indexOf('evIsan();', iAns);
  const billRun = s2.indexOf('BILL_CASES.find', iAns);
  check('offlineIsanAi: สาขา EV ต้องทำงานก่อนสาขาบิล/เบรก (คำว่า "ไฟ/แบต" ชนกันหมด)', iAns > 0 && evRun > iAns && billRun > evRun);
  check('offlineIsanAi: คำตอบ EV จริงยังขึ้นด้วยคู่มือ EV ไม่ใช่ราคาบิล', answerOfflineIsan('แบตเตอรี่ลิเธียมชาร์จไม่เข้า').includes('ลำดับวินิจฉัยมาตรฐาน 350W'));
  check('offlineIsanAi: โหมดสำรอง EV แนบความปลอดภัยงานไฟฟ้า', s2.includes('ความปลอดภัย:'));
  check('offlineIsanAi: โหมดสำรอง EV ไม่ฟันธงราคา/สาเหตุเอง', s2.includes('น้องยังไม่ฟันธงว่าเสียอะไรเด้อ'));
}

// ---------- 11. สาย AI ฝั่ง Cloudflare (functions/api/chat.ts) ----------
{
  const f = src('functions/api/chat.ts');
  check('CF chat: มีตัวตรวจข้อความ EV', f.includes('function isEvText'));
  check('CF chat: มีกฎ EV ฉบับย่อใน prompt', f.includes('EV_PROMPT_RULES'));
  check('CF chat: whitelist สำรองมี ev_manual', f.includes("'ev_manual'"));
  check('CF chat: โหมดสำรองออฟไลน์ตอบงาน EV ได้', f.includes('answerOfflineGarage(') && src('src/lib/offlineIsanAi.ts').includes('evIsan()'));
  check('CF chat: ไม่ import ก้อนข้อมูลใหญ่เข้า bundle Functions', !/from '\.\.\/\.\.\/src\/data\/evBikeDatabase'/.test(f));
  check('CF chat: กฎ EV ถูกแนบก่อนบล็อกบริบทหน้าจอ (รอดจากการตัด 9000 ตัวอักษร)', f.indexOf('s += EV_PROMPT_RULES') < f.indexOf('[บริบทหน้าจอปัจจุบัน]'));
  eq('open_tool: ev_manual อยู่ใน whitelist กลางของแอป', VALID_OPEN_TOOLS.has('ev_manual') && VALID_OPEN_TOOLS.has('ebike'), true);
}

// ---------- 12. UI: ช่างต้องเข้าคู่มือ EV ได้จริงจากในแอป ----------
{
  check('มีหน้าต่างคู่มือ EV', fs.existsSync(path.join(process.cwd(), 'src/components/EvBikeManualModal.tsx')));
  const modal = src('src/components/EvBikeManualModal.tsx');
  for (const needle of ['EV_BIKE_DATABASE', 'EV_DIAGNOSTIC_FLOWS', 'EV_SAFETY_RULES', 'EV_MAINTENANCE_SCHEDULE', 'EV_WIRING_COLORS', 'EV_ERROR_CODES']) {
    check(`คู่มือ EV แสดงผล ${needle}`, modal.includes(needle));
  }
  check('คู่มือ EV: มีปุ่มถาม AI ต่อ', modal.includes('onAskAI'));
  check('คู่มือ EV: ย้ำให้ตรวจป้าย/คู่มือก่อนวัดและสรุปงาน', modal.includes('ตรวจป้ายรถและคู่มือ') && modal.includes('ก่อนวัดและสรุปงาน'));

  const app = src('src/App.tsx');
  check('App: โหลดคู่มือ EV แบบ lazy', app.includes("lazy(() => import('./components/EvBikeManualModal')"));
  check('App: รับคำสั่ง open_tool ev_manual จาก AI', app.includes("case 'ev_manual':"));
  check('App: ส่งต่อแท็บที่ AI เจาะจงได้', app.includes('setEvManualTab'));
  check('App: เรนเดอร์คู่มือ EV พร้อม onAskAI', app.includes('<EvBikeManualModal'));
  check('App: มาสคอตรู้ว่าอยู่หน้าคู่มือ EV', app.includes("isEvManualOpen ? 'ev_manual'"));
  check('App: ส่งปุ่มเปิดคู่มือ EV ให้แถบข้าง', app.includes('onOpenEvManual='));

  const layout = src('src/layouts/GarageLayout.tsx');
  check('แถบข้าง: มีปุ่มคู่มือซ่อมจักรยานไฟฟ้า', layout.includes('คู่มือซ่อมจักรยานไฟฟ้า'));
  check('แถบข้าง: รุ่นรถยอดนิยมมีจักรยานไฟฟ้า 350W', layout.includes('จักรยานไฟฟ้า 350W 48V'));

  const fsm = src('src/components/FieldSymptomManual.tsx');
  check('สมุดอาการภาคสนาม: datalist รุ่นรถไม่ว่างอีกต่อไป', fsm.includes('FALLBACK_BIKE_MODELS') && fsm.includes('availableBikeModels = FALLBACK_BIKE_MODELS'));
  check('สมุดอาการภาคสนาม: มีรุ่นจักรยานไฟฟ้าให้เลือก', fsm.includes('จักรยานไฟฟ้า 350W 48V'));

  const nc = src('src/components/NewCaseModal.tsx');
  check('เปิดเคสใหม่: มีรุ่นจักรยานไฟฟ้า 350W ให้เลือก', nc.includes('จักรยานไฟฟ้า 350W 48V (รุ่นทั่วไป)'));
  check('เปิดเคสใหม่: อาการด่วนสลับเป็นชุด EV เมื่อเป็นงานรถไฟฟ้า', nc.includes('EV_QUICK_SYMPTOMS') && nc.includes('isEvJob ? EV_QUICK_SYMPTOMS : QUICK_SYMPTOMS'));
  check('เปิดเคสใหม่: เตือนความปลอดภัยงาน EV ด้วยหัวข้อแดงเด่น', nc.includes('role="alert"') && nc.includes('text-red-300') && nc.includes('อันตราย: งานรถไฟฟ้า (EV) — ข้อควรระวัง'));
  check('เปิดเคสใหม่: บอก AI ว่าเคสนี้เป็นรถไฟฟ้า (กันตอบสเปกเครื่องยนต์)', nc.includes('ประเภทรถ: จักรยานไฟฟ้า/รถไฟฟ้า'));

  const ms = src('src/components/MaintenanceScheduleModal.tsx');
  check('ตารางเช็คระยะ: เลือกกลุ่มรถน้ำมัน/รถไฟฟ้าได้ (selectedModel ไม่ตายอีกแล้ว)', ms.includes('ENGINE_CLASSES') && ms.includes('activeClass.schedules'));
  check('ตารางเช็คระยะ: ใช้ตาราง EV จากฐานความรู้กลาง', ms.includes('EV_MAINTENANCE_SCHEDULE'));
}

// ---------- 13. ขนาด bundle: ของหนักต้องอยู่นอก bundle หลัก ----------
{
  // บทเรียน: ถ้าโค้ดใน bundle หลัก (toolSuggestionEngine/NewCaseModal) import เนื้อหาคู่มือ EV ก้อนใหญ่
  // Vite จะยกตัวอักษรไทยทั้งก้อน (~46 kB) เข้า index.js ทันที
  const heavy = 'data/evBikeManual';
  for (const f of ['src/services/toolSuggestionEngine.ts', 'src/components/NewCaseModal.tsx', 'src/services/autoBillService.ts', 'src/services/shopPriceList.ts']) {
    check(`${f}: ไม่ import เนื้อหาคู่มือ EV ก้อนหนัก`, !src(f).includes(heavy));
  }
  for (const f of ['src/components/EvBikeManualModal.tsx', 'src/components/MaintenanceScheduleModal.tsx']) {
    check(`${f}: ใช้เนื้อหาหนักจาก ${heavy} (lazy-load เท่านั้น)`, src(f).includes(heavy));
  }
  check('server.ts: แชร์พรอมป์ตกับ Cloudflare โดยไม่โหลดฐานคู่มือหนักเข้าเซิร์ฟเวอร์ซ้ำ', src('server.ts').includes('await buildSystemInstruction(body, finalMessage)') && !src('server.ts').includes(heavy));
  check('อาการด่วน EV อยู่ในไฟล์เบา (ใช้ในหน้าเปิดเคสใหม่ได้โดยไม่ลากก้อนหนักมา)', EV_QUICK_SYMPTOMS.length >= 6);
  check('คู่มือ EV โหลดแบบ lazy ใน App', src('src/App.tsx').includes("lazy(() => import('./components/EvBikeManualModal')"));
}

// ---------- สรุป ----------
console.log(`\n⚡ EV / จักรยานไฟฟ้า 350W: ${pass} passed, ${failures.length} failed\n`);
if (failures.length) {
  for (const f of failures) console.log(`  ❌ ${f}`);
  console.log('');
  process.exit(1);
}
console.log('  ✅ ผ่านครบ — ระบบรองรับงานซ่อมจักรยานไฟฟ้ารุ่นทั่วไป 350W แล้ว\n');
