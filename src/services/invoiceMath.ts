import type { BigGoPart, Customer, InventoryItem } from '../types';
import type { DeductedPartRecord, PaymentMethod, PaymentStatus, PendingSyncItem } from '../types/job';

export interface InvoiceCalculationInput {
  items: Array<{ price: number; cost?: number; quantity: number; type?: 'part' | 'labor' }>;
  discount?: number;
  deposit?: number;
  paymentMethod?: PaymentMethod;
}

export interface InvoiceCalculationResult {
  subtotal: number;
  partsTotal: number;
  laborTotal: number;
  discount: number;
  netTotal: number;
  costTotal: number;
  netProfit: number;
  paidAmount: number;
  balanceDue: number;
  paymentMethod: PaymentMethod;
  paymentStatus: Exclude<PaymentStatus, 'cancelled'>;
}

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: 'เงินสด',
  transfer: 'โอน/พร้อมเพย์',
  card: 'บัตร/QR เครดิต',
  credit: 'ค้างจ่าย/ลงบัญชี',
};

export type InventoryInvoicePriceMode = 'regular' | 'service';
export interface InventoryInvoicePrice {
  price: number;
  note?: string;
}

/** Resolve the selected inventory price without ever replacing the regular selling price. */
export function inventoryInvoicePrice(
  item: Pick<InventoryItem, 'sellPrice' | 'servicePrice'>,
  mode: InventoryInvoicePriceMode = 'regular',
): InventoryInvoicePrice {
  const servicePrice = Number(item.servicePrice);
  if (mode === 'service' && Number.isFinite(servicePrice) && servicePrice > 0) {
    return { price: servicePrice, note: 'รวมค่าบริการติดตั้ง/เปลี่ยนถ่ายแล้ว' };
  }
  return { price: Math.max(0, Number(item.sellPrice) || 0) };
}

export interface BigGoInvoiceLine {
  name: string;
  price: number;
  cost: number;
  type: 'part';
  partId?: string;
  partNo?: string;
  note?: string;
  source: 'biggo' | 'inventory';
}

/** Build the shared single/bulk invoice line, retaining shop stock identity and selected service pricing. */
export function bigGoPartInvoiceLine(
  part: Pick<BigGoPart, 'name' | 'price' | 'originalPrice' | 'partNo' | 'inventoryId' | 'servicePrice'>,
  inventoryItem?: Pick<InventoryItem, 'id' | 'sellPrice' | 'servicePrice' | 'costPrice'>,
  mode: InventoryInvoicePriceMode = 'regular',
): BigGoInvoiceLine {
  const pricing = inventoryInvoicePrice(
    inventoryItem || { sellPrice: Number(part.price) || 0, servicePrice: part.servicePrice },
    mode,
  );
  return {
    name: part.name,
    price: pricing.price,
    cost: inventoryItem?.costPrice ?? part.originalPrice ?? (part.price ? part.price * 0.75 : 0),
    type: 'part',
    partId: inventoryItem?.id || part.inventoryId,
    partNo: part.partNo,
    note: pricing.note,
    source: inventoryItem || part.inventoryId ? 'inventory' : 'biggo',
  };
}

export function calculateInvoiceTotals(input: InvoiceCalculationInput): InvoiceCalculationResult {
  const safeItems = Array.isArray(input.items) ? input.items : [];
  let partsTotal = 0;
  let laborTotal = 0;
  let costTotal = 0;

  for (const item of safeItems) {
    const qty = Math.max(1, Math.floor(Number(item.quantity) || 1));
    const unitPrice = Math.max(0, Number(item.price) || 0);
    const unitCost = Math.max(0, Number(item.cost) || 0);
    const lineTotal = unitPrice * qty;
    if (item.type === 'labor') {
      laborTotal += lineTotal;
    } else {
      partsTotal += lineTotal;
    }
    costTotal += unitCost * qty;
  }

  const subtotal = partsTotal + laborTotal;
  const rawDiscount = Math.max(0, Math.round(Number(input.discount) || 0));
  const discount = Math.min(subtotal, rawDiscount);
  const netTotal = Math.max(0, subtotal - discount);
  const netProfit = netTotal - costTotal;

  const paymentMethod: PaymentMethod = input.paymentMethod || 'cash';
  const rawDeposit = Math.max(0, Math.round(Number(input.deposit) || 0));

  let paidAmount: number;
  if (paymentMethod === 'credit') {
    paidAmount = Math.min(netTotal, rawDeposit);
  } else if (rawDeposit > 0) {
    paidAmount = Math.min(netTotal, rawDeposit);
  } else {
    paidAmount = netTotal;
  }

  const balanceDue = Math.max(0, netTotal - paidAmount);
  const paymentStatus: Exclude<PaymentStatus, 'cancelled'> =
    netTotal === 0
      ? 'paid'
      : balanceDue === 0
        ? 'paid'
        : paidAmount > 0
          ? 'partial'
          : 'unpaid';

  return {
    subtotal,
    partsTotal,
    laborTotal,
    discount,
    netTotal,
    costTotal,
    netProfit,
    paidAmount,
    balanceDue,
    paymentMethod,
    paymentStatus,
  };
}

function normalizePartText(value?: string): string {
  return (value || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function stripTrailingParen(value: string): string {
  return value.replace(/\s*\([^)]*\)\s*$/, '').trim();
}

function extractParenToken(value: string): string {
  const m = value.match(/\(([^)]+)\)\s*$/);
  if (!m) return '';
  const token = normalizePartText(m[1]);
  // Parenthetical descriptors such as "(แท้)" or "(4T)" are not part numbers.
  return /^[a-z0-9][a-z0-9._/-]{2,}$/i.test(token) && /[0-9-]/.test(token) ? token : '';
}

export function findMatchingInventoryItem(
  items: InventoryItem[],
  target: { id?: string; partNo?: string; name: string },
): InventoryItem | undefined {
  if (target.id) {
    const byId = items.find((i) => i.id === target.id);
    if (byId) return byId;
  }

  const explicitPartNo = normalizePartText(target.partNo);
  const parenPartNo = extractParenToken(target.name || '');
  const candidatePartNos = [explicitPartNo, parenPartNo].filter(Boolean);
  for (const pn of candidatePartNos) {
    const byPartNo = items.find((i) => normalizePartText(i.partNo) === pn);
    if (byPartNo) return byPartNo;
  }

  // ถ้าระบุ ID/PartNo มาแล้วแต่หาไม่เจอ ห้ามเดาจากชื่อ เพราะอาจตัดสต็อกคนละรุ่น/คนละรหัส
  if (target.id || candidatePartNos.length > 0) return undefined;

  const targetNorm = normalizePartText(target.name);
  if (!targetNorm) return undefined;

  const exactMatches = items.filter((i) => normalizePartText(i.name) === targetNorm);
  if (exactMatches.length === 1) return exactMatches[0];
  if (exactMatches.length > 1) return undefined;

  const targetBase = stripTrailingParen(targetNorm);
  if (!targetBase) return undefined;

  const baseMatches = items.filter((i) => {
    const itemNorm = normalizePartText(i.name);
    const itemBase = stripTrailingParen(itemNorm);
    return itemNorm === targetBase || itemBase === targetBase;
  });
  return baseMatches.length === 1 ? baseMatches[0] : undefined;
}

export interface StockDeltaRequest {
  id?: string;
  partNo?: string;
  name: string;
  /** ลบสต็อกให้ส่งค่าลบ (เช่น -2), คืนสต็อกให้ส่งค่าบวก (เช่น +2) */
  delta: number;
}

export interface StockShortfallWarning {
  id: string;
  name: string;
  requested: number;
  available: number;
}

export interface StockAdjustmentResult {
  nextItems: InventoryItem[];
  /** รายการที่ตัดสต็อกสำเร็จจริง (quantity > 0) */
  deducted: DeductedPartRecord[];
  /** รายการที่คืนสต็อกสำเร็จจริง (quantity > 0) */
  restored: DeductedPartRecord[];
  /** รายการที่สต็อกในคลังไม่พอตัดเต็มจำนวน */
  shortfalls: StockShortfallWarning[];
  /** ชื่อรายการที่ไม่พบในคลัง */
  unmatched: string[];
}

export function applyStockAdjustments(
  items: InventoryItem[],
  requests: StockDeltaRequest[],
  nowIso: string = new Date().toISOString(),
): StockAdjustmentResult {
  if (!Array.isArray(requests) || requests.length === 0) {
    return { nextItems: items, deducted: [], restored: [], shortfalls: [], unmatched: [] };
  }

  const netDeltas = new Map<string, number>();
  const unmatched: string[] = [];

  for (const req of requests) {
    const delta = Math.trunc(Number(req.delta) || 0);
    if (delta === 0) continue;
    const match = findMatchingInventoryItem(items, req);
    if (!match) {
      if (req.name?.trim()) unmatched.push(req.name.trim());
      continue;
    }
    netDeltas.set(match.id, (netDeltas.get(match.id) || 0) + delta);
  }

  if (netDeltas.size === 0) {
    return { nextItems: items, deducted: [], restored: [], shortfalls: [], unmatched };
  }

  const deducted: DeductedPartRecord[] = [];
  const restored: DeductedPartRecord[] = [];
  const shortfalls: StockShortfallWarning[] = [];

  const nextItems = items.map((item) => {
    const netDelta = netDeltas.get(item.id);
    if (!netDelta) return item;

    const currentStock = Math.max(0, Math.floor(Number(item.stock) || 0));
    const targetStock = currentStock + netDelta;
    const clampedStock = Math.max(0, targetStock);

    if (netDelta < 0) {
      const requested = Math.abs(netDelta);
      const actualDeducted = currentStock - clampedStock;
      if (actualDeducted > 0) {
        deducted.push({
          id: item.id,
          partNo: item.partNo,
          name: item.name,
          quantity: actualDeducted,
        });
      }
      if (currentStock < requested) {
        shortfalls.push({
          id: item.id,
          name: item.name,
          requested,
          available: currentStock,
        });
      }
    } else if (netDelta > 0) {
      restored.push({
        id: item.id,
        partNo: item.partNo,
        name: item.name,
        quantity: netDelta,
      });
    }

    return {
      ...item,
      stock: clampedStock,
      updatedAt: nowIso,
    };
  });

  return { nextItems, deducted, restored, shortfalls, unmatched };
}

export interface ParsedBackupPayload {
  valid: boolean;
  customers?: Customer[];
  inventory?: InventoryItem[];
  pendingItems?: PendingSyncItem[];
  counts: {
    customers: number;
    inventory: number;
    pendingItems: number;
  };
}

const MAX_BACKUP_RECORDS_PER_DATASET = 50_000;
const MAX_BACKUP_TEXT_FIELD_LENGTH = 200_000;
const MAX_BACKUP_IMAGE_DATA_LENGTH = 200_100;

function isBackupRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isBackupString(value: unknown, maxLength = MAX_BACKUP_TEXT_FIELD_LENGTH): value is string {
  return typeof value === 'string' && value.length <= maxLength;
}

function hasValidOptionalStringFields(record: Record<string, unknown>, keys: string[]): boolean {
  return keys.every((key) => !Object.prototype.hasOwnProperty.call(record, key) || isBackupString(record[key]));
}

function hasValidOptionalNumberFields(record: Record<string, unknown>, keys: string[]): boolean {
  return keys.every((key) => !Object.prototype.hasOwnProperty.call(record, key)
    || (typeof record[key] === 'number' && Number.isFinite(record[key])));
}

function hasValidOptionalNonNegativeNumberFields(record: Record<string, unknown>, keys: string[]): boolean {
  return keys.every((key) => !Object.prototype.hasOwnProperty.call(record, key)
    || (typeof record[key] === 'number' && Number.isFinite(record[key]) && record[key] >= 0));
}

function isBackupTimestamp(value: unknown): value is string {
  return isBackupString(value, 120) && value.trim().length > 0 && Number.isFinite(Date.parse(value));
}

function hasUniqueBackupIds(items: unknown[], validate: (item: unknown) => item is { id: string }): boolean {
  if (items.length > MAX_BACKUP_RECORDS_PER_DATASET) return false;
  const ids = new Set<string>();
  for (const item of items) {
    if (!validate(item) || ids.has(item.id)) return false;
    ids.add(item.id);
  }
  return true;
}

function isBackupCustomer(value: unknown): value is Customer {
  if (!isBackupRecord(value)) return false;
  return isBackupString(value.id, 256) && value.id.trim().length > 0
    && isBackupString(value.name, 500)
    && isBackupString(value.phone, 120)
    && isBackupString(value.licensePlate, 120)
    && isBackupString(value.bikeModel, 240)
    && typeof value.totalSpent === 'number' && Number.isFinite(value.totalSpent) && value.totalSpent >= 0
    && typeof value.repairCount === 'number' && Number.isFinite(value.repairCount) && value.repairCount >= 0
    && isBackupString(value.lastVisit, 120)
    && hasValidOptionalStringFields(value, ['notes', 'updatedAt']);
}

function isBackupInventoryItem(value: unknown): value is InventoryItem {
  if (!isBackupRecord(value)) return false;
  const validCostSource = value.costSource === undefined
    || value.costSource === 'purchase_invoice'
    || value.costSource === 'supplier_receipt'
    || value.costSource === 'owner_confirmed';
  const validCompatibleModels = value.compatibleModels === undefined
    || (Array.isArray(value.compatibleModels) && value.compatibleModels.every((model) => isBackupString(model, 240)));
  const validImage = value.imageDataUrl === undefined
    || (isBackupString(value.imageDataUrl, MAX_BACKUP_IMAGE_DATA_LENGTH)
      && (value.imageDataUrl === ''
        || /^data:image\/(?:png|jpe?g|webp|gif);base64,/i.test(value.imageDataUrl)
        || /^[A-Za-z0-9+/=\s]+$/.test(value.imageDataUrl)));

  return isBackupString(value.id, 256) && value.id.trim().length > 0
    && isBackupString(value.name, 500)
    && isBackupString(value.partNo, 240)
    && isBackupString(value.category, 240)
    && typeof value.stock === 'number' && Number.isFinite(value.stock) && value.stock >= 0
    && typeof value.minThreshold === 'number' && Number.isFinite(value.minThreshold) && value.minThreshold >= 0
    && typeof value.costPrice === 'number' && Number.isFinite(value.costPrice) && value.costPrice >= 0
    && typeof value.sellPrice === 'number' && Number.isFinite(value.sellPrice) && value.sellPrice >= 0
    && validCostSource
    && (value.costPriceKnown === undefined || typeof value.costPriceKnown === 'boolean')
    && hasValidOptionalNonNegativeNumberFields(value, ['servicePrice'])
    && hasValidOptionalStringFields(value, ['costReference', 'location', 'supplier', 'updatedAt'])
    && validCompatibleModels && validImage;
}

function isBackupPendingItem(value: unknown): value is PendingSyncItem {
  if (!isBackupRecord(value)) return false;
  const validTypes = ['repair_note', 'invoice', 'inventory_update', 'customer'];
  const validStatuses = ['sync_pending', 'synced', 'failed'];
  const validPaymentMethods = ['cash', 'transfer', 'credit', 'card'];
  const validPaymentStatuses = ['paid', 'partial', 'unpaid', 'cancelled'];
  const validRequiredTools = value.requiredTools === undefined
    || (Array.isArray(value.requiredTools) && value.requiredTools.every((tool) => {
      if (!isBackupRecord(tool)) return false;
      return isBackupString(tool.name, 500)
        && ['general', 'special', 'measuring', 'safety'].includes(String(tool.category))
        && ['essential', 'recommended', 'optional'].includes(String(tool.importance))
        && hasValidOptionalStringFields(tool, ['id', 'spec', 'tip'])
        && (tool.isPrepared === undefined || typeof tool.isPrepared === 'boolean');
    }));
  const validDeductedParts = value.deductedParts === undefined
    || (Array.isArray(value.deductedParts) && value.deductedParts.every((part) => {
      if (!isBackupRecord(part)) return false;
      return isBackupString(part.name, 500)
        && typeof part.quantity === 'number' && Number.isFinite(part.quantity) && part.quantity >= 0
        && hasValidOptionalStringFields(part, ['id', 'partNo']);
    }));
  const validInvoiceLines = value.items === undefined
    || (Array.isArray(value.items) && value.items.every((line) => {
      if (!isBackupRecord(line)) return false;
      return isBackupString(line.name, 500)
        && typeof line.price === 'number' && Number.isFinite(line.price) && line.price >= 0
        && hasValidOptionalNonNegativeNumberFields(line, ['quantity', 'cost'])
        && (line.type === undefined || line.type === 'part' || line.type === 'labor')
        && hasValidOptionalStringFields(line, ['id', 'partId', 'partNo', 'note']);
    }));
  const validImageUrl = value.imageUrl === undefined
    || (isBackupString(value.imageUrl, MAX_BACKUP_IMAGE_DATA_LENGTH)
      && (!value.imageUrl || /^data:image\/(?:png|jpe?g|webp|gif);base64,/i.test(value.imageUrl)));

  return isBackupString(value.id, 256) && value.id.trim().length > 0
    && validTypes.includes(String(value.type))
    && isBackupString(value.title, 500)
    && isBackupString(value.details)
    && isBackupTimestamp(value.createdAt)
    && validStatuses.includes(String(value.status))
    && hasValidOptionalStringFields(value, [
      'customerId', 'customerName', 'phone', 'licensePlate', 'bikeModel', 'updatedAt', 'syncedAt', 'error',
      'cancelledAt', 'cancelReason', 'billNo', 'source', 'imageUrl', 'realCause', 'visualObservation',
      'partName', 'partNo', 'diagramTitle',
    ])
    && hasValidOptionalNonNegativeNumberFields(value, [
      'amount', 'subtotal', 'discount', 'deposit', 'balanceDue', 'costTotal',
    ])
    && hasValidOptionalNumberFields(value, ['netProfit'])
    && (value.paymentMethod === undefined || validPaymentMethods.includes(String(value.paymentMethod)))
    && (value.paymentStatus === undefined || validPaymentStatuses.includes(String(value.paymentStatus)))
    && (value.billMode === undefined || value.billMode === 'shop' || value.billMode === 'own-parts')
    && (value.source === undefined || value.source === 'auto-bill' || value.source === 'manual' || value.source === 'visual-library')
    && (value.aiSuggested === undefined || typeof value.aiSuggested === 'boolean')
    && validRequiredTools && validDeductedParts && validInvoiceLines && validImageUrl;
}

function invalidBackupPayload(): ParsedBackupPayload {
  return { valid: false, counts: { customers: 0, inventory: 0, pendingItems: 0 } };
}

/** Validate the supported collections before they are used to replace local customer, stock or job data. */
export function parseBackupPayload(raw: unknown): ParsedBackupPayload {
  if (!isBackupRecord(raw)) return invalidBackupPayload();

  const hasCustomers = Object.prototype.hasOwnProperty.call(raw, 'customers');
  const hasInventory = Object.prototype.hasOwnProperty.call(raw, 'inventory');
  const hasInventoryItems = Object.prototype.hasOwnProperty.call(raw, 'inventoryItems');
  const hasPendingItems = Object.prototype.hasOwnProperty.call(raw, 'pendingItems');
  if (!hasCustomers && !hasInventory && !hasInventoryItems && !hasPendingItems) return invalidBackupPayload();

  if ((hasCustomers && !Array.isArray(raw.customers))
    || (hasInventory && !Array.isArray(raw.inventory))
    || (hasInventoryItems && !Array.isArray(raw.inventoryItems))
    || (hasInventory && hasInventoryItems)
    || (hasPendingItems && !Array.isArray(raw.pendingItems))) {
    return invalidBackupPayload();
  }

  const customerRecords = hasCustomers ? raw.customers as unknown[] : undefined;
  const inventoryRecords = hasInventory
    ? raw.inventory as unknown[]
    : hasInventoryItems
      ? raw.inventoryItems as unknown[]
      : undefined;
  const pendingRecords = hasPendingItems ? raw.pendingItems as unknown[] : undefined;

  if ((customerRecords && !hasUniqueBackupIds(customerRecords, isBackupCustomer))
    || (inventoryRecords && !hasUniqueBackupIds(inventoryRecords, isBackupInventoryItem))
    || (pendingRecords && !hasUniqueBackupIds(pendingRecords, isBackupPendingItem))) {
    return invalidBackupPayload();
  }

  return {
    valid: true,
    customers: customerRecords as Customer[] | undefined,
    inventory: inventoryRecords as InventoryItem[] | undefined,
    pendingItems: pendingRecords as PendingSyncItem[] | undefined,
    counts: {
      customers: customerRecords?.length ?? 0,
      inventory: inventoryRecords?.length ?? 0,
      pendingItems: pendingRecords?.length ?? 0,
    },
  };
}

/** เติมราคาทุนจากคลังอะไหล่ให้รายการอะไหล่ที่ยังไม่ระบุต้นทุน (cost <= 0) */
export function enrichInvoiceItemsWithInventoryCost<
  T extends { name: string; cost?: number; type?: 'part' | 'labor'; partId?: string; partNo?: string }
>(items: T[], inventoryItems: InventoryItem[]): T[] {
  if (!Array.isArray(items) || items.length === 0 || !Array.isArray(inventoryItems) || inventoryItems.length === 0) {
    return items;
  }
  return items.map((item) => {
    if (item.type === 'labor') return item;
    if (typeof item.cost === 'number' && item.cost > 0) return item;
    const match = findMatchingInventoryItem(inventoryItems, {
      id: item.partId,
      partNo: item.partNo,
      name: item.name,
    });
    if (!match || match.costPriceKnown !== true || !(Number(match.costPrice) > 0)) return item;
    return {
      ...item,
      cost: Number(match.costPrice),
      partId: item.partId || match.id,
      partNo: item.partNo || match.partNo,
    };
  });
}

export type DateRangePreset = 'today' | '7d' | '30d' | 'this_month' | 'last_month' | 'all' | 'custom';
export type SalesPaymentMethodFilter = 'all' | PaymentMethod;

export interface SalesFilterOptions {
  preset: DateRangePreset;
  startDate?: string;
  endDate?: string;
  paymentMethod?: SalesPaymentMethodFilter;
  now?: Date;
}

export interface InvoiceFinancialBreakdown {
  id: string;
  billNo?: string;
  title: string;
  customerName: string;
  bikeModel?: string;
  createdAt: string;
  timestamp: number;
  amount: number;
  discount: number;
  costTotal: number;
  netProfit: number;
  hasKnownCost: boolean;
  paidAmount: number;
  balanceDue: number;
  paymentMethod: PaymentMethod | 'unspecified';
  paymentStatus: PaymentStatus;
}

export interface SalesPeriodBucket {
  key: string;
  label: string;
  revenue: number;
  costTotal: number;
  netProfit: number;
  count: number;
}

export interface PaymentChannelSummary {
  method: PaymentMethod | 'unspecified';
  label: string;
  count: number;
  revenue: number;
  netProfit: number;
  sharePct: number;
}

export interface SalesAnalyticsResult {
  summary: {
    revenue: number;
    costTotal: number;
    netProfit: number;
    profitMarginPct: number;
    collectedTotal: number;
    receivableTotal: number;
    discountTotal: number;
    invoiceCount: number;
    cancelledCount: number;
    avgInvoiceValue: number;
    missingCostCount: number;
  };
  dailySeries: SalesPeriodBucket[];
  monthlySeries: SalesPeriodBucket[];
  paymentBreakdown: PaymentChannelSummary[];
  recentInvoices: InvoiceFinancialBreakdown[];
}

export function isInvoiceCandidate(item: PendingSyncItem): boolean {
  return (item.type === 'invoice' || Number(item.amount) > 0) && Number(item.amount) > 0;
}

export function isBillCancelled(item: PendingSyncItem): boolean {
  return item.paymentStatus === 'cancelled' || Boolean(item.cancelledAt);
}

export function isBillActiveForSales(item: PendingSyncItem): boolean {
  return isInvoiceCandidate(item) && !isBillCancelled(item);
}

export function getInvoiceFinancials(item: PendingSyncItem): InvoiceFinancialBreakdown {
  const amount = Math.max(0, Math.round(Number(item.amount) || 0));
  const discount = Math.max(0, Math.round(Number(item.discount) || 0));
  const items = Array.isArray(item.items) ? item.items : [];

  let costTotal = 0;
  let hasKnownCost = false;

  if (typeof item.costTotal === 'number' && !Number.isNaN(item.costTotal)) {
    costTotal = Math.max(0, Math.round(item.costTotal));
    hasKnownCost = true;
  } else if (items.length > 0) {
    let anyPartMissingCost = false;
    for (const line of items) {
      const qty = Math.max(1, Math.floor(Number(line.quantity) || 1));
      const lineCost = Math.max(0, Number(line.cost) || 0);
      costTotal += lineCost * qty;
      if (line.type !== 'labor' && !(Number(line.cost) > 0)) {
        anyPartMissingCost = true;
      }
    }
    costTotal = Math.round(costTotal);
    hasKnownCost = !anyPartMissingCost;
  }

  const netProfit =
    typeof item.netProfit === 'number' && !Number.isNaN(item.netProfit)
      ? Math.round(item.netProfit)
      : amount - costTotal;

  const balanceDue =
    typeof item.balanceDue === 'number' && !Number.isNaN(item.balanceDue)
      ? Math.max(0, Math.min(amount, Math.round(item.balanceDue)))
      : item.paymentStatus === 'unpaid'
        ? amount
        : 0;
  const paidAmount = Math.max(0, amount - balanceDue);

  const paymentMethod: PaymentMethod | 'unspecified' = item.paymentMethod || 'unspecified';
  const paymentStatus: PaymentStatus =
    item.paymentStatus || (balanceDue === 0 ? 'paid' : paidAmount > 0 ? 'partial' : 'unpaid');

  const parsedAt = new Date(item.createdAt || '');
  const timestamp = Number.isNaN(parsedAt.getTime()) ? 0 : parsedAt.getTime();

  return {
    id: item.id,
    billNo: item.billNo,
    title: item.title || 'ใบเสร็จ/บิลซ่อม',
    customerName: item.customerName || 'ลูกค้าหน้าร้าน',
    bikeModel: item.bikeModel,
    createdAt: item.createdAt,
    timestamp,
    amount,
    discount,
    costTotal,
    netProfit,
    hasKnownCost,
    paidAmount,
    balanceDue,
    paymentMethod,
    paymentStatus,
  };
}

function parseLocalDateInput(dateStr?: string, endOfDay = false): number | null {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr.trim())) return null;
  const [y, m, d] = dateStr.trim().split('-').map(Number);
  const dt = endOfDay
    ? new Date(y, m - 1, d, 23, 59, 59, 999)
    : new Date(y, m - 1, d, 0, 0, 0, 0);
  return Number.isNaN(dt.getTime()) ? null : dt.getTime();
}

export function resolveDateRangeBounds(
  options: Pick<SalesFilterOptions, 'preset' | 'startDate' | 'endDate' | 'now'>,
): { startMs: number | null; endMs: number | null } {
  const now = options.now ? new Date(options.now) : new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const d = now.getDate();

  switch (options.preset) {
    case 'today': {
      return {
        startMs: new Date(y, m, d, 0, 0, 0, 0).getTime(),
        endMs: new Date(y, m, d, 23, 59, 59, 999).getTime(),
      };
    }
    case '7d': {
      return {
        startMs: new Date(y, m, d - 6, 0, 0, 0, 0).getTime(),
        endMs: new Date(y, m, d, 23, 59, 59, 999).getTime(),
      };
    }
    case '30d': {
      return {
        startMs: new Date(y, m, d - 29, 0, 0, 0, 0).getTime(),
        endMs: new Date(y, m, d, 23, 59, 59, 999).getTime(),
      };
    }
    case 'this_month': {
      return {
        startMs: new Date(y, m, 1, 0, 0, 0, 0).getTime(),
        endMs: new Date(y, m + 1, 0, 23, 59, 59, 999).getTime(),
      };
    }
    case 'last_month': {
      return {
        startMs: new Date(y, m - 1, 1, 0, 0, 0, 0).getTime(),
        endMs: new Date(y, m, 0, 23, 59, 59, 999).getTime(),
      };
    }
    case 'custom': {
      let startMs = parseLocalDateInput(options.startDate, false);
      let endMs = parseLocalDateInput(options.endDate, true);
      if (startMs !== null && endMs !== null && startMs > endMs) {
        const tmp = startMs;
        startMs = parseLocalDateInput(options.endDate, false);
        endMs = parseLocalDateInput(options.startDate, true);
        void tmp;
      }
      return { startMs, endMs };
    }
    case 'all':
    default:
      return { startMs: null, endMs: null };
  }
}

export function computeSalesAnalytics(
  pendingItems: PendingSyncItem[],
  options: SalesFilterOptions,
): SalesAnalyticsResult {
  const { startMs, endMs } = resolveDateRangeBounds(options);
  const methodFilter = options.paymentMethod || 'all';

  let cancelledCount = 0;
  const matched: InvoiceFinancialBreakdown[] = [];

  for (const item of pendingItems || []) {
    if (!isInvoiceCandidate(item)) continue;
    const fin = getInvoiceFinancials(item);
    if (!fin.timestamp) continue;
    if (startMs !== null && fin.timestamp < startMs) continue;
    if (endMs !== null && fin.timestamp > endMs) continue;
    if (methodFilter !== 'all' && fin.paymentMethod !== methodFilter) continue;

    if (isBillCancelled(item)) {
      cancelledCount += 1;
      continue;
    }
    matched.push(fin);
  }

  matched.sort((a, b) => a.timestamp - b.timestamp);

  let revenue = 0;
  let costTotal = 0;
  let netProfit = 0;
  let collectedTotal = 0;
  let receivableTotal = 0;
  let discountTotal = 0;
  let missingCostCount = 0;

  const dailyMap = new Map<string, SalesPeriodBucket>();
  const monthlyMap = new Map<string, SalesPeriodBucket>();
  const channelMap = new Map<
    PaymentMethod | 'unspecified',
    { count: number; revenue: number; netProfit: number }
  >([
    ['cash', { count: 0, revenue: 0, netProfit: 0 }],
    ['transfer', { count: 0, revenue: 0, netProfit: 0 }],
    ['card', { count: 0, revenue: 0, netProfit: 0 }],
    ['credit', { count: 0, revenue: 0, netProfit: 0 }],
    ['unspecified', { count: 0, revenue: 0, netProfit: 0 }],
  ]);

  for (const inv of matched) {
    revenue += inv.amount;
    costTotal += inv.costTotal;
    netProfit += inv.netProfit;
    collectedTotal += inv.paidAmount;
    receivableTotal += inv.balanceDue;
    discountTotal += inv.discount;
    if (!inv.hasKnownCost) missingCostCount += 1;

    const dt = new Date(inv.timestamp);
    const yyyy = dt.getFullYear();
    const mm = String(dt.getMonth() + 1).padStart(2, '0');
    const dd = String(dt.getDate()).padStart(2, '0');
    const dayKey = `${yyyy}-${mm}-${dd}`;
    const monthKey = `${yyyy}-${mm}`;

    const dayLabel = dt.toLocaleDateString('th-TH', { day: 'numeric', month: 'short' });
    const monthLabel = dt.toLocaleDateString('th-TH', { month: 'short', year: '2-digit' });

    const dBucket = dailyMap.get(dayKey) || {
      key: dayKey,
      label: dayLabel,
      revenue: 0,
      costTotal: 0,
      netProfit: 0,
      count: 0,
    };
    dBucket.revenue += inv.amount;
    dBucket.costTotal += inv.costTotal;
    dBucket.netProfit += inv.netProfit;
    dBucket.count += 1;
    dailyMap.set(dayKey, dBucket);

    const mBucket = monthlyMap.get(monthKey) || {
      key: monthKey,
      label: monthLabel,
      revenue: 0,
      costTotal: 0,
      netProfit: 0,
      count: 0,
    };
    mBucket.revenue += inv.amount;
    mBucket.costTotal += inv.costTotal;
    mBucket.netProfit += inv.netProfit;
    mBucket.count += 1;
    monthlyMap.set(monthKey, mBucket);

    const ch = channelMap.get(inv.paymentMethod)!;
    ch.count += 1;
    ch.revenue += inv.amount;
    ch.netProfit += inv.netProfit;
  }

  const invoiceCount = matched.length;
  const profitMarginPct = revenue > 0 ? Math.round((netProfit / revenue) * 1000) / 10 : 0;
  const avgInvoiceValue = invoiceCount > 0 ? Math.round(revenue / invoiceCount) : 0;

  const channelOrder: Array<{ method: PaymentMethod | 'unspecified'; label: string }> = [
    { method: 'cash', label: PAYMENT_METHOD_LABELS.cash },
    { method: 'transfer', label: PAYMENT_METHOD_LABELS.transfer },
    { method: 'card', label: PAYMENT_METHOD_LABELS.card },
    { method: 'credit', label: PAYMENT_METHOD_LABELS.credit },
    { method: 'unspecified', label: 'ไม่ระบุช่องทาง (บิลเดิม)' },
  ];

  const paymentBreakdown: PaymentChannelSummary[] = channelOrder
    .filter(({ method }) => method !== 'unspecified' || (channelMap.get('unspecified')?.count || 0) > 0)
    .map(({ method, label }) => {
      const stats = channelMap.get(method)!;
      return {
        method,
        label,
        count: stats.count,
        revenue: stats.revenue,
        netProfit: stats.netProfit,
        sharePct: revenue > 0 ? Math.round((stats.revenue / revenue) * 100) : 0,
      };
    });

  return {
    summary: {
      revenue,
      costTotal,
      netProfit,
      profitMarginPct,
      collectedTotal,
      receivableTotal,
      discountTotal,
      invoiceCount,
      cancelledCount,
      avgInvoiceValue,
      missingCostCount,
    },
    dailySeries: Array.from(dailyMap.values()).slice(-31),
    monthlySeries: Array.from(monthlyMap.values()).slice(-12),
    paymentBreakdown,
    recentInvoices: [...matched].reverse().slice(0, 20),
  };
}

