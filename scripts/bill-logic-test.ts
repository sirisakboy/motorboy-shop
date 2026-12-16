/* MotorBoy bill-logic regression suite (tsx) */
import { findServicePackage, createAutoBill, detectBikeFamily, toInvoiceLineItems, applyMemoryPricing, checkLaborCatalogCoverage, normText, SERVICE_PACKAGES } from '../src/services/autoBillService.ts';
import { LABOR_CATALOG, ownPartsLaborPrice, ownPartsRateForSystem, applyBillModeToItems } from '../src/services/laborCatalog.ts';
import { createPendingOpenToolAction, detectDirectCommand, detectOfflineActionCard, parseActionFromText } from '../src/services/garageActionEngine.ts';
import { addPartsToActiveJob, generateRepairSummary, repairSummaryToInvoiceCustomer } from '../src/services/repairSummaryService.ts';

let pass = 0, fail = 0;
function eq(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a === e) { pass++; /* console.log(`PASS ${name}`); */ }
  else { fail++; console.log(`FAIL ${name}\n  actual:   ${a}\n  expected: ${e}`); }
}

// --- 0. Catalog hygiene ---
{
  const ids = SERVICE_PACKAGES.map((p) => p.id);
  eq('package ids unique', new Set(ids).size, ids.length);
  const bad = SERVICE_PACKAGES.filter(
    (p) => p.breakdown.reduce((s, b) => s + b.unitPrice, 0) !== p.defaultPrice,
  ).map((p) => p.id);
  eq('all breakdowns sum to defaultPrice', bad, []);
}

// --- 1. Package matching (model + symptom required) ---
eq('JR120 ควันขาว สตาร์ทยาก -> jr pkg', findServicePackage('JR120 ควันขาว สตาร์ทยาก')?.id, 'pkg-2t-jr');
eq('เวฟ100 ควันขาว กินน้ำมันเครื่อง -> w100 pkg', findServicePackage('รับรถ เวฟ100 ควันขาว กินน้ำมันเครื่อง')?.id, 'pkg-fit-wave100');
eq('เวฟ110i 2014 ควันขาว กินน้ำมัน -> w110i pkg', findServicePackage('เวฟ110i 2014 ควันขาว กินน้ำมันเครื่อง สตาร์ทยากตอนเช้า')?.id, 'pkg-fit-wave110i');
eq('ล้างคาบู Click (no model+big symptom) -> null', findServicePackage('ล้างคาบู Click สตาร์ทไม่ติด'), null);
eq('เวฟ110คาบู ควันขาว -> w100 (longer model wins)', findServicePackage('เวฟ110คาบู ควันขาว')?.id, 'pkg-fit-wave100');
eq('เวฟ125i LED 2020 ควันขาว -> led pkg', findServicePackage('เวฟ125i LED 2020 ควันขาว')?.id, 'pkg-fit-led');
eq('ส่งคว้านเสื้อ (lathe errand) -> lathe svc', findServicePackage('ส่งคว้านเสื้อ Wave110i')?.id, 'svc-lathe-bore');
eq('โซนิค ควันขาว ลูกติด -> sonic pkg', findServicePackage('โซนิค ควันขาว ลูกติด')?.id, 'pkg-2t-sonic');
eq('ฟินน์ ควันขาว -> finn pkg', findServicePackage('ฟินน์ ควันขาว กินน้ำมันเครื่อง')?.id, 'pkg-fit-finn');
eq('เวฟ110i ผ่าเครื่อง (tie -> cheaper 2800)', findServicePackage('เวฟ110i ผ่าเครื่อง')?.id, 'pkg-fit-wave110i');
eq('เวฟ110i ผ่าเครื่อง ข้อเหวี่ยงดัง -> big 4200', findServicePackage('เวฟ110i ผ่าเครื่อง ข้อเหวี่ยงดัง')?.id, 'pkg-overhaul-big');

// --- 2. Family detection ---
eq('family แดช125 -> sonic', detectBikeFamily('แดช125 ควันขาว'), 'sonic_ls125');
eq('family เวฟ125i LED -> wave_led', detectBikeFamily('เวฟ125i LED 2020'), 'wave_led');
eq('family ดรีม110i -> dream_cub', detectBikeFamily('ดรีม110i ควันขาว'), 'dream_cub');
eq('family ดรีมลอยๆ -> wave100_carb', detectBikeFamily('ดรีม ควันขาว'), 'wave100_carb');
eq('family เวฟ125i -> whale (not carb)', detectBikeFamily('เวฟ125i ควันขาว'), 'wave125i_whale_old');

// --- 3. Bill totals == package price, OVH prefix ---
for (const [text, total] of [
  ['เวฟ100 ควันขาว กินน้ำมันเครื่อง', 2200],
  ['เวฟ110i 2014 ควันขาว กินน้ำมันเครื่อง', 2800],
  ['เวฟ125 ควันขาว ดังก้าน', 3000],
  ['ปลาวาฬ 2015 ควันขาว', 3200],
  ['ฟินน์ ควันขาว', 2600],
  ['JR120 ควันขาว สตาร์ทยาก', 2800],
  ['โนวา ควันขาว ลูกติด', 2400],
  ['โซนิค ควันขาว ลูกติด', 3000],
] as Array<[string, number]>) {
  const d = createAutoBill(text, 'motorcycle', 'คุณสมชาย');
  eq(`bill total "${text}" = ${total}`, d.grandTotal, total);
  eq(`bill no OVH "${text}"`, d.billNo.startsWith('OVH-'), true);
}

// --- 4. Small bill still works ---
{
  const small = createAutoBill('ออกบิล น้ำมันเครื่อง 1 กระป๋อง หัวเทียน 2 หัว ค่าแรง 100', 'motorcycle', 'คุณสมชาย');
  eq('small bill has items', small.items.length >= 3, true);
  eq('small bill prefix AUTO', small.billNo.startsWith('AUTO-'), true);
}

// --- 5. garageActionEngine sends lineItems OBJECTS ---
{
  const act = detectDirectCommand('ออกบิล คุณสมชาย เวฟ110i ควันขาว กินน้ำมันเครื่อง');
  const lines = (act?.data as { lineItems?: unknown[] })?.lineItems;
  eq('action detected', act?.type, 'create_invoice');
  eq('lineItems is array', Array.isArray(lines), true);
  eq('lineItems[0] is object with name+price', typeof (lines?.[0] as { name?: unknown })?.name === 'string' && typeof (lines?.[0] as { price?: unknown })?.price === 'number', true);
  eq('no string items', (lines as unknown[])?.every((x) => typeof x === 'object'), true);
  eq('action carries warranty', typeof (act?.data as { warranty?: unknown })?.warranty === 'string', true);
  eq('action carries tools', Array.isArray((act?.data as { toolsToPrepare?: unknown })?.toolsToPrepare), true);
}

// --- 6. repairSummary merges lineItems -> grandTotal auto ---
{
  const act = detectDirectCommand('ออกบิล คุณสมชาย เวฟ110i ควันขาว กินน้ำมันเครื่อง');
  const lines = (act?.data as { lineItems?: unknown })?.lineItems;
  const summary = generateRepairSummary(
    { bikeModel: 'Honda Wave110i', status: 'repairing', customerName: 'คุณสมชาย', partsUsed: [], laborItems: [] },
    [],
    lines,
    { packageName: 'PKG', warranty: 'W', toolsToPrepare: ['T1'] },
  );
  eq('summary grandTotal = package total 2800', summary.grandTotal, 2800);
  eq('summary warranty passthrough', summary.warranty, 'W');

  const bundled = generateRepairSummary({
    bikeModel: 'Honda Wave110i',
    status: 'repairing',
    partsUsed: [{
      id: 'job-regular', name: 'น้ำมันเครื่อง', partNo: 'OIL-01', partId: 'inv-oil-01',
      quantity: 1, price: 120, cost: 100, source: 'inventory',
    }],
    laborItems: [],
  }, [], [{
    name: 'น้ำมันเครื่อง', partNo: 'OIL-01', partId: 'inv-oil-01', type: 'part', quantity: 1,
    price: 260, cost: 100, note: 'รวมค่าบริการติดตั้ง/เปลี่ยนถ่ายแล้ว',
  }]);
  const bundledCustomer = repairSummaryToInvoiceCustomer(bundled);
  eq('repair summary preserves regular and service-inclusive lines for the same part',
    bundled.parts.map((part) => [part.price, part.note, part.partId]),
    [[120, undefined, 'inv-oil-01'], [260, 'รวมค่าบริการติดตั้ง/เปลี่ยนถ่ายแล้ว', 'inv-oil-01']]);
  const duplicateAiSummary = generateRepairSummary({
    bikeModel: 'Honda Wave110i', status: 'repairing',
    partsUsed: [{ id: 'job-regular', name: 'น้ำมันเครื่อง', partNo: 'OIL-01', partId: 'inv-oil-01',
      quantity: 1, price: 120, source: 'inventory' }],
  }, [], [{ name: 'น้ำมันเครื่อง', price: 120, type: 'part' }]);
  eq('repair summary still deduplicates the same tracked part when an AI line lacks inventory IDs',
    [duplicateAiSummary.parts.length, duplicateAiSummary.parts[0]?.price], [1, 120]);
  eq('initial customer quote keeps bundled selected price, service note, and inventory ID',
    [bundledCustomer.lineItems[1]?.price, bundledCustomer.lineItems[1]?.note, bundledCustomer.lineItems[1]?.partId],
    [260, 'รวมค่าบริการติดตั้ง/เปลี่ยนถ่ายแล้ว', 'inv-oil-01']);

  const updatedJob = addPartsToActiveJob({
    bikeModel: 'Honda Wave110i', status: 'repairing',
    partsUsed: [{ id: 'job-regular', name: 'น้ำมันเครื่อง', partNo: 'OIL-01', partId: 'inv-oil-01',
      quantity: 1, price: 120, source: 'inventory' }],
  }, [
    { name: 'น้ำมันเครื่อง', partNo: 'OIL-01', partId: 'inv-oil-01', price: 120, source: 'inventory' },
    { name: 'น้ำมันเครื่อง', partNo: 'OIL-01', partId: 'inv-oil-01', price: 260,
      note: 'รวมค่าบริการติดตั้ง/เปลี่ยนถ่ายแล้ว', source: 'inventory' },
  ]);
  eq('active job merges repeated regular parts but preserves bundled service line and totals',
    [updatedJob.partsUsed?.map((part) => [part.price, part.quantity, part.note, part.partId]), updatedJob.totalPartsCost],
    [[[120, 2, undefined, 'inv-oil-01'], [260, 1, 'รวมค่าบริการติดตั้ง/เปลี่ยนถ่ายแล้ว', 'inv-oil-01']], 500]);
}
eq('toInvoiceLineItems empty draft', toInvoiceLineItems({
  billNo: 'x', symptoms: '', vehicleType: 'm', items: [], partsTotal: 0, laborTotal: 0,
  grandTotal: 0, billMode: 'shop', diagnosis: '', aiSuggestionLog: { symptoms: '', matched: [], at: '' }, status: 'draft',
}).length, 0);

// --- 7. Lathe regression ---
{
  const d = createAutoBill('เวฟ110i ส่งคว้านเสื้อ', 'motorcycle', 'คุณสมชาย');
  eq('lathe bill total 200', d.grandTotal, 200);
}

// --- 8. Memory kind separation with an explicit test-only fixture ---
{
  const items = [
    { name: 'ค่าแรงเปลี่ยนโซ่สเตอร์', unitPrice: 80, kind: 'labor' as const, qty: 1, source: 'rule' as const },
    { name: 'ชุดโซ่สเตอร์ พระอาทิตย์ Wave 110i', unitPrice: 340, kind: 'part' as const, qty: 1, source: 'rule' as const },
    { name: 'น้ำมันเครื่อง Honda 4T', unitPrice: 140, kind: 'part' as const, qty: 1, source: 'rule' as const },
    { name: 'ค่าแรงเปลี่ยนถ่ายน้ำมันเครื่อง', unitPrice: 30, kind: 'labor' as const, qty: 1, source: 'rule' as const },
  ];
  const fixtureRules = [
    { category: 'part_pricing' as const, title: 'TEST FIXTURE: chain labor', content: 'ค่าแรงโซ่สเตอร์ 30 บาท' },
    { category: 'shop_rule' as const, title: 'TEST FIXTURE: free oil change labor', content: 'น้ำมันเครื่องฟรีค่าแรง' },
  ];
  const withoutRealMemories = applyMemoryPricing(items);
  eq('without a real memory, no sample price or free-labor rule is invented',
    withoutRealMemories.map((item) => item.unitPrice), [80, 340, 140, 30]);

  const out = applyMemoryPricing(items, fixtureRules);
  const byName = Object.fromEntries(out.map((i) => [i.name, i.unitPrice]));
  eq('explicit test fixture changes chain labor only', byName['ค่าแรงเปลี่ยนโซ่สเตอร์'], 30);
  eq('part chain price is not overwritten by labor rule', byName['ชุดโซ่สเตอร์ พระอาทิตย์ Wave 110i'], 340);
  eq('part oil price is not overwritten by free labor rule', byName['น้ำมันเครื่อง Honda 4T'], 140);
  eq('explicit test fixture marks oil-change labor free', byName['ค่าแรงเปลี่ยนถ่ายน้ำมันเครื่อง'], 0);
}

// --- 9. Tools dedupe ---
{
  const d = createAutoBill('เวฟ110i ควันขาว กินน้ำมันเครื่อง', 'motorcycle', 'คุณสมชาย');
  const keys = (d.toolsToPrepare || []).map((t) =>
    ['ประแจปอนด์', 'ดูดจานไฟ', 'กิ๊บ', 'ปลอกรัด', 'ฟิลเลอร์เกจ', 'บล็อกหัวเทียน'].find((k) => t.includes(k)) || t,
  );
  eq('tools ไม่ซ้ำ', new Set(keys).size, keys.length);
}

// --- 10. Script mixing ---
eq("normText('Wave110i')", normText('Wave110i'), 'เวฟ110i');
eq("normText('wave 110i')", normText('wave 110i'), 'เวฟ110i');
eq('Wave110i latin -> w110i pkg', findServicePackage('Wave110i ควันขาว กินน้ำมันเครื่อง')?.id, 'pkg-fit-wave110i');
eq('wave 110i spaced -> w110i pkg', findServicePackage('wave 110i ควันขาว')?.id, 'pkg-fit-wave110i');
eq('Nova latin -> nova pkg', findServicePackage('Nova ควันขาว ลูกติด')?.id, 'pkg-2t-nova');

// --- 11. 4T piece path (ราคามาตรฐานร้านชนะ: ชุดลูกสูบ+แหวน 600) ---
{
  const d = createAutoBill('เปลี่ยนลูกสูบเวฟ110i', 'motorcycle', 'คุณสมชาย');
  const piston = d.items.find((i) => i.kind === 'part' && i.name.includes('ลูกสูบ'));
  eq('piece piston shop @600', piston?.unitPrice, 600);
}
{
  const d = createAutoBill('โซ่ราวลิ้นดัง', 'motorcycle', 'คุณสมชาย');
  const labor = d.items.find((i) => i.kind === 'labor' && i.name.includes('โซ่ราวลิ้น'));
  eq('timing chain labor 150', labor?.unitPrice, 150);
}

// --- 12. Chat command routes (quick-button templates must reach engine) ---
{
  const cases: Array<[string, string | null]> = [
    ['รับรถ Wave 110i ลูกค้า คุณสมชาย ทะเบียน 1กข 1234 อาการ สตาร์ทไม่ติด', 'create_job'],
    ['ออกบิล คุณวิชัย ค่าน้ำมันเครื่อง 140 ค่าแรง 60', 'create_invoice'],
    ['ตัดสต็อก หัวเทียน 2 ชิ้น', 'update_stock'],
    ['เช็คของใกล้หมดและสร้างรายการสั่งซื้อ', 'scan_low_stock'],
    ['บันทึกลูกค้า คุณเกรียงไกร เบอร์ 0891234567 ทะเบียน 1กม 555 เวฟ 110i', 'add_customer'],
    ['ซิงค์ข้อมูลร้านทั้งหมด', 'sync_store'],
    ['เปิดคลังอะไหล่', 'open_tool'],
    ['ช่วยเปิดตารางวาล์วให้หน่อย', 'open_tool'],
    ['เปิดผังสายไฟ', 'open_tool'],
    ['เปิดคู่มือ EV', 'open_tool'],
    ['เปิดปฏิทินนัดหมาย', 'open_tool'],
    ['เปิดคลังอะไหล่มีอะไรบ้าง?', null],
    ['บิล', null], ['ลูกค้า', null], ['คลัง', null], ['ประวัติ', null], ['โทร', null],
  ];
  for (const [text, want] of cases) {
    eq(`route "${text.slice(0, 30)}"`, detectDirectCommand(text)?.type ?? null, want);
  }
}

// --- 12a. Local-0.1 direct commands become safe, validated action cards ---
{
  const addStockCard = detectOfflineActionCard('เพิ่มสต็อก น้ำมันเครื่อง 4T 0.8L 3 ขวด');
  const parsedStockCard = parseActionFromText(addStockCard?.marker || '').action;
  eq('offline stock command creates update_stock card', addStockCard?.action.type, 'update_stock');
  eq('offline stock card and parsed card both require confirmation', [addStockCard?.action.status, parsedStockCard?.status], ['pending_confirmation', 'pending_confirmation']);
  eq('offline stock card parses name/operation/quantity', [parsedStockCard?.data.partName, parsedStockCard?.data.operation, parsedStockCard?.data.quantity], ['น้ำมันเครื่อง 4T 0.8L', 'add', 3]);

  const openToolCard = detectOfflineActionCard('เปิดคลังอะไหล่');
  const parsedToolCard = parseActionFromText(openToolCard?.marker || '').action;
  eq('offline open command is validated as inventory tool', [parsedToolCard?.type, parsedToolCard?.data.tool], ['open_tool', 'inventory']);
  eq('offline tool card does not auto-execute', parsedToolCard?.status, 'pending_confirmation');
  const voiceOpenTool = createPendingOpenToolAction('inventory', 'รอคำยืนยันก่อนเปิด');
  eq('voice tool command uses a validated pending card', [voiceOpenTool?.type, voiceOpenTool?.data.tool, voiceOpenTool?.status, voiceOpenTool?.validated], ['open_tool', 'inventory', 'pending_confirmation', true]);
  eq('unknown voice tool is rejected by action-card validation', createPendingOpenToolAction('not-a-tool', 'ลองเปิด'), null);
  eq('information question does not become an offline action card', detectOfflineActionCard('ทำไมสต็อกน้ำมันเครื่องเหลือน้อย')?.action ?? null, null);

  const escapedCard = detectOfflineActionCard('เพิ่มสต็อก สายพาน-->หน้า 2');
  eq('offline action marker safely escapes comment delimiters', parseActionFromText(escapedCard?.marker || '').action?.data.partName, 'สายพาน-->หน้า');
}

// --- 13. ตารางค่าแรงกลางครอบคลุมทุกกฎ ---
eq('all rule laborIds in catalog', checkLaborCatalogCoverage(), []);
eq('catalog has 30+ entries', LABOR_CATALOG.length >= 30, true);

// --- 14. กฎใหม่อาการ -> ค่าแรง + อะไหล่ ---
{
  const belt = createAutoBill('Click สายพานขาด เม็ดสึก', 'motorcycle', 'คุณสมชาย');
  eq('belt labor 120', belt.items.find((i) => i.kind === 'labor' && i.name.includes('สายพาน'))?.unitPrice, 120);
  eq('belt part found', belt.items.some((i) => i.kind === 'part' && /สายพาน/.test(i.name)), true);
}
{
  const patch = createAutoBill('ยางรั่วตะปูตำขอปะยาง', 'motorcycle', 'คุณสมชาย');
  eq('patch package 60', patch.items.find((i) => i.kind === 'labor' && /ปะยาง/.test(i.name))?.unitPrice, 60);
}
{
  const carb = createAutoBill('Wave100 คาบูตัน', 'motorcycle', 'คุณสมชาย');
  eq('carb labor 150', carb.items.find((i) => i.kind === 'labor' && /คาร์บู|ล้าง/.test(i.name))?.unitPrice, 150);
  eq('carb kit part', carb.items.some((i) => i.kind === 'part' && /ชุดซ่อมคาบู/.test(i.name)), true);
}
{
  const disc = createAutoBill('จานเบรกคด', 'motorcycle', 'คุณสมชาย');
  eq('disc labor 200', disc.items.find((i) => i.kind === 'labor' && /ดิสก์/.test(i.name))?.unitPrice, 200);
  eq('disc part 350', disc.items.find((i) => i.kind === 'part' && /ดิสก์เบรก/.test(i.name))?.unitPrice, 350);
}
{
  const neck = createAutoBill('คอหลวมแฮนด์ส่าย', 'motorcycle', 'คุณสมชาย');
  eq('neck labor 150', neck.items.find((i) => i.kind === 'labor' && i.name.includes('ลูกปืนคอ'))?.unitPrice, 150);
}
{
  // ซีลโช้ครั่ว -> มาตรฐานร้านเหมาจ่ายน้ำมันโช๊ค 150 บรรทัดเดียว
  const fork = createAutoBill('ซีลโช้ครั่ว', 'motorcycle', 'คุณสมชาย');
  eq('fork shock package single line', fork.items.length, 1);
  eq('fork shock package 150', fork.grandTotal, 150);
}
{
  const clutch = createAutoBill('Click คลัตช์ลื่นออกตัวอืด', 'motorcycle', 'คุณสมชาย');
  eq('clutch labor 100', clutch.items.find((i) => i.kind === 'labor' && i.name.includes('คลัตช์'))?.unitPrice, 100);
}

// --- 15. ถอดประกอบ: ไม่เบิ้ลกับงานเปลี่ยน (ราคามาตรฐานร้าน) ---
{
  const d = createAutoBill('ถอดล้อหลังเปลี่ยนยาง', 'motorcycle', 'คุณสมชาย');
  const labors = d.items.filter((i) => i.kind === 'labor');
  eq('เปลี่ยนยาง+ถอดล้อ ไม่เบิ้ล (ค่าแรงเดียว)', labors.length, 1);
  eq('ได้ค่าแรงเปลี่ยนยาง 30 (ราคาจริงร้าน)', labors[0]?.unitPrice, 30);
}
{
  const d2 = createAutoBill('ถอดชุดสีเช็คสายไฟ', 'motorcycle', 'คุณสมชาย');
  eq('ถอดชุดสีเพียวๆ ได้ 100', d2.items.find((i) => i.kind === 'labor')?.unitPrice, 100);
}

// --- 16. โหมดลูกค้านำอะไหล่มาเอง ---
eq('own +20%: 80->100', ownPartsLaborPrice(80), 100);
eq('own +20%: 150->180', ownPartsLaborPrice(150), 180);
eq('own +20%: 40->50', ownPartsLaborPrice(40), 50);
eq('noParts keeps price', ownPartsLaborPrice(80, true), 80);
{
  const own = createAutoBill('Wave110i เบรกไม่อยู่', 'motorcycle', 'x', '', 'own-parts');
  eq('own billMode', own.billMode, 'own-parts');
  eq('own partsTotal 0', own.partsTotal, 0);
  eq('own brake labor 30->40', own.items.find((i) => i.kind === 'labor')?.unitPrice, 40);
  eq('own grandTotal == laborTotal', own.grandTotal, own.laborTotal);
  eq('own warranty default', typeof own.warranty === 'string' && own.warranty.length > 0, true);
}
{
  const viaChat = detectDirectCommand('ออกบิล คุณสมชาย เปลี่ยนโซ่สเตอร์ ลูกค้านำอะไหล่มาเอง');
  eq('chat own-parts detected', viaChat?.type, 'create_invoice');
  eq('chat own-parts billMode', (viaChat?.data as { billMode?: string })?.billMode, 'own-parts');
  const lines = (viaChat?.data as { lineItems?: Array<{ name: string; price: number; type: string }> })?.lineItems || [];
  eq('chat own-parts labor โซ่เรทนำมาเอง 60', lines.find((l) => l.type === 'labor')?.price, 60);
}
{
  // โหมดนำมาเอง: งานยางเหมา 60 รวมค่าเครื่องมือ (ไม่ใช่ +20% = 40)
  const tireOwn = createAutoBill('Wave เปลี่ยนยางนอก', 'motorcycle', 'x', '', 'own-parts');
  eq('own ยางนอก labor 60', tireOwn.items.find((i) => i.kind === 'labor')?.unitPrice, 60);
  eq('own ยางนอก parts 0', tireOwn.partsTotal, 0);
}
{
  // โหมดนำมาเอง: แพ็กเกจนอก-ใน 420 ต้องเหลือแค่ค่าแรงยาง 60 (ไม่ใช่ 505)
  const comboOwn = createAutoBill('Wave110i เปลี่ยนยางนอกใน', 'motorcycle', 'x', '', 'own-parts');
  eq('own นอก-ใน 60', comboOwn.grandTotal, 60);
  eq('own นอก-ในบรรทัดเดียว', comboOwn.items.length, 1);
}
{
  // โหมดนำมาเอง: งานโซ่สเตอร์สูตร ×2 (30×2=60)
  const chainOwn = createAutoBill('Wave เปลี่ยนชุดโซ่สเตอร์', 'motorcycle', 'x', '', 'own-parts');
  eq('own โซ่สเตอร์ labor 60', chainOwn.items.find((i) => i.kind === 'labor')?.unitPrice, 60);
}
{
  // สูตรกันตกยุค: อิงค่าแรงฐาน ไม่ใช่ราคาปัจจุบัน (แพ็กเกจ 420 ก็ได้ 60 เท่ากัน)
  eq('rate tire-wheel 60', ownPartsRateForSystem('tire-wheel'), 60);
  eq('rate chain-drive 60', ownPartsRateForSystem('chain-drive'), 60);
  eq('rate brake 0 (ใช้ +20%)', ownPartsRateForSystem('brake'), 0);
}
{
  // applyBillModeToItems ไม่แก้ array เดิม
  const src = [{ name: 'x', unitPrice: 100, kind: 'part' as const, qty: 1, source: 'rule' as const }];
  const out = applyBillModeToItems(src, 'own-parts');
  eq('mode convert parts to 0', out[0]?.unitPrice, 0);
  eq('mode keeps src intact', src[0]?.unitPrice, 100);
}

// --- 17. กล่องคอนโทรลเลอร์ EV (ราคามาตรฐานร้าน: 450 + แรง 150) ---
{
  const ev = createAutoBill('รถไฟฟ้ากล่องคอนโทรลเลอร์เสีย', 'motorcycle', 'x');
  eq('controller part 450', ev.items.find((i) => i.kind === 'part' && /คอนโทรลเลอร์/.test(i.name))?.unitPrice, 450);
  eq('controller labor 150', ev.items.find((i) => i.kind === 'labor' && /คอนโทรลเลอร์/.test(i.name))?.unitPrice, 150);
  const evOwn = createAutoBill('รถไฟฟ้ากล่องคอนโทรลเลอร์เสีย', 'motorcycle', 'x', '', 'own-parts');
  eq('controller own-parts labor 150->180', evOwn.items.find((i) => i.kind === 'labor')?.unitPrice, 180);
  eq('controller own-parts parts 0', evOwn.partsTotal, 0);
}

// --- 18. จักรยาน โซ่/เบรก/เกียร์ + การ์ดกันกฎมอไซค์ (ราคามาตรฐานร้าน) ---
{
  const ch = createAutoBill('จักรยานโซ่ขาด', 'motorcycle', 'x');
  eq('bike chain part 120', ch.items.find((i) => i.kind === 'part')?.unitPrice, 120);
  eq('bike chain labor 40', ch.items.find((i) => i.kind === 'labor')?.unitPrice, 40);
}
{
  const br = createAutoBill('จักรยานเบรกไม่อยู่', 'motorcycle', 'x');
  eq('bike brake part 60', br.items.find((i) => i.kind === 'part')?.unitPrice, 60);
  eq('bike brake labor 40', br.items.find((i) => i.kind === 'labor')?.unitPrice, 40);
}
{
  const gr = createAutoBill('จักรยานเกียร์ไม่ขึ้น', 'motorcycle', 'x');
  eq('bike gear part ตีนผี 250', gr.items.find((i) => i.kind === 'part')?.unitPrice, 250);
  eq('bike gear labor 80', gr.items.find((i) => i.kind === 'labor')?.unitPrice, 80);
}
{
  const mix = createAutoBill('จักรยานโซ่หย่อน', 'motorcycle', 'x');
  eq('bicycle guard: no motorcycle chain', mix.items.every((i) => !/DID|สเตอร์พระอาทิตย์|จำปา/.test(i.name)), true);
  eq('bicycle guard: labor is bike chain 40', mix.items.find((i) => i.kind === 'labor')?.unitPrice, 40);
}
{
  const bare = createAutoBill('ตีนผีเสีย', 'motorcycle', 'x');
  eq('ตีนผีลอยๆ ได้ค่าแรงเกียร์ 80', bare.items.find((i) => i.kind === 'labor')?.unitPrice, 80);
}

// --- 19. ตารางราคาร้าน: เหมาจ่าย vs แยกชิ้น + จับกลุ่มรถ ---
{
  // เบรกหมด -> เหมาจ่าย 150 บรรทัดเดียว (ไม่บวกแยกชิ้นซ้ำ)
  const pkg = createAutoBill('เบรกหมด', 'motorcycle', 'x');
  eq('เบรกหมด เหมาจ่ายบรรทัดเดียว', pkg.items.length, 1);
  eq('เบรกหมด เหมาจ่าย 120 (ราคาจริงร้าน)', pkg.grandTotal, 120);
}
{
  // เบรกไม่อยู่ -> แยกชิ้น (part ยาวกว่าชนะ): ผ้าเบรก 80 + แรง 40
  const itemized = createAutoBill('Wave110i เบรกไม่อยู่', 'motorcycle', 'x');
  eq('เบรกไม่อยู่ แยกชิ้น 75 (45+30)', itemized.grandTotal, 75);
}
{
  // ถ่ายน้ำมันเครื่อง -> แยกชิ้น 120+30 (ไม่โดนเหมาเช็คระยะ 350)
  const oil = createAutoBill('Wave110i ถ่ายน้ำมันเครื่อง', 'motorcycle', 'x');
  eq('ถ่ายน้ำมัน 145 (115+30)', oil.grandTotal, 145);
}
{
  // เช็คระยะ -> เหมาจ่าย 250
  const svc = createAutoBill('Wave110i เช็คระยะ', 'motorcycle', 'x');
  eq('เช็คระยะ 250', svc.grandTotal, 250);
  eq('เช็คระยะบรรทัดเดียว', svc.items.length, 1);
}
{
  // เปลี่ยนยางนอกขอบ 17 -> ยางนอก 350 + แรง 30
  const tire = createAutoBill('เปลี่ยนยางนอก Wave110i', 'motorcycle', 'x');
  eq('เปลี่ยนยางนอก 380 (350+30)', tire.grandTotal, 380);
}
{
  // เปลี่ยนยางในขอบ 17 -> ยางใน 120 + แรง 30 (ต้องไม่โดนยางนอกแย่ง)
  const inner = createAutoBill('Wave110i เปลี่ยนยางใน', 'motorcycle', 'x');
  eq('เปลี่ยนยางใน 150 (120+30)', inner.grandTotal, 150);
}
{
  // เปลี่ยนนอก-ในขอบ 17 -> เหมาจ่าย 420 บรรทัดเดียว
  const combo = createAutoBill('Wave110i เปลี่ยนยางนอกใน', 'motorcycle', 'x');
  eq('เปลี่ยนนอก-ใน 420 เหมาจ่าย', combo.grandTotal, 420);
  eq('เปลี่ยนนอก-ในบรรทัดเดียว', combo.items.length, 1);
}
{
  // ควันขาวลอยๆ (ไม่มีรุ่น) -> ลูกสูบ 600 + แรง 500 ตามตารางร้าน
  const smoke = createAutoBill('ควันขาว', 'motorcycle', 'x');
  eq('ควันขาวลอยๆ 1100', smoke.grandTotal, 1100);
}
{
  // อีไบค์: แบตเสื่อม -> เจอตัวเลือกแบต 2 แบบ + ค่าเช็ค
  const batt = createAutoBill('อีไบค์แบตเสื่อม', 'motorcycle', 'x');
  eq('ebike vehicle detected', batt.vehicleType, 'ebike');
  eq('ebike battery options', batt.items.filter((i) => i.kind === 'part').length, 2);
}
{
  // อีไบค์: มอเตอร์เสีย -> แรง 300
  const motor = createAutoBill('อีไบค์มอเตอร์เสีย', 'motorcycle', 'x');
  eq('ebike motor labor 300', motor.items.find((i) => i.kind === 'labor' && /มอเตอร์/.test(i.name) && !/หน้า/.test(i.name))?.unitPrice, 300);
}
{
  // จักรยาน: ปะยาง -> เหมาจ่าย 40
  const bp = createAutoBill('จักรยานยางรั่ว', 'motorcycle', 'x');
  eq('bike patch 40', bp.grandTotal, 40);
}

// --- 20. ราคาจริงจากไฟล์ร้าน (ต้นทุน/ปลีก/พร้อมติดตั้ง) ---
{
  // โซ่อย่างดีแยกเกรด — ไม่เบิ้ลกับชุดธรรมดา
  const premium = createAutoBill('เปลี่ยนโซ่อย่างดี', 'motorcycle', 'x');
  eq('โซ่อย่างดีเส้นเดียว 220', premium.items.find((i) => i.kind === 'part')?.unitPrice, 220);
  eq('โซ่อย่างดีไม่เบิ้ลชุด', premium.items.filter((i) => i.kind === 'part').length, 1);
}
{
  // สเตอร์หน้าแยกชิ้น — ตรงรุ่น + แรงรวม = พร้อมติดตั้งจริง (150+30=180)
  const sprocket = createAutoBill('เปลี่ยนสเตอร์หน้า Wave110i', 'motorcycle', 'x');
  eq('สเตอร์หน้าธรรมดา 50', sprocket.items.find((i) => i.kind === 'part' && /สเตอร์หน้า/.test(i.name))?.unitPrice, 50);
}
{
  // ลูกปืนล้อ — อะไหล่ 50 + แรง 100 = พร้อมติดตั้ง 150 ตรงไฟล์
  const bearing = createAutoBill('ลูกปืนล้อแตก', 'motorcycle', 'x');
  eq('ลูกปืน 50', bearing.items.find((i) => i.kind === 'part')?.unitPrice, 50);
  eq('แรงลูกปืน 100', bearing.items.find((i) => i.kind === 'labor')?.unitPrice, 100);
}
{
  // น้ำมันเครื่องระบุยี่ห้อ — เจาะจงยี่ห้อชนะตัวทั่วไป
  const honda = createAutoBill('ถ่ายน้ำมันเครื่องฮอนด้า', 'motorcycle', 'x');
  eq('น้ำมันฮอนด้า 115', honda.items.find((i) => i.kind === 'part')?.unitPrice, 115);
  eq('น้ำมันฮอนด้าบรรทัดเดียว (ไม่เบิ้ลตัวทั่วไป)', honda.items.filter((i) => i.kind === 'part').length, 1);
}
{
  // ผ้าเบรกดั้มใหญ่ — เกรดเฉพาะชนะตัวทั่วไป
  const drum = createAutoBill('เปลี่ยนผ้าเบรกดั้มใหญ่', 'motorcycle', 'x');
  eq('ดั้มใหญ่ 90', drum.items.find((i) => i.kind === 'part')?.unitPrice, 90);
}

// --- 21. Priority #1: Discount, Deposit, Stock Return, Customer Double-Count Fix, Backup Parse ---
import { calculateInvoiceTotals, applyStockAdjustments, inventoryInvoicePrice, bigGoPartInvoiceLine, parseBackupPayload } from '../src/services/invoiceMath.ts';
import { applyCustomerTransaction, applyCustomerRevert } from '../src/hooks/useCustomers.ts';

{
  const item = { sellPrice: 120, servicePrice: 190 };
  const regular = inventoryInvoicePrice(item, 'regular');
  const bundled = inventoryInvoicePrice(item, 'service');
  eq('inventory invoice regular selection keeps the normal selling price', regular, { price: 120 });
  eq('service-inclusive selection uses the distinct price and marks included service', bundled, {
    price: 190,
    note: 'รวมค่าบริการติดตั้ง/เปลี่ยนถ่ายแล้ว',
  });
  eq('missing service price safely falls back to normal selling price', inventoryInvoicePrice({ sellPrice: 120 }, 'service'), { price: 120 });

  const shopPart = {
    id: 'inv-match', name: 'น้ำมันเครื่อง', partNo: 'OIL-01', compatibleModels: [], price: 120,
    servicePrice: 190, inventoryId: 'inv-oil', merchant: 'คลังร้าน', affiliateUrl: '', inStock: true,
  };
  const shopInventory = { id: 'inv-oil', sellPrice: 120, servicePrice: 190, costPrice: 95 };
  eq('BigGo single/bulk invoice mapper retains selected service price and shop stock identity',
    bigGoPartInvoiceLine(shopPart, shopInventory, 'service'), {
      name: 'น้ำมันเครื่อง', price: 190, cost: 95, type: 'part', partId: 'inv-oil',
      partNo: 'OIL-01', note: 'รวมค่าบริการติดตั้ง/เปลี่ยนถ่ายแล้ว', source: 'inventory',
    });
  eq('BigGo non-inventory items safely use regular price in service bulk mode',
    bigGoPartInvoiceLine({ ...shopPart, inventoryId: undefined, servicePrice: undefined }, undefined, 'service'), {
      name: 'น้ำมันเครื่อง', price: 120, cost: 90, type: 'part', partNo: 'OIL-01', source: 'biggo',
    });
}

{
  // Discount & Deposit & Payment Status
  const cashFull = calculateInvoiceTotals({
    items: [{ price: 300, cost: 180, quantity: 1, type: 'part' }, { price: 100, cost: 0, quantity: 1, type: 'labor' }],
    discount: 50,
    deposit: 0,
    paymentMethod: 'cash',
  });
  eq('calc subtotal', cashFull.subtotal, 400);
  eq('calc discount', cashFull.discount, 50);
  eq('calc netTotal', cashFull.netTotal, 350);
  eq('calc costTotal', cashFull.costTotal, 180);
  eq('calc netProfit', cashFull.netProfit, 170);
  eq('calc cashFull status', cashFull.paymentStatus, 'paid');
  eq('calc cashFull balanceDue', cashFull.balanceDue, 0);

  const clampedDiscount = calculateInvoiceTotals({
    items: [{ price: 200, cost: 100, quantity: 1, type: 'part' }],
    discount: 999,
    deposit: 0,
    paymentMethod: 'transfer',
  });
  eq('discount clamped to subtotal', clampedDiscount.discount, 200);
  eq('netTotal clamped at 0', clampedDiscount.netTotal, 0);
  eq('zero netTotal is paid', clampedDiscount.paymentStatus, 'paid');

  const partialDeposit = calculateInvoiceTotals({
    items: [{ price: 1000, cost: 600, quantity: 1, type: 'part' }],
    discount: 100,
    deposit: 300,
    paymentMethod: 'cash',
  });
  eq('partial deposit balanceDue', partialDeposit.balanceDue, 600);
  eq('partial deposit status', partialDeposit.paymentStatus, 'partial');

  const creditUnpaid = calculateInvoiceTotals({
    items: [{ price: 500, cost: 200, quantity: 1, type: 'part' }],
    discount: 0,
    deposit: 0,
    paymentMethod: 'credit',
  });
  eq('credit zero deposit unpaid', creditUnpaid.paymentStatus, 'unpaid');
  eq('credit zero deposit balanceDue', creditUnpaid.balanceDue, 500);

  const creditPartial = calculateInvoiceTotals({
    items: [{ price: 500, cost: 200, quantity: 1, type: 'part' }],
    discount: 0,
    deposit: 150,
    paymentMethod: 'credit',
  });
  eq('credit partial status', creditPartial.paymentStatus, 'partial');
  eq('credit partial balanceDue', creditPartial.balanceDue, 350);
}

{
  // Stock deduction & return by id, partNo, base name
  const inv = [
    { id: 'inv-1', name: 'ผ้าเบรกหน้า Wave110i', partNo: '06455-KWB-601', category: 'เบรก', stock: 3, minThreshold: 2, costPrice: 45, costPriceKnown: true, sellPrice: 80, updatedAt: '' },
    { id: 'inv-2', name: 'หัวเทียน NGK C7HSA (แท้)', partNo: 'NGK-C7', category: 'เครื่องยนต์', stock: 1, minThreshold: 2, costPrice: 35, sellPrice: 60, updatedAt: '' },
  ];
  const ded = applyStockAdjustments(inv, [
    { name: 'ผ้าเบรกหน้า Wave110i (06455-KWB-601)', delta: -2 },
    { name: 'หัวเทียน NGK C7HSA', delta: -3 }, // stock 1 -> shortfall 2
  ], '2026-01-01T00:00:00Z');
  eq('stock matched & deducted inv-1', ded.nextItems[0].stock, 1);
  eq('stock clamped at 0 inv-2', ded.nextItems[1].stock, 0);
  eq('deducted records qty actual', ded.deducted.map((d) => d.quantity), [2, 1]);
  eq('shortfall reported', ded.shortfalls.length, 1);
  eq('shortfall details', [ded.shortfalls[0].requested, ded.shortfalls[0].available], [3, 1]);

  const ret = applyStockAdjustments(ded.nextItems, ded.deducted.map((d) => ({ id: d.id, partNo: d.partNo, name: d.name, delta: d.quantity })));
  eq('stock restored inv-1', ret.nextItems[0].stock, 3);
  eq('stock restored inv-2', ret.nextItems[1].stock, 1);
}

{
  // Customer double-count fix + revert
  const afterIntake = applyCustomerTransaction([], {
    name: 'คุณสมศักดิ์',
    amount: 0,
    licensePlate: '1กข 9999',
    bikeModel: 'Honda Wave 110i',
    notes: 'รับรถ: สตาร์ทไม่ติด',
    incrementCount: false,
  });
  eq('intake creates customer with 0 repairCount', afterIntake[0].repairCount, 0);
  eq('intake totalSpent 0', afterIntake[0].totalSpent, 0);

  const afterInvoice = applyCustomerTransaction(afterIntake, {
    name: 'คุณสมศักดิ์',
    amount: 450,
    licensePlate: '1กข 9999',
    notes: 'บิล #INV-1: เปลี่ยนหัวเทียน',
    incrementCount: true,
  });
  eq('invoice increments repairCount to 1 (no double count)', afterInvoice[0].repairCount, 1);
  eq('invoice updates totalSpent 450', afterInvoice[0].totalSpent, 450);

  const afterRevert = applyCustomerRevert(afterInvoice, {
    customerId: afterInvoice[0].id,
    amount: 450,
    decrementCount: true,
    note: 'ยกเลิกบิล',
  });
  eq('revert restores repairCount to 0', afterRevert[0].repairCount, 0);
  eq('revert restores totalSpent to 0', afterRevert[0].totalSpent, 0);
}

{
  // Backup JSON parse (supports both inventory & inventoryItems)
  const bad = parseBackupPayload('not json');
  eq('invalid backup rejected', bad.valid, false);

  const good1 = parseBackupPayload({
    customers: [{
      id: 'c1', name: 'สมชาย', phone: '', licensePlate: '', bikeModel: '',
      totalSpent: 0, repairCount: 0, lastVisit: '',
    }],
    inventory: [
      { id: 'i1', name: 'หัวเทียน', partNo: 'P-1', category: 'เครื่องยนต์', stock: 2, minThreshold: 1, costPrice: 10, sellPrice: 20 },
      { id: 'i2', name: 'ผ้าเบรก', partNo: 'P-2', category: 'เบรก', stock: 3, minThreshold: 1, costPrice: 20, sellPrice: 40 },
    ],
    pendingItems: [{ id: 'p1', type: 'repair_note', title: 'ตรวจรถ', details: '', createdAt: '2026-11-12T00:00:00.000Z', status: 'sync_pending' }],
  });
  eq('backup valid with all supported datasets', good1.valid, true);
  eq('backup counts 1/2/1', [good1.counts.customers, good1.counts.inventory, good1.counts.pendingItems], [1, 2, 1]);

  const good2 = parseBackupPayload({
    customers: [],
    inventoryItems: [{ id: 'i1', name: 'หัวเทียน', partNo: 'P-1', category: 'เครื่องยนต์', stock: 2, minThreshold: 1, costPrice: 10, sellPrice: 20 }],
  });
  eq('backup supports legacy inventoryItems key', good2.counts.inventory, 1);
  eq('empty but explicitly selected collection remains a valid restore', parseBackupPayload({ customers: [] }).valid, true);
  eq('backup rejects an object with no supported dataset', parseBackupPayload({ exportedAt: '2026-11-12' }).valid, false);
  eq('backup rejects a present dataset with the wrong container type', parseBackupPayload({ customers: 'not-an-array' }).valid, false);
  eq('backup rejects incomplete customer rows before replacement', parseBackupPayload({ customers: [{ id: 'c1' }] }).valid, false);
  eq('backup rejects negative stock before inventory restore', parseBackupPayload({
    inventory: [{ id: 'i1', name: 'หัวเทียน', partNo: 'P-1', category: 'เครื่องยนต์', stock: -1, minThreshold: 1, costPrice: 10, sellPrice: 20 }],
  }).valid, false);
  eq('backup rejects duplicate IDs that could make replacement ambiguous', parseBackupPayload({
    pendingItems: [
      { id: 'p1', type: 'repair_note', title: 'เคส 1', details: '', createdAt: '2026-11-12T00:00:00.000Z', status: 'sync_pending' },
      { id: 'p1', type: 'repair_note', title: 'เคส 2', details: '', createdAt: '2026-11-12T00:00:00.000Z', status: 'sync_pending' },
    ],
  }).valid, false);
  eq('backup rejects invalid timestamps and financial values in pending records', parseBackupPayload({
    pendingItems: [{ id: 'p2', type: 'invoice', title: 'บิล', details: '', createdAt: 'not-a-date', status: 'sync_pending', amount: -50 }],
  }).valid, false);
  eq('backup rejects ambiguous inventory and legacy inventoryItems aliases', parseBackupPayload({
    inventory: [], inventoryItems: [],
  }).valid, false);
  eq('backup rejects externally hosted job images that could trigger untrusted requests', parseBackupPayload({
    pendingItems: [{ id: 'p3', type: 'repair_note', title: 'เคส', details: '', createdAt: '2026-11-12T00:00:00.000Z', status: 'sync_pending', imageUrl: 'https://tracker.example/image.png' }],
  }).valid, false);
}

// --- 22. Priority #2: Sales Dashboard Net Profit, Date Range & Payment Analytics ---
import {
  enrichInvoiceItemsWithInventoryCost,
  computeSalesAnalytics,
} from '../src/services/invoiceMath.ts';
import type { PendingSyncItem } from '../src/types/job.ts';

{
  const inv = [
    { id: 'inv-1', name: 'ผ้าเบรกหน้า Wave110i', partNo: '06455-KWB-601', category: 'เบรก', stock: 5, minThreshold: 2, costPrice: 45, costPriceKnown: true, sellPrice: 80, updatedAt: '' },
    { id: 'inv-2', name: 'น้ำมันเครื่อง Honda 4T', partNo: '08234-M99', category: 'น้ำมัน', stock: 10, minThreshold: 2, costPrice: 75, costPriceKnown: true, sellPrice: 120, updatedAt: '' },
  ];
  const enriched = enrichInvoiceItemsWithInventoryCost(
    [
      { name: 'ผ้าเบรกหน้า Wave110i (06455-KWB-601)', cost: 0, type: 'part' as const },
      { name: 'น้ำมันเครื่อง Honda 4T', cost: 80, type: 'part' as const }, // explicit cost preserved
      { name: 'ค่าแรงเปลี่ยนผ้าเบรก', cost: 0, type: 'labor' as const },
    ],
    inv,
  );
  eq('enrich fills cost from inventory partNo', enriched[0].cost, 45);
  eq('enrich preserves explicit non-zero cost', enriched[1].cost, 80);
  eq('enrich keeps labor cost 0', enriched[2].cost, 0);
}

{
  const refNow = new Date(2026, 10, 24, 14, 0, 0); // 2026-11-24 local
  const bills: PendingSyncItem[] = [
    {
      id: 'b-today-cash',
      type: 'invoice',
      title: 'บิลวันนี้ เงินสด',
      customerName: 'คุณก',
      details: '',
      amount: 500,
      discount: 50,
      costTotal: 200,
      netProfit: 300,
      balanceDue: 0,
      paymentMethod: 'cash',
      paymentStatus: 'paid',
      createdAt: new Date(2026, 10, 24, 10, 0, 0).toISOString(),
      status: 'synced',
    },
    {
      id: 'b-5d-transfer',
      type: 'invoice',
      title: 'บิล 5 วันก่อน โอน',
      customerName: 'คุณข',
      details: '',
      amount: 1000,
      costTotal: 400,
      netProfit: 600,
      balanceDue: 0,
      paymentMethod: 'transfer',
      paymentStatus: 'paid',
      createdAt: new Date(2026, 10, 19, 15, 0, 0).toISOString(),
      status: 'synced',
    },
    {
      id: 'b-lastmonth-credit',
      type: 'invoice',
      title: 'บิลเดือนก่อน ค้างจ่าย',
      customerName: 'คุณค',
      details: '',
      amount: 800,
      costTotal: 300,
      netProfit: 500,
      balanceDue: 500,
      paymentMethod: 'credit',
      paymentStatus: 'partial',
      createdAt: new Date(2026, 9, 15, 11, 0, 0).toISOString(),
      status: 'sync_pending',
    },
    {
      id: 'b-today-cancelled',
      type: 'invoice',
      title: 'บิลยกเลิกวันนี้',
      customerName: 'คุณง',
      details: '',
      amount: 9999,
      costTotal: 1000,
      netProfit: 8999,
      paymentMethod: 'cash',
      paymentStatus: 'cancelled',
      cancelledAt: new Date(2026, 10, 24, 11, 0, 0).toISOString(),
      createdAt: new Date(2026, 10, 24, 9, 0, 0).toISOString(),
      status: 'synced',
    },
    {
      id: 'note-1',
      type: 'repair_note',
      title: 'บันทึกรับรถ',
      details: '',
      createdAt: new Date(2026, 10, 24, 8, 0, 0).toISOString(),
      status: 'synced',
    },
  ];

  const todayRes = computeSalesAnalytics(bills, { preset: 'today', now: refNow });
  eq('today revenue excludes cancelled & notes', todayRes.summary.revenue, 500);
  eq('today costTotal', todayRes.summary.costTotal, 200);
  eq('today netProfit', todayRes.summary.netProfit, 300);
  eq('today marginPct 60%', todayRes.summary.profitMarginPct, 60);
  eq('today cancelledCount 1', todayRes.summary.cancelledCount, 1);

  const monthRes = computeSalesAnalytics(bills, { preset: 'this_month', now: refNow });
  eq('this_month revenue 1500', monthRes.summary.revenue, 1500);
  eq('this_month netProfit 900', monthRes.summary.netProfit, 900);
  eq('this_month invoiceCount 2', monthRes.summary.invoiceCount, 2);
  eq('this_month dailySeries length 2', monthRes.dailySeries.length, 2);

  const lastMonthRes = computeSalesAnalytics(bills, { preset: 'last_month', now: refNow });
  eq('last_month revenue 800', lastMonthRes.summary.revenue, 800);
  eq('last_month collected 300', lastMonthRes.summary.collectedTotal, 300);
  eq('last_month receivable 500', lastMonthRes.summary.receivableTotal, 500);

  const allTransfer = computeSalesAnalytics(bills, { preset: 'all', paymentMethod: 'transfer', now: refNow });
  eq('payment filter transfer count 1', allTransfer.summary.invoiceCount, 1);
  eq('payment filter transfer revenue 1000', allTransfer.summary.revenue, 1000);

  const customSwapped = computeSalesAnalytics(bills, {
    preset: 'custom',
    startDate: '2026-11-24',
    endDate: '2026-11-19', // intentionally reversed to verify auto-swap
    now: refNow,
  });
  eq('custom reversed dates handled', customSwapped.summary.revenue, 1500);
}

// --- 23. Priority #3 & #4: AI Output Validation, Voice Bridge & Sync LWW Resolution ---
import { validateThaiPublicAiResponse } from '../src/services/publicAiService.ts';
import { analyzeVoiceForAI, pickBestWorkshopTranscript } from '../src/services/voiceTranslationBridge.ts';
import { SyncManager } from '../src/lib/syncManager.ts';

{
  // Public AI quality gate
  eq('rejects too short text', validateThaiPublicAiResponse('โอเค', 'Wave 110i วาล์ว').valid, false);
  eq('rejects html error page', validateThaiPublicAiResponse('<html><body>502 Bad Gateway Cloudflare</body></html>', 'Wave 110i').valid, false);
  eq('rejects off-domain hallucination', validateThaiPublicAiResponse('แนะนำหมวดเสื้อผ้าแฟชั่นและครีมบำรุงผิวขายดีมากครับ', 'หมวดไหนอะไหล่ในสต็อกใกล้หมด').valid, false);
  eq('accepts valid Thai mechanic answer', validateThaiPublicAiResponse('Wave 110i ระยะห่างวาล์วไอดี 0.10 มม. ไอเสีย 0.10 มม. แนะนำตั้งตอนเครื่องเย็นครับ', 'ขอสเปกวาล์ว Wave 110i').valid, true);

  // Voice translation bridge (workshop normalization + background phonetic pinyin)
  const v = analyzeVoiceForAI('เช็ค สเปก วาว เวฟ 110 ไอ ด้วย ฟิวเลอเกด');
  eq('voice normalizes วาว & Wave 110i & ฟิลเลอร์เกจ', v.normalizedText, 'เช็ค สเปกวาล์ว Wave 110i ด้วย ฟิลเลอร์เกจ');
  eq('voice generates non-empty phoneticPinyin', v.phoneticPinyin.length > 0, true);
  eq('pickBestWorkshopTranscript favors mechanic vocabulary', pickBestWorkshopTranscript(['ขอ ซื้อ ปลา วาฬ', 'ขอ สเปก วาล์ว Wave 110i']), 'ขอ สเปก วาล์ว Wave 110i');

  // SyncManager conflict resolution LWW / FIELD_MERGE
  const sm = new SyncManager();
  const lwwLocalNewer = sm.resolveConflict(
    { id: 'c1', data: { name: 'ใหม่ในเครื่อง', phone: '081' }, updatedAt: '2026-11-24T12:00:00.000Z' },
    { id: 'c1', data: { name: 'เก่าบนคลาวด์', phone: '080' }, updatedAt: '2026-11-24T10:00:00.000Z' },
    'LAST_WRITE_WINS',
  );
  eq('LWW newer local wins', lwwLocalNewer.winner, 'local');
  eq('LWW newer local value', lwwLocalNewer.resolvedData.name, 'ใหม่ในเครื่อง');

  const lwwRemoteNewer = sm.resolveConflict(
    { id: 'c2', data: { name: 'เก่าในเครื่อง' }, updatedAt: '2026-11-24T09:00:00.000Z' },
    { id: 'c2', data: { name: 'ใหม่บนคลาวด์' }, updatedAt: '2026-11-24T11:00:00.000Z' },
    'LAST_WRITE_WINS',
  );
  eq('LWW newer remote wins', lwwRemoteNewer.winner, 'remote');

  const fieldMerged = sm.resolveConflict(
    { id: 'c3', data: { name: 'สมชาย', note: null }, updatedAt: '2026-11-24T12:00:00.000Z' },
    { id: 'c3', data: { name: 'เดิม', note: 'ลูกค้าประจำ' }, updatedAt: '2026-11-24T10:00:00.000Z' },
    'FIELD_MERGE',
  );
  eq('FIELD_MERGE keeps newer non-null + older fallback', [fieldMerged.resolvedData.name, fieldMerged.resolvedData.note], ['สมชาย', 'ลูกค้าประจำ']);
}

console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
process.exit(fail > 0 ? 1 : 0);
