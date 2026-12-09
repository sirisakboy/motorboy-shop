import type { InventoryItem } from '../types';
import type { PendingSyncItem } from '../types/job';
import { findMatchingInventoryItem } from './invoiceMath';

export interface InventoryBotSettings {
  /** Run a local stock review when the app is open and the interval has elapsed. */
  enabled: boolean;
  reviewEveryHours: number;
  salesWindowDays: number;
  targetCoverageDays: number;
}

export const INVENTORY_SALES_HISTORY_MAX_DAYS = 90;

export const DEFAULT_INVENTORY_BOT_SETTINGS: InventoryBotSettings = {
  enabled: false,
  reviewEveryHours: 24,
  salesWindowDays: 30,
  targetCoverageDays: 14,
};

export interface InventoryDemandItem {
  itemId: string;
  name: string;
  partNo?: string;
  category?: string;
  stock: number;
  minThreshold: number;
  soldUnits: number;
  saleInvoiceCount: number;
  averageDailyDemand: number;
  daysOfCover: number | null;
  targetStock: number;
  suggestedOrderQty: number;
  isLowStock: boolean;
}

export interface InventoryDemandCategory {
  category: string;
  soldUnits: number;
  itemCount: number;
}

export interface InventoryDemandReport {
  asOf: string;
  salesWindowDays: number;
  targetCoverageDays: number;
  invoicesReviewed: number;
  invoicesWithRecordedDeductions: number;
  matchedDeductionLines: number;
  unmatchedDeductionLines: number;
  soldUnits: number;
  salesDataAvailable: boolean;
  lowStockCount: number;
  /** All current inventory items with the same, auditable calculations. */
  items: InventoryDemandItem[];
  /** Items below their threshold or below the selected target coverage. */
  recommendations: InventoryDemandItem[];
  topSelling: InventoryDemandItem[];
  categoryDemand: InventoryDemandCategory[];
}

export interface InventoryDemandOptions {
  asOf?: string | Date;
  salesWindowDays?: number;
  targetCoverageDays?: number;
}

function positiveWhole(value: unknown, fallback: number, max: number): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) && parsed > 0
    ? Math.max(1, Math.min(max, Math.floor(parsed)))
    : fallback;
}

export function normalizeInventoryBotSettings(value: unknown): InventoryBotSettings {
  const raw = value && typeof value === 'object' ? value as Partial<InventoryBotSettings> : {};
  const allowedValue = (candidate: unknown, allowed: number[], fallback: number) => {
    const parsed = typeof candidate === 'number' ? candidate : Number(candidate);
    return allowed.includes(parsed) ? parsed : fallback;
  };
  return {
    enabled: raw.enabled === true,
    reviewEveryHours: allowedValue(raw.reviewEveryHours, [6, 12, 24], DEFAULT_INVENTORY_BOT_SETTINGS.reviewEveryHours),
    salesWindowDays: allowedValue(raw.salesWindowDays, [7, 30, INVENTORY_SALES_HISTORY_MAX_DAYS], DEFAULT_INVENTORY_BOT_SETTINGS.salesWindowDays),
    targetCoverageDays: allowedValue(raw.targetCoverageDays, [7, 14, 30], DEFAULT_INVENTORY_BOT_SETTINGS.targetCoverageDays),
  };
}

export function isInventoryBotDue(lastRunAt: string | null | undefined, now: number | Date, intervalHours: number): boolean {
  const nowMs = now instanceof Date ? now.getTime() : now;
  const lastMs = lastRunAt ? Date.parse(lastRunAt) : Number.NaN;
  const hours = positiveWhole(intervalHours, DEFAULT_INVENTORY_BOT_SETTINGS.reviewEveryHours, 168);
  if (!Number.isFinite(nowMs)) return false;
  if (!Number.isFinite(lastMs)) return true;
  return nowMs - lastMs >= hours * 60 * 60 * 1000;
}

/** Use sale creation time when available; archive time must never make an old invoice look recent. */
export function inventoryInvoiceTimestamp(invoice: PendingSyncItem): number {
  const created = Date.parse(invoice.createdAt || '');
  if (Number.isFinite(created)) return created;
  const updated = Date.parse(invoice.updatedAt || '');
  return Number.isFinite(updated) ? updated : Number.NaN;
}

function invoiceRevision(invoice: PendingSyncItem): number {
  const updated = Date.parse(invoice.updatedAt || '');
  const created = Date.parse(invoice.createdAt || '');
  return Number.isFinite(updated) ? updated : Number.isFinite(created) ? created : 0;
}

function uniqueInvoices(invoices: PendingSyncItem[]): PendingSyncItem[] {
  const byId = new Map<string, PendingSyncItem>();
  for (const invoice of invoices) {
    if (!invoice || invoice.type !== 'invoice' || typeof invoice.id !== 'string' || !invoice.id) continue;
    const previous = byId.get(invoice.id);
    if (!previous || invoiceRevision(invoice) > invoiceRevision(previous)) byId.set(invoice.id, invoice);
  }
  return Array.from(byId.values());
}

/**
 * Deterministic local demand review. It uses actual `deductedParts` captured on shop invoices,
 * ignores voided bills, and never infers demand from online catalogs or part names.
 */
export function analyzeInventoryDemand(
  inventory: InventoryItem[],
  invoiceHistory: PendingSyncItem[],
  options: InventoryDemandOptions = {},
): InventoryDemandReport {
  const asOfDate = options.asOf instanceof Date
    ? new Date(options.asOf.getTime())
    : options.asOf
      ? new Date(options.asOf)
      : new Date();
  const asOfMs = asOfDate.getTime();
  const safeAsOf = Number.isFinite(asOfMs) ? asOfDate : new Date();
  const safeAsOfMs = safeAsOf.getTime();
  const salesWindowDays = positiveWhole(options.salesWindowDays, DEFAULT_INVENTORY_BOT_SETTINGS.salesWindowDays, INVENTORY_SALES_HISTORY_MAX_DAYS);
  const targetCoverageDays = positiveWhole(options.targetCoverageDays, DEFAULT_INVENTORY_BOT_SETTINGS.targetCoverageDays, 365);
  const windowStartMs = safeAsOfMs - salesWindowDays * 24 * 60 * 60 * 1000;
  const soldByItem = new Map<string, { units: number; invoices: Set<string> }>();
  let invoicesReviewed = 0;
  let invoicesWithRecordedDeductions = 0;
  let matchedDeductionLines = 0;
  let unmatchedDeductionLines = 0;

  for (const invoice of uniqueInvoices(Array.isArray(invoiceHistory) ? invoiceHistory : [])) {
    if (invoice.paymentStatus === 'cancelled' || invoice.cancelledAt) continue;
    const createdAt = inventoryInvoiceTimestamp(invoice);
    if (!Number.isFinite(createdAt) || createdAt < windowStartMs || createdAt > safeAsOfMs) continue;
    invoicesReviewed += 1;

    const deductions = Array.isArray(invoice.deductedParts) ? invoice.deductedParts : [];
    let invoiceMatched = false;
    for (const deduction of deductions) {
      if (!deduction || typeof deduction.name !== 'string' || !deduction.name.trim()) continue;
      const quantity = Math.max(0, Math.floor(Number(deduction.quantity) || 0));
      if (quantity <= 0) continue;
      const match = findMatchingInventoryItem(inventory, {
        id: deduction.id,
        partNo: deduction.partNo,
        name: deduction.name,
      });
      if (!match) {
        unmatchedDeductionLines += 1;
        continue;
      }
      const current = soldByItem.get(match.id) || { units: 0, invoices: new Set<string>() };
      current.units += quantity;
      current.invoices.add(invoice.id);
      soldByItem.set(match.id, current);
      matchedDeductionLines += 1;
      invoiceMatched = true;
    }
    if (invoiceMatched) invoicesWithRecordedDeductions += 1;
  }

  const items: InventoryDemandItem[] = inventory.map((item) => {
    const movement = soldByItem.get(item.id);
    const soldUnits = movement?.units ?? 0;
    const averageDailyDemand = soldUnits / salesWindowDays;
    const stock = Math.max(0, Math.floor(Number(item.stock) || 0));
    const minThreshold = Math.max(0, Math.floor(Number(item.minThreshold) || 0));
    const isLowStock = stock <= minThreshold;
    const targetStock = Math.max(minThreshold, Math.ceil(averageDailyDemand * targetCoverageDays));
    const suggestedOrderQty = soldUnits > 0 ? Math.max(0, targetStock - stock) : 0;
    return {
      itemId: item.id,
      name: item.name,
      partNo: item.partNo || undefined,
      category: item.category || undefined,
      stock,
      minThreshold,
      soldUnits,
      saleInvoiceCount: movement?.invoices.size ?? 0,
      averageDailyDemand,
      daysOfCover: averageDailyDemand > 0 ? stock / averageDailyDemand : null,
      targetStock,
      suggestedOrderQty,
      isLowStock,
    };
  });

  const recommendations = items
    .filter((item) => item.isLowStock || item.suggestedOrderQty > 0)
    .sort((a, b) => {
      if (a.stock === 0 && b.stock !== 0) return -1;
      if (b.stock === 0 && a.stock !== 0) return 1;
      if (a.isLowStock !== b.isLowStock) return a.isLowStock ? -1 : 1;
      if (a.daysOfCover !== null && b.daysOfCover !== null && a.daysOfCover !== b.daysOfCover) {
        return a.daysOfCover - b.daysOfCover;
      }
      return b.suggestedOrderQty - a.suggestedOrderQty || b.soldUnits - a.soldUnits;
    });
  const topSelling = items
    .filter((item) => item.soldUnits > 0)
    .sort((a, b) => b.soldUnits - a.soldUnits || a.name.localeCompare(b.name))
    .slice(0, 8);
  const categoryTotals = new Map<string, { soldUnits: number; itemIds: Set<string> }>();
  for (const item of items) {
    if (item.soldUnits <= 0) continue;
    const category = item.category?.trim() || 'ไม่ระบุหมวด';
    const current = categoryTotals.get(category) || { soldUnits: 0, itemIds: new Set<string>() };
    current.soldUnits += item.soldUnits;
    current.itemIds.add(item.itemId);
    categoryTotals.set(category, current);
  }
  const categoryDemand = Array.from(categoryTotals.entries())
    .map(([category, summary]) => ({ category, soldUnits: summary.soldUnits, itemCount: summary.itemIds.size }))
    .sort((a, b) => b.soldUnits - a.soldUnits || a.category.localeCompare(b.category));

  return {
    asOf: safeAsOf.toISOString(),
    salesWindowDays,
    targetCoverageDays,
    invoicesReviewed,
    invoicesWithRecordedDeductions,
    matchedDeductionLines,
    unmatchedDeductionLines,
    soldUnits: items.reduce((sum, item) => sum + item.soldUnits, 0),
    salesDataAvailable: matchedDeductionLines > 0,
    lowStockCount: items.filter((item) => item.isLowStock).length,
    items,
    recommendations,
    topSelling,
    categoryDemand,
  };
}
