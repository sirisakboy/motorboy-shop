import assert from 'node:assert/strict';
import { aiService, stripHiddenTags } from '../src/services/aiService.ts';
import { aiMemoryService } from '../src/services/aiMemoryService.ts';
import { detectDirectCommand, parseActionFromText } from '../src/services/garageActionEngine.ts';
import { biggoService } from '../src/services/biggoService.ts';
import { answerOfflineIsan } from '../src/lib/offlineIsanAi.ts';
import { createAiTextRedactor, redactAiText } from '../src/lib/aiPrivacy.ts';
import type { AIResponseMeta } from '../src/services/aiService.ts';

const originalFetch = globalThis.fetch;
let fetchCalls = 0;
globalThis.fetch = (async () => {
  fetchCalls++;
  throw new Error('Offline test must not call fetch');
}) as typeof fetch;

const offlineContext = {
  app: {
    inventory: {
      totalItems: 2,
      lowStockCount: 1,
      itemsComplete: true,
      items: [
        { name: 'น้ำมันเครื่อง 4T 0.8L', partNo: 'OIL-08', stock: 4, minThreshold: 5 },
        { name: 'หัวเทียน NGK', partNo: 'NGK-01', stock: 8, minThreshold: 2 },
      ],
    },
  },
};

async function main() {
  const labelledPii = redactAiText('ชื่อลูกค้า: สมชาย เบอร์ 0891234567 ทะเบียน 1กข 1234 owner@example.test');
  assert.match(labelledPii, /\[ชื่อลูกค้า\]/);
  assert.match(labelledPii, /\[เบอร์โทร\]/);
  assert.match(labelledPii, /\[ทะเบียนรถ\]/);
  assert.match(labelledPii, /\[อีเมล\]/);
  const knownNameRedactor = createAiTextRedactor({ customers: [{ name: 'Jordan Lee' }] });
  assert.match(knownNameRedactor('Please inspect the carburetor for Jordan Lee'), /\[ชื่อลูกค้า\]/);
  assert.equal(redactAiText('คุณภาพน้ำมันเครื่องควรตรวจอะไร'), 'คุณภาพน้ำมันเครื่องควรตรวจอะไร', 'ordinary repair terms remain useful');
  assert.equal(redactAiText('Part name: clutch lever'), 'Part name: clutch lever', 'generic part-name labels are not mistaken for customer names');
  assert.equal(
    redactAiText('Wave 110i ตั้งวาล์วไอดี 0.10mm ไอเสีย 0.10mm; น้ำมัน 10W-30 และมี 2 คิว'),
    'Wave 110i ตั้งวาล์วไอดี 0.10mm ไอเสีย 0.10mm; น้ำมัน 10W-30 และมี 2 คิว',
    'technical measurements, grades, and counts are not mistaken for Thai license plates',
  );

  const allMemoryPrompt = aiMemoryService.getMemoriesForPrompt('Wave 125i');
  const publicMemoryPrompt = aiMemoryService.getMemoriesForPrompt('Wave 125i', 'Wave 125i', { includeCustomerSpecific: false });
  assert.deepEqual(aiMemoryService.getMemories(), [], 'a test/new shop starts without fabricated customer, repair, price, or policy memories');
  assert.equal(allMemoryPrompt, '', 'offline retrieval does not invent customer-specific advice when no real memory exists');
  assert.equal(publicMemoryPrompt, '', 'public-safe retrieval remains empty when no real general shop knowledge exists');

  let meta: AIResponseMeta | undefined;
  const stockCommand = await aiService.sendMessage({
    message: 'เพิ่มสต็อก น้ำมันเครื่อง 4T 0.8L 3 ขวด',
    isOnline: false,
    offlineContext,
    onMeta: (value) => { meta = value; },
  });
  const stockAction = parseActionFromText(stockCommand.fullText).action;
  assert.equal(fetchCalls, 0, 'forced offline chat must not call /api/chat or another fetch');
  assert.equal(meta?.source, 'offline_isan');
  assert.equal(stockCommand.aiModel, 'Local-0.1');
  assert.equal(stockAction?.type, 'update_stock');
  assert.equal(stockAction?.status, 'pending_confirmation');
  assert.deepEqual(
    [stockAction?.data.partName, stockAction?.data.operation, stockAction?.data.quantity],
    ['น้ำมันเครื่อง 4T 0.8L', 'add', 3],
  );
  assert.match(stockCommand.fullText, /กดยืนยันการ์ดนี้/);

  const localDtcAnswer = await aiService.sendMessage({
    message: 'P0130 ไฟเครื่องโชว์',
    isOnline: false,
    offlineContext,
  });
  assert.match(localDtcAnswer.fullText, /P0130/);
  assert.match(localDtcAnswer.fullText, /วงจรเซนเซอร์ออกซิเจน/);
  assert.match(localDtcAnswer.fullText, /ไม่ได้ยืนยันว่าชิ้นส่วนใดเสีย/);
  assert.equal(fetchCalls, 0, 'forced-offline OBD-II lookup must remain fully local');

  const localRepairGuide = await aiService.sendMessage({
    message: 'ควันดำตอนเร่ง',
    isOnline: false,
  });
  assert.match(localRepairGuide.fullText, /ควันไอเสียผิดปกติ/);
  assert.match(localRepairGuide.fullText, /สีควันอย่างเดียวฟันธง/);

  const voiceStockCommand = await aiService.sendMessage({
    message: '[ช่างกำลังซ่อมหน้าร้าน: รถ Wave 110i อาการสตาร์ทยาก] เพิ่มสต็อก น้ำมันเครื่อง 4T 0.8L 2 ขวด',
    isOnline: false,
    offlineContext,
  });
  const voiceStockAction = parseActionFromText(voiceStockCommand.fullText).action;
  assert.deepEqual(
    [voiceStockAction?.type, voiceStockAction?.data.partName, voiceStockAction?.data.quantity, voiceStockAction?.status],
    ['update_stock', 'น้ำมันเครื่อง 4T 0.8L', 2, 'pending_confirmation'],
  );

  const deductCommand = await aiService.sendMessage({
    message: 'ตัดสต็อก ผ้าเบรก Wave 110i 2 ชิ้น',
    isOnline: false,
    offlineContext,
  });
  const deductAction = parseActionFromText(deductCommand.fullText).action;
  assert.deepEqual(
    [deductAction?.type, deductAction?.data.partName, deductAction?.data.operation, deductAction?.data.quantity],
    ['update_stock', 'ผ้าเบรก Wave 110i', 'deduct', 2],
  );
  assert.equal(deductAction?.status, 'pending_confirmation');

  const batchStockCommand = await aiService.sendMessage({
    message: 'เพิ่มสต็อก น้ำมันเครื่อง 4T 0.8L 3 ขวด และ ผ้าเบรก Wave 110i -2 ชิ้น',
    isOnline: false,
    offlineContext,
  });
  const batchStockAction = parseActionFromText(batchStockCommand.fullText).action;
  assert.equal(batchStockAction?.type, 'update_stock');
  assert.equal(batchStockAction?.status, 'pending_confirmation');
  assert.deepEqual(
    batchStockAction?.data.operations?.map((operation: any) => [operation.partName, operation.stockMode, operation.quantity, operation.unit]),
    [['น้ำมันเครื่อง 4T 0.8L', 'add', 3, 'ขวด'], ['ผ้าเบรก Wave 110i', 'deduct', 2, 'ชิ้น']],
  );

  const setStockCommand = await aiService.sendMessage({
    message: 'ตั้งสต็อก น้ำมันเครื่อง 4T 0.8L 8 ขวด',
    isOnline: false,
    offlineContext,
  });
  const setStockAction = parseActionFromText(setStockCommand.fullText).action;
  assert.deepEqual(
    [setStockAction?.type, setStockAction?.data.operation, setStockAction?.data.quantity, setStockAction?.status],
    ['update_stock', 'set', 8, 'pending_confirmation'],
  );

  assert.equal(detectDirectCommand('จัดคลังน้ำมันเครื่องกับยางนอกให้เหมาะสม'), null,
    'ambiguous/free-form inventory requests must remain outside the mutation path');
  assert.equal(detectDirectCommand('ตั้งสต็อก น้ำมันเครื่อง 4T 0.8L 1000000 ขวด'), null,
    'unsupported out-of-range quantities must not be clamped into a different command');

  const batchCategoryAndPriceCommand = await aiService.sendMessage({
    message: 'เปลี่ยนหมวดหมู่ของ ยางในจักรยาน เป็น จักรยาน · ยางใน; ตั้งราคาขายของ ผ้าเบรก Wave 110i เป็น 95 บาท; ตั้งราคาพร้อมบริการของ ผ้าเบรก Wave 110i เป็น 140 บาท',
    isOnline: false,
    offlineContext,
  });
  const batchCategoryAndPriceAction = parseActionFromText(batchCategoryAndPriceCommand.fullText).action;
  assert.deepEqual(
    batchCategoryAndPriceAction?.data.operations?.map((operation: any) => [operation.partName, operation.category, operation.sellPrice, operation.servicePrice]),
    [
      ['ยางในจักรยาน', 'จักรยาน · ยางใน', undefined, undefined],
      ['ผ้าเบรก Wave 110i', undefined, 95, undefined],
      ['ผ้าเบรก Wave 110i', undefined, undefined, 140],
    ],
  );
  assert.equal(batchCategoryAndPriceAction?.status, 'pending_confirmation');

  const inventoryAnswer = await aiService.sendMessage({
    message: 'สต็อกน้ำมันเครื่องเหลือกี่ขวด',
    isOnline: false,
    offlineContext,
  });
  assert.match(inventoryAnswer.fullText, /เหลือ 4 หน่วย/);
  assert.equal(parseActionFromText(inventoryAnswer.fullText).action, null);
  assert.match(answerOfflineIsan('สต็อกน้ำมันเครื่องเหลือกี่ขวด', offlineContext, 'ความรู้ชิ้นส่วนทั่วไป'), /เหลือ 4 หน่วย/);
  assert.match(
    answerOfflineIsan('[รถที่กำลังซ่อมหน้าร้าน: Wave 110i ทะเบียน 1กม 555] สต็อกน้ำมันเครื่องเหลือกี่ขวด', offlineContext),
    /เหลือ 4 หน่วย/,
  );

  const demandContext = {
    app: {
      inventory: {
        totalItems: 1,
        lowStockCount: 1,
        itemsComplete: true,
        salesWindowDays: 30,
        targetCoverageDays: 14,
        invoicesReviewed: 4,
        invoicesWithRecordedDeductions: 3,
        salesDataAvailable: true,
        items: [{
          name: 'น้ำมันเครื่อง 4T 0.8L', partNo: 'OIL-08', category: 'ของเหลว',
          stock: 3, minThreshold: 5, soldUnitsInWindow: 12, averageDailyDemand: 0.4,
          daysOfCover: 7.5, suggestedOrderQty: 3, isLowStock: true,
        }],
      },
    },
  };
  const demandAnswer = await aiService.sendMessage({
    message: 'สต็อกอะไรควรสั่งเพิ่ม',
    isOnline: false,
    offlineContext: demandContext,
  });
  assert.match(demandAnswer.fullText, /ใช้ 12 หน่วย\/30 วัน/);
  assert.match(demandAnswer.fullText, /พิจารณาเติม 3 หน่วย/);
  assert.equal(fetchCalls, 0, 'offline demand analysis must not call network');

  const demandReviewCommand = await aiService.sendMessage({
    message: 'ช่วยวิเคราะห์สต็อกและวางแผนสั่งซื้อ',
    isOnline: false,
    offlineContext: demandContext,
  });
  const demandReviewAction = parseActionFromText(demandReviewCommand.fullText).action;
  assert.deepEqual(
    [demandReviewAction?.type, demandReviewAction?.status, demandReviewAction?.data.includeDemandAnalysis],
    ['scan_low_stock', 'pending_confirmation', true],
  );

  const partialStockAnswer = await aiService.sendMessage({
    message: 'อะไหล่ไหนใกล้หมดบ้าง',
    isOnline: false,
    storeContext: {
      inventoryStats: {
        totalItems: 40,
        lowStockCount: 23,
        lowStock: [{ name: 'ผ้าเบรก Wave', partNo: 'BRK-01', stock: 1, minThreshold: 3 }],
        topItems: [],
      },
    },
  });
  assert.match(partialStockAnswer.fullText, /23 รายการ/);
  assert.match(partialStockAnswer.fullText, /รายชื่อที่แนบมาเป็นเพียงบางส่วน/);

  const missingInventoryAnswer = await aiService.sendMessage({
    message: 'อะไหล่ไหนใกล้หมดบ้าง',
    isOnline: false,
  });
  assert.doesNotMatch(missingInventoryAnswer.fullText, /ใกล้หมดจากคลังในเครื่อง 0 รายการ/);

  const offlineSyncAnswer = await aiService.sendMessage({
    message: 'สถานะซิงค์เป็นยังไง',
    isOnline: false,
    offlineContext: {
      ...offlineContext,
      app: {
        ...offlineContext.app,
        sync: { isOnline: false, pendingCount: 3, syncedCount: 5 },
      },
    },
  });
  assert.match(offlineSyncAnswer.fullText, /ออฟไลน์/);
  assert.match(offlineSyncAnswer.fullText, /ยังไม่ได้ส่งขึ้น Cloud Sync/);
  assert.equal(fetchCalls, 0);

  const openToolCommand = await aiService.sendMessage({
    message: 'เปิดคลังอะไหล่',
    isOnline: false,
    offlineContext,
  });
  const openToolAction = parseActionFromText(openToolCommand.fullText).action;
  assert.deepEqual([openToolAction?.type, openToolAction?.data.tool], ['open_tool', 'inventory']);
  assert.equal(openToolAction?.status, 'pending_confirmation');
  assert.equal(fetchCalls, 0);

  assert.equal(stripHiddenTags('Visible<!--SUGGESTIONS:["next"]'), 'Visible', 'unterminated hidden tags must not leak after a completed response');
  assert.equal(stripHiddenTags('Visible<!--RECOMMENDED_PARTS:[', true), 'Visible', 'partial hidden tags stay hidden while streaming');

  let apiRequestUrl = '';
  let apiRequestBody: Record<string, unknown> | null = null;
  let apiRequestHeaders: Headers | null = null;
  globalThis.fetch = (async (input, init) => {
    fetchCalls++;
    apiRequestUrl = String(input);
    apiRequestBody = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
    apiRequestHeaders = new Headers(init?.headers);
    const chunks = [
      'data: {"meta":{"source":"gemini",',
      '"model":"test-model","department":"general","departmentName":"คุยทั่วไป","grounded":true}}\r\n\r\n',
      'data:{"response":"รับ',
      'ทราบ"}\r\n',
      'data: [DONE]\r\n\r\n',
    ];
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const encoder = new TextEncoder();
        for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
        controller.close();
      },
    });
    return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
  }) as typeof fetch;
  let onlineMeta: AIResponseMeta | undefined;
  const onlineReply = await aiService.sendMessage({
    message: 'สวัสดี',
    isOnline: true,
    screenContext: {
      id: 'dashboard', title: 'ภาพรวมร้าน', focus: 'สรุปข้อมูลร้าน',
      facts: ['SCREEN_CUSTOMER_NAME_SENTINEL', 'SCREEN_PLATE_SENTINEL'],
    },
    storeContext: {
      activeJob: {
        bikeModel: 'Wave 110i',
        customerName: 'STORE_CUSTOMER_NAME_SENTINEL',
        phone: 'STORE_PHONE_SENTINEL',
        licensePlate: 'STORE_PLATE_SENTINEL',
        symptoms: 'เครื่องสะดุดตอนร้อน',
        status: 'repairing',
        notes: 'STORE_JOB_NOTE_SENTINEL',
        partsUsed: [{ id: 'PRIVATE_PART_ID_SENTINEL', name: 'หัวเทียน', quantity: 1, price: 80, cost: 50, note: 'PRIVATE_PART_NOTE_SENTINEL' }],
      },
      customers: [{ name: 'STORE_CUSTOMER_NAME_SENTINEL', phone: 'STORE_PHONE_SENTINEL', licensePlate: 'STORE_PLATE_SENTINEL' }],
      customersCount: 15,
      appointments: {
        today: 1,
        overdue: 0,
        next7Days: 2,
        upcoming: ['นัดรับรถเข้าอู่: APPOINTMENT_NAME_SENTINEL รถ Wave 110i ทะเบียน 1กข 1234 — พฤหัส 12 พ.ย. 2569 เวลา 09:00 น. (APPOINTMENT_NOTE_SENTINEL)'],
      },
      inventoryStats: {
        totalItems: 9,
        lowStockCount: 1,
        lowStock: [{ name: 'ผ้าเบรก', partNo: 'BRK-01', stock: 1, minThreshold: 2, sellPrice: 200 }],
        topItems: [],
      },
      privateExtra: 'PRIVATE_STORE_EXTRA_SENTINEL',
    },
    offlineContext: {
      ...offlineContext,
      app: {
        ...offlineContext.app,
        inventory: {
          ...demandContext.app.inventory,
          invoiceHistory: [{
            id: 'LOCAL_ARCHIVED_INVOICE_SENTINEL',
            title: 'LOCAL_INVOICE_TITLE_SENTINEL',
            details: 'LOCAL_INVOICE_DETAILS_SENTINEL',
            customerName: 'LOCAL_CUSTOMER_SENTINEL',
            deductedParts: [{ id: 'oil', name: 'น้ำมันเครื่อง', quantity: 99 }],
          }],
        },
      },
    } as any,
    onMeta: (value) => { onlineMeta = value; },
  });
  const serializedApiBody = JSON.stringify(apiRequestBody);
  const sentStoreContext = (apiRequestBody as any)?.storeContext;
  assert.equal(fetchCalls, 1, 'the online chat request reaches /api/chat once');
  assert.ok(apiRequestUrl.endsWith('/api/chat'));
  assert.equal('provider' in (apiRequestBody || {}), false, 'the client cannot choose or override the backend AI provider');
  assert.deepEqual([...new Headers(apiRequestHeaders).keys()].sort(), ['content-type'], 'chat sends no provider credential headers');
  assert.equal(onlineReply.aiSource, 'gemini');
  assert.equal(onlineReply.fullText, 'รับทราบ');
  assert.equal('offlineContext' in (apiRequestBody || {}), false, 'Local-0.1 context is not a /api/chat field');
  assert.doesNotMatch(serializedApiBody, /LOCAL_(?:ARCHIVED_INVOICE|INVOICE_TITLE|INVOICE_DETAILS|CUSTOMER)_SENTINEL/);
  assert.doesNotMatch(serializedApiBody, /invoiceHistory|deductedParts|PRIVATE_STORE_EXTRA_SENTINEL/);
  assert.doesNotMatch(serializedApiBody, /STORE_CUSTOMER_NAME_SENTINEL|STORE_PHONE_SENTINEL|STORE_PLATE_SENTINEL/);
  assert.doesNotMatch(serializedApiBody, /APPOINTMENT_NAME_SENTINEL|APPOINTMENT_NOTE_SENTINEL|PRIVATE_PART_NOTE_SENTINEL/);
  assert.doesNotMatch(serializedApiBody, /SCREEN_CUSTOMER_NAME_SENTINEL|SCREEN_PLATE_SENTINEL/);
  assert.equal(sentStoreContext.activeJob.bikeModel, 'Wave 110i', 'the online projection keeps useful repair context');
  assert.equal(sentStoreContext.activeJob.identityRedacted, true);
  assert.equal(sentStoreContext.activeJob.partsUsed[0].quantity, 1);
  assert.equal('customers' in sentStoreContext, false, 'bulk customer records never leave the device');
  assert.equal(sentStoreContext.customersCount, 15, 'an aggregate customer count is safe to retain');
  assert.deepEqual(sentStoreContext.appointments.upcoming, ['นัดรับรถเข้าอู่: พฤหัส 12 พ.ย. 2569 เวลา 09:00 น.']);
  assert.equal(sentStoreContext.appointments.identitiesRedacted, true);
  assert.deepEqual((apiRequestBody as any)?.screenContext.facts, [], 'live screen facts are omitted because they can contain customer identity');
  assert.equal(onlineMeta?.department, 'general', 'department metadata is forwarded to the UI');
  assert.equal(onlineMeta?.departmentName, 'คุยทั่วไป');
  assert.equal(onlineMeta?.grounded, true);
  assert.equal(onlineReply.aiModel, 'test-model');

  const legacyCredentialField = ['gemini', 'ApiKey'].join('');
  const staleCredential = `legacy-${'x'.repeat(40)}`;
  const legacyConfigReply = await aiService.sendMessage({
    message: 'ช่วยวิเคราะห์รถลูกค้าชื่อ PUBLIC_CUSTOMER_SENTINEL คุณวาสนา โทร 081-234-5678 ทะเบียน 1กข 1234 อีเมล owner-private@example.test',
    history: [{ role: 'user', content: 'ก่อนหน้านี้คุยกับ PUBLIC_CUSTOMER_SENTINEL เบอร์ 0812345678; โทรหาคุณวาสนา เบอร์ 087-111-2233' } as any],
    screenContext: { id: 'dashboard', title: 'PUBLIC_CUSTOMER_SENTINEL', focus: 'ทะเบียน 1กข 1234', facts: ['PUBLIC_CUSTOMER_SENTINEL'] },
    voicePhoneticContext: {
      rawTranscript: 'โทรหา PUBLIC_CUSTOMER_SENTINEL เบอร์ 081-234-5678 ทะเบียน 1กข 1234',
      normalizedText: 'โทรหา PUBLIC_CUSTOMER_SENTINEL เบอร์ 081-234-5678 ทะเบียน 1กข 1234',
      phoneticPinyin: 'PUBLIC_CUSTOMER_SENTINEL 081-234-5678',
      detectedHints: ['PRIVATE_VOICE_HINT_SENTINEL'],
      mode: 'hands-free',
    },
    centralKnowledge: [{ symptomPattern: 'PRIVATE_KB_SENTINEL', customerName: 'PUBLIC_CUSTOMER_SENTINEL' }],
    storeContext: {
      activeJob: {
        bikeModel: 'Honda Wave 110i',
        customerName: 'PUBLIC_CUSTOMER_SENTINEL',
        phone: '081-234-5678',
        licensePlate: '1กข 1234',
        symptoms: 'PRIVATE_SYMPTOM_SENTINEL',
      },
      customers: [{ name: 'PUBLIC_CUSTOMER_SENTINEL', phone: '081-234-5678', licensePlate: '1กข 1234' }],
    },
    isOnline: true,
    // Simulate an obsolete local preference; it must never become a credential or route override.
    config: { provider: 'external', [legacyCredentialField]: staleCredential } as any,
  });
  const serializedLegacyBody = JSON.stringify(apiRequestBody);
  assert.equal('provider' in (apiRequestBody || {}), false, 'legacy config cannot select another chat provider');
  assert.equal('history' in (apiRequestBody || {}), true, 'the Gemini request can keep the redacted history projection');
  assert.equal('screenContext' in (apiRequestBody || {}), true, 'the Gemini request can keep the minimized screen context');
  assert.equal('centralKnowledge' in (apiRequestBody || {}), true, 'the Gemini request can keep safe central knowledge');
  assert.doesNotMatch(serializedLegacyBody, /PUBLIC_CUSTOMER_SENTINEL|วาสนา|087-?111-?2233|PRIVATE_VOICE_HINT_SENTINEL/);
  assert.doesNotMatch(serializedLegacyBody, /081-?234-?5678|1กข\s*1234|owner-private@example\.test/);
  assert.equal((apiRequestBody as any)?.message.includes('[ชื่อลูกค้า]'), true, 'known customer identity is replaced before the Gemini request');
  assert.equal((apiRequestBody as any)?.storeContext.activeJob.bikeModel, 'Honda Wave 110i', 'the minimized repair context stays useful');
  assert.equal((apiRequestBody as any)?.storeContext.activeJob.symptoms, 'PRIVATE_SYMPTOM_SENTINEL', 'non-identifying technical repair symptoms remain useful');
  assert.equal((apiRequestBody as any)?.centralKnowledge[0]?.customerName, undefined, 'central knowledge strips customer-specific fields');
  assert.equal((apiRequestBody as any)?.centralKnowledge[0]?.symptomPattern, 'PRIVATE_KB_SENTINEL', 'safe, non-identifying repair knowledge remains useful');
  assert.deepEqual([...new Headers(apiRequestHeaders).keys()].sort(), ['content-type'], 'obsolete config never adds provider credentials to request headers');
  assert.equal(serializedLegacyBody.includes(staleCredential), false, 'obsolete credentials are not serialized into chat requests');
  assert.equal('model' in (apiRequestBody || {}), false, 'chat cannot choose a model');
  assert.equal(legacyConfigReply.aiSource, 'gemini');
  const originalSearchParts = biggoService.searchParts;
  const searchedQueries: string[] = [];
  try {
    (biggoService as any).searchParts = async (query: string) => {
      searchedQueries.push(query);
      return [];
    };
    globalThis.fetch = (async () => {
      fetchCalls++;
      const tag = `<!--RECOMMENDED_PARTS:${JSON.stringify(Array.from({ length: 12 }, (_, i) => `item-${i + 1}`))}-->`;
      const body = [
        `data: ${JSON.stringify({ meta: { source: 'unknown-provider', model: 'test-model' } })}`,
        `data: ${JSON.stringify({ response: `ผลค้นอะไหล่ ${tag}` })}`,
        'data: [DONE]',
        '',
      ].join('\n\n');
      return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
    }) as typeof fetch;
    await aiService.sendMessage({ message: 'ช่วยค้นหาอะไหล่', isOnline: true });
    assert.ok(searchedQueries.length <= 6, 'AI part tags must not trigger more market searches than the UI can display');
    assert.equal(searchedQueries.length, new Set(searchedQueries).size, 'duplicate AI part queries are searched once');
  } finally {
    (biggoService as any).searchParts = originalSearchParts;
  }

  console.log('aiService regression: offline actions/demand, fixed chat routing, SSE metadata, PII redaction, no credential leakage, and bounded parts lookup passed.');
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => {
    globalThis.fetch = originalFetch;
  });
