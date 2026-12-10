import assert from 'node:assert/strict';
import { aiService } from '../src/services/aiService.ts';
import { detectDirectCommand, parseActionFromText } from '../src/services/garageActionEngine.ts';
import { answerOfflineIsan } from '../src/lib/offlineIsanAi.ts';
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

  let apiRequestUrl = '';
  let apiRequestBody: Record<string, unknown> | null = null;
  globalThis.fetch = (async (input, init) => {
    fetchCalls++;
    apiRequestUrl = String(input);
    apiRequestBody = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
    return new Response(
      'data: {"meta":{"source":"gemini","model":"test-model"}}\n\n'
        + 'data: {"response":"รับทราบ"}\n\n'
        + 'data: [DONE]\n\n',
      { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
    );
  }) as typeof fetch;
  const onlineReply = await aiService.sendMessage({
    message: 'สวัสดี',
    isOnline: true,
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
  });
  const serializedApiBody = JSON.stringify(apiRequestBody);
  assert.equal(fetchCalls, 1, 'the generic online request reaches the API once');
  assert.ok(apiRequestUrl.endsWith('/api/chat'));
  assert.equal(onlineReply.fullText, 'รับทราบ');
  assert.equal('offlineContext' in (apiRequestBody || {}), false, 'Local-0.1 context is not a /api/chat field');
  assert.doesNotMatch(serializedApiBody, /LOCAL_(?:ARCHIVED_INVOICE|INVOICE_TITLE|INVOICE_DETAILS|CUSTOMER)_SENTINEL/);
  assert.doesNotMatch(serializedApiBody, /invoiceHistory|deductedParts/);

  console.log('Offline Local-0.1 routing: invoice-based demand, confirmation actions, no-network behavior, and online API privacy boundary pass.');
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => {
    globalThis.fetch = originalFetch;
  });
