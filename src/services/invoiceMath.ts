import type { Customer, InventoryItem } from '../types';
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
  return m ? normalizePartText(m[1]) : '';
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

  const targetNorm = normalizePartText(target.name);
  if (!targetNorm) return undefined;

  const byExactName = items.find((i) => normalizePartText(i.name) === targetNorm);
  if (byExactName) return byExactName;

  const targetBase = stripTrailingParen(targetNorm);
  if (!targetBase) return undefined;

  return items.find((i) => {
    const itemNorm = normalizePartText(i.name);
    const itemBase = stripTrailingParen(itemNorm);
    return itemNorm === targetBase || itemBase === targetBase;
  });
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

export function parseBackupPayload(raw: unknown): ParsedBackupPayload {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, counts: { customers: 0, inventory: 0, pendingItems: 0 } };
  }
  const obj = raw as Record<string, unknown>;
  const customers = Array.isArray(obj.customers) ? (obj.customers as Customer[]) : undefined;
  const inventory = Array.isArray(obj.inventory)
    ? (obj.inventory as InventoryItem[])
    : Array.isArray(obj.inventoryItems)
      ? (obj.inventoryItems as InventoryItem[])
      : undefined;
  const pendingItems = Array.isArray(obj.pendingItems) ? (obj.pendingItems as PendingSyncItem[]) : undefined;

  const valid = Boolean(customers || inventory || pendingItems);
  return {
    valid,
    customers,
    inventory,
    pendingItems,
    counts: {
      customers: customers?.length ?? 0,
      inventory: inventory?.length ?? 0,
      pendingItems: pendingItems?.length ?? 0,
    },
  };
}
