import assert from 'node:assert/strict';
import type { InventoryItem } from '../src/types';
import type { PendingSyncItem } from '../src/types/job';
import { answerOfflineIsan, offlineIsanProbe } from '../src/lib/offlineIsanAi';
import { extractNeutralKnowledge } from '../src/lib/centralKnowledgeService';
import { detectOfflineActionCard, parseActionFromText } from '../src/services/garageActionEngine';
import {
  analyzeInventoryDemand,
  DEFAULT_INVENTORY_BOT_SETTINGS,
  INVENTORY_SALES_HISTORY_MAX_DAYS,
  isInventoryBotDue,
  normalizeInventoryBotSettings,
} from '../src/services/inventoryPlanning';

const asOf = new Date('2026-11-12T00:00:00.000Z');
assert.equal(INVENTORY_SALES_HISTORY_MAX_DAYS, 90, 'archived invoice reads are bounded by the maximum selectable demand window');
const inventory: InventoryItem[] = [
  { id: 'oil', name: 'น้ำมันเครื่อง 4T', partNo: 'OIL-08', category: 'ของเหลว', stock: 3, minThreshold: 5, costPrice: 0, sellPrice: 100 },
  { id: 'plug', name: 'หัวเทียน NGK', partNo: 'NGK-01', category: 'ระบบไฟ', stock: 1, minThreshold: 2, costPrice: 0, sellPrice: 80 },
  { id: 'chain', name: 'โซ่สเตอร์', partNo: 'CH-01', category: 'ส่งกำลัง', stock: 10, minThreshold: 2, costPrice: 0, sellPrice: 500 },
];

function invoice(id: string, daysAgo: number, deductions: PendingSyncItem['deductedParts'], extra: Partial<PendingSyncItem> = {}): PendingSyncItem {
  return {
    id,
    type: 'invoice',
    title: `บิล ${id}`,
    details: '',
    createdAt: new Date(asOf.getTime() - daysAgo * 24 * 60 * 60 * 1000).toISOString(),
    status: 'synced',
    paymentStatus: 'paid',
    deductedParts: deductions,
    ...extra,
  };
}

const history = [
  invoice('oil-a', 10, [{ id: 'oil', name: 'น้ำมันเครื่อง 4T', partNo: 'OIL-08', quantity: 5 }]),
  invoice('oil-b', 20, [
    { id: 'oil', name: 'น้ำมันเครื่อง 4T', partNo: 'OIL-08', quantity: 7 },
    { id: 'plug', name: 'หัวเทียน NGK', partNo: 'NGK-01', quantity: 1 },
  ]),
  invoice('old', 40, [{ id: 'oil', name: 'น้ำมันเครื่อง 4T', partNo: 'OIL-08', quantity: 99 }]),
  invoice('voided', 3, [{ id: 'oil', name: 'น้ำมันเครื่อง 4T', partNo: 'OIL-08', quantity: 50 }], { paymentStatus: 'cancelled', cancelledAt: asOf.toISOString() }),
  invoice('unmatched', 2, [{ name: 'อะไหล่ที่ไม่อยู่ในคลัง', quantity: 2 }]),
  invoice('duplicate', 5, [{ id: 'plug', name: 'หัวเทียน NGK', partNo: 'NGK-01', quantity: 2 }]),
  invoice('duplicate', 5, [{ id: 'plug', name: 'หัวเทียน NGK', partNo: 'NGK-01', quantity: 4 }], { updatedAt: asOf.toISOString() }),
];

const report = analyzeInventoryDemand(inventory, history, {
  asOf,
  salesWindowDays: 30,
  targetCoverageDays: 14,
});

assert.equal(report.invoicesReviewed, 4, 'only current, non-cancelled invoices in the configured window are reviewed');
assert.equal(report.invoicesWithRecordedDeductions, 3, 'count invoices with at least one deduction matched to inventory');
assert.equal(report.matchedDeductionLines, 4, 'deduction evidence is matched by inventory identity');
assert.equal(report.unmatchedDeductionLines, 1, 'unmatched invoice parts are not guessed onto a stock item');
assert.equal(report.soldUnits, 17, 'voided/out-of-window/duplicate invoice quantities are excluded');
assert.equal(report.salesDataAvailable, true);

const oil = report.items.find((item) => item.itemId === 'oil')!;
assert.equal(oil.soldUnits, 12);
assert.equal(oil.stock, 3);
assert.equal(oil.minThreshold, 5);
assert.equal(oil.targetStock, 6, 'target stock uses max(minimum threshold, demand for target coverage)');
assert.equal(oil.suggestedOrderQty, 3);
assert.equal(oil.daysOfCover, 7.5);
assert.equal(oil.isLowStock, true);

const plug = report.items.find((item) => item.itemId === 'plug')!;
assert.equal(plug.soldUnits, 5, 'duplicate invoice IDs use their latest revision once');
assert.equal(plug.suggestedOrderQty, 2, 'suggested quantity covers the configured demand target and minimum threshold');
assert.deepEqual(report.categoryDemand[0], { category: 'ของเหลว', soldUnits: 12, itemCount: 1 });
assert.deepEqual(report.recommendations.map((item) => item.itemId), ['plug', 'oil']);

const privateInvoice = invoice('private-invoice', 1, [{ name: 'LOCAL_INVOICE_LINE_SENTINEL', quantity: 9 }], {
  title: 'LOCAL_INVOICE_TITLE_SENTINEL',
  details: 'LOCAL_INVOICE_DETAILS_SENTINEL',
  customerName: 'LOCAL_CUSTOMER_SENTINEL',
  amount: 98765,
  items: [{ name: 'LOCAL_INVOICE_LINE_SENTINEL', price: 999, quantity: 9 }],
});
const repairNote: PendingSyncItem = {
  id: 'repair-note',
  type: 'repair_note',
  title: 'บันทึกงานเบรก',
  details: 'เบรกดัง ผ้าเบรกสึก ต้องตรวจจานเบรก',
  symptoms: 'เบรกดัง ผ้าเบรกสึก',
  bikeModel: 'Wave 110i',
  createdAt: asOf.toISOString(),
  status: 'synced',
};
const neutralKnowledge = extractNeutralKnowledge([privateInvoice, repairNote], [], []);
assert.doesNotMatch(JSON.stringify(neutralKnowledge), /LOCAL_(?:INVOICE|CUSTOMER)_.*SENTINEL/);
assert.ok(neutralKnowledge.some((entry) => entry.source === 'weekly_distilled' && entry.symptomPattern.includes('เบรกดัง')),
  'shared neutral knowledge can still learn from repair notes without reading invoice rows');

// Archive time must not reset the invoice age: include recent archived sales inside the selected
// window, and ignore older archived sales even if weekly hygiene only archived them today.
const archivedAtCutoff = {
  ...invoice('archive-at-cutoff', 90, [{ id: 'oil', name: 'น้ำมันเครื่อง 4T', partNo: 'OIL-08', quantity: 2 }]),
  archivedAt: asOf.toISOString(),
};
const archivedOutsideWindow = {
  ...invoice('archive-outside-window', 91, [{ id: 'oil', name: 'น้ำมันเครื่อง 4T', partNo: 'OIL-08', quantity: 100 }]),
  archivedAt: asOf.toISOString(),
};
const archivedWindowReport = analyzeInventoryDemand(inventory, [archivedAtCutoff, archivedOutsideWindow], {
  asOf,
  salesWindowDays: 90,
  targetCoverageDays: 14,
});
assert.equal(archivedWindowReport.invoicesReviewed, 1, 'archive rows are aged by invoice date, not archivedAt');
assert.equal(archivedWindowReport.soldUnits, 2, 'archived invoices older than the maximum supported 90-day window are excluded');

const noDemand = analyzeInventoryDemand(inventory, [], { asOf, salesWindowDays: 30, targetCoverageDays: 14 });
assert.equal(noDemand.salesDataAvailable, false);
assert.equal(noDemand.lowStockCount, 2);
assert.equal(noDemand.recommendations.find((item) => item.itemId === 'oil')?.suggestedOrderQty, 0, 'no sales evidence means no invented purchase quantity');

assert.deepEqual(normalizeInventoryBotSettings({ enabled: true, reviewEveryHours: -1, salesWindowDays: 0, targetCoverageDays: 20 }), {
  enabled: true,
  reviewEveryHours: DEFAULT_INVENTORY_BOT_SETTINGS.reviewEveryHours,
  salesWindowDays: DEFAULT_INVENTORY_BOT_SETTINGS.salesWindowDays,
  targetCoverageDays: DEFAULT_INVENTORY_BOT_SETTINGS.targetCoverageDays,
});
assert.equal(isInventoryBotDue(null, asOf, 24), true);
assert.equal(isInventoryBotDue('2026-11-11T00:00:00.000Z', asOf, 24), true);
assert.equal(isInventoryBotDue('2026-11-11T12:00:00.000Z', asOf, 24), false);

const offlineContext = {
  app: {
    inventory: {
      totalItems: 3,
      lowStockCount: 2,
      itemsComplete: true,
      salesWindowDays: report.salesWindowDays,
      targetCoverageDays: report.targetCoverageDays,
      invoicesReviewed: report.invoicesReviewed,
      invoicesWithRecordedDeductions: report.invoicesWithRecordedDeductions,
      salesDataAvailable: report.salesDataAvailable,
      categoryDemand: report.categoryDemand,
      items: report.items.map((item) => ({
        name: item.name,
        partNo: item.partNo,
        category: item.category,
        stock: item.stock,
        minThreshold: item.minThreshold,
        soldUnitsInWindow: item.soldUnits,
        averageDailyDemand: item.averageDailyDemand,
        daysOfCover: item.daysOfCover,
        suggestedOrderQty: item.suggestedOrderQty,
        isLowStock: item.isLowStock,
      })),
    },
  },
};

const orderAnswer = answerOfflineIsan('สต็อกอะไรควรสั่งเพิ่ม', offlineContext);
assert.match(orderAnswer, /ใช้ 12 หน่วย\/30 วัน/);
assert.match(orderAnswer, /พิจารณาเติม 3 หน่วย/);
assert.match(orderAnswer, /ระยะเวลาซัพพลายเออร์/);
assert.equal(offlineIsanProbe('สต็อกอะไรควรสั่งเพิ่ม', offlineContext).grounded, true);
const categoryAnswer = answerOfflineIsan('หมวดไหนขายดี', offlineContext);
assert.match(categoryAnswer, /ของเหลว: 12 หน่วย/);
assert.match(categoryAnswer, /ระบบไฟ: 5 หน่วย/);

const missingSalesAnswer = answerOfflineIsan('ควรสต็อกหมวดไหน', {
  app: { inventory: { totalItems: 120, lowStockCount: 7, itemsComplete: false } },
});
assert.match(missingSalesAnswer, /120 รายการ/);
assert.match(missingSalesAnswer, /บ่ได้แปลว่าไม่มีความต้องการขาย/);
assert.doesNotMatch(missingSalesAnswer, /80%/);

const reviewCard = detectOfflineActionCard('ช่วยวิเคราะห์สต็อกและวางแผนสั่งซื้อ');
const parsedReviewCard = parseActionFromText(reviewCard?.marker || '').action;
assert.equal(parsedReviewCard?.type, 'scan_low_stock');
assert.equal(parsedReviewCard?.status, 'pending_confirmation');
assert.equal(parsedReviewCard?.data.includeDemandAnalysis, true);
assert.equal(detectOfflineActionCard('อะไหล่ไหนขายดีบ้าง')?.action ?? null, null, 'an information question does not become a mutating/action card');

console.log('Offline inventory planning: invoice-based demand, explainable suggestions, scheduled tasks, and pending-confirmation commands pass.');
