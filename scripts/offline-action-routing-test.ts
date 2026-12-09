import assert from 'node:assert/strict';
import { aiService } from '../src/services/aiService.ts';
import { parseActionFromText } from '../src/services/garageActionEngine.ts';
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

  console.log('Offline Local-0.1 routing: inventory answers, pending-confirmation commands, honest sync status, and no-network behavior pass.');
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => {
    globalThis.fetch = originalFetch;
  });
