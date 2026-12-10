import type { InventoryItem } from '../types';
import type { InventoryAutoPriceMode, InventoryMutationOperation, InventoryStockMode } from '../types/chat';
import { detectShopVehicle, normShop, SHOP_PRICE_LIST, type ShopVehicle } from './shopPriceList';

export interface ShopInventoryDefaults {
  vehicleType: ShopVehicle;
  category: string;
  catalogName?: string;
  sellPrice?: number;
  servicePrice?: number;
}

export interface InventoryMutationChange {
  operationIndex: number;
  partName: string;
  itemId: string;
  created: boolean;
  before?: InventoryItem;
  after: InventoryItem;
  shortfall?: { requested: number; available: number };
}

export interface InventoryMutationIssue {
  operationIndex: number;
  partName: string;
  reason: 'not_found' | 'ambiguous' | 'no_change';
  message: string;
  before?: InventoryItem;
}

export interface InventoryMutationResult {
  nextItems: InventoryItem[];
  changes: InventoryMutationChange[];
  issues: InventoryMutationIssue[];
  warnings: string[];
}

interface MatchResult {
  item?: InventoryItem;
  ambiguous: boolean;
}

const VEHICLE_LABEL: Record<ShopVehicle, string> = {
  motorcycle: 'มอเตอร์ไซค์',
  bicycle: 'จักรยาน',
  ebike: 'อีไบค์',
};

function compact(value: string): string {
  return normShop(value).replace(/[()\[\]{}._/\\-]/g, '');
}

function inferCategory(partName: string, vehicleType: ShopVehicle): string {
  const text = compact(partName);
  const category = /น้ำมันเบรก/.test(text)
    ? 'เบรก'
    : /น้ำมันเครื่อง|น้ำมันเกียร์|น้ำมันเฟืองท้าย|น้ำยาหม้อน้ำ/.test(text)
      ? 'น้ำมันเครื่อง'
      : /ยางใน/.test(text)
        ? 'ยางใน'
        : /ยางนอก/.test(text)
          ? 'ยางนอก'
          : /ยาง/.test(text)
            ? 'ยาง'
            : /โซ่|สเตอร์/.test(text)
              ? 'โซ่-สเตอร์'
              : /เบรก|ผ้าเบรก/.test(text)
                ? 'เบรก'
                : 'ทั่วไป';
  return `${VEHICLE_LABEL[vehicleType]} · ${category}`;
}

function scoreCatalogEntry(partName: string, entry: (typeof SHOP_PRICE_LIST)[number]): number {
  const query = compact(partName);
  if (!query) return -1;
  const terms = [entry.name, ...entry.keywords]
    .map(compact)
    .filter((term) => term.length >= 3 && query.includes(term));
  return terms.length ? Math.max(...terms.map((term) => term.length)) : -1;
}

function getCatalogPart(partName: string, vehicleType: ShopVehicle) {
  const ranked = SHOP_PRICE_LIST
    .filter((entry) => entry.vehicleType === vehicleType && entry.kind === 'part')
    .map((entry) => ({ entry, score: scoreCatalogEntry(partName, entry) }))
    .filter((candidate) => candidate.score >= 0)
    .sort((a, b) => b.score - a.score || a.entry.defaultPrice - b.entry.defaultPrice);
  if (!ranked.length) return undefined;

  const bestScore = ranked[0].score;
  const best = ranked.filter((candidate) => candidate.score === bestScore);
  const sharedCategory = best.every((candidate) => candidate.entry.category === best[0].entry.category)
    ? best[0].entry.category
    : undefined;
  // A tie with different prices is not enough evidence to pick a shop price automatically.
  const sharedPrice = best.every((candidate) => candidate.entry.defaultPrice === best[0].entry.defaultPrice)
    ? best[0].entry.defaultPrice
    : undefined;
  return {
    entry: best.length === 1 ? best[0].entry : undefined,
    category: sharedCategory,
    sellPrice: sharedPrice,
  };
}

function getInstallationLaborPrice(partName: string, vehicleType: ShopVehicle, category: string): number | undefined {
  const labors = SHOP_PRICE_LIST.filter(
    (entry) => entry.vehicleType === vehicleType && entry.kind === 'labor' && entry.category === category,
  );
  if (!labors.length) return undefined;
  const ranked = labors
    .map((entry) => ({ entry, score: scoreCatalogEntry(partName, entry) }))
    .filter((candidate) => candidate.score >= 0)
    .sort((a, b) => b.score - a.score || a.entry.defaultPrice - b.entry.defaultPrice);
  if (ranked.length) {
    const bestScore = ranked[0].score;
    const best = ranked.filter((candidate) => candidate.score === bestScore);
    if (best.length === 1) return best[0].entry.defaultPrice;
    return undefined;
  }
  return labors.length === 1 ? labors[0].defaultPrice : undefined;
}

/**
 * Price/category suggestions come only from the shop's local price list. No market-price guesses.
 * Installation is included only when the catalog has an unambiguous labour entry.
 */
export function getShopInventoryDefaults(partName: string): ShopInventoryDefaults {
  const vehicleType = detectShopVehicle(partName);
  const part = getCatalogPart(partName, vehicleType);
  const category = part?.category || inferCategory(partName, vehicleType);
  const laborPrice = part?.sellPrice !== undefined && part.category
    ? getInstallationLaborPrice(partName, vehicleType, part.category)
    : undefined;
  return {
    vehicleType,
    category: `${VEHICLE_LABEL[vehicleType]} · ${category}`,
    catalogName: part?.entry?.name,
    sellPrice: part?.sellPrice,
    servicePrice: part?.sellPrice !== undefined && laborPrice !== undefined
      ? part.sellPrice + laborPrice
      : undefined,
  };
}

export function inventoryOperationsFromActionData(data: unknown): InventoryMutationOperation[] {
  if (!data || typeof data !== 'object') return [];
  const raw = data as Record<string, unknown>;
  if (Array.isArray(raw.operations)) {
    return raw.operations.filter((operation): operation is InventoryMutationOperation =>
      Boolean(operation && typeof operation === 'object' && typeof (operation as InventoryMutationOperation).partName === 'string'),
    );
  }
  if (typeof raw.partName !== 'string' || !raw.partName.trim()) return [];

  const legacyMode = raw.stockMode ?? raw.operation;
  const stockMode: InventoryStockMode | undefined = legacyMode === 'add' || legacyMode === 'deduct' || legacyMode === 'set'
    ? legacyMode
    : undefined;
  const autoPrice: InventoryAutoPriceMode | undefined = raw.autoPrice === 'catalog'
    ? 'catalog'
    : raw.autoPrice === 'fill_missing' || raw.autoPrice === true
      ? 'fill_missing'
      : undefined;
  return [{
    partName: raw.partName.trim(),
    stockMode,
    quantity: typeof raw.quantity === 'number' ? raw.quantity : undefined,
    unit: typeof raw.unit === 'string' ? raw.unit : undefined,
    category: typeof raw.category === 'string' ? raw.category : undefined,
    sellPrice: typeof raw.sellPrice === 'number' ? raw.sellPrice : undefined,
    servicePrice: typeof raw.servicePrice === 'number' ? raw.servicePrice : undefined,
    autoPrice,
    createIfMissing: raw.createIfMissing === true || stockMode === 'add',
  }];
}

function resolveInventoryItem(items: InventoryItem[], partName: string): MatchResult {
  const query = compact(partName);
  if (!query) return { ambiguous: false };

  const exact = items.filter((item) => compact(item.name) === query || compact(item.partNo || '') === query);
  if (exact.length === 1) return { item: exact[0], ambiguous: false };
  if (exact.length > 1) return { ambiguous: true };

  const nearby = query.length >= 4
    ? items.filter((item) => {
        const name = compact(item.name);
        const partNo = compact(item.partNo || '');
        return name.includes(query) || (query.includes(name) && name.length >= 4) || (partNo && partNo.includes(query));
      })
    : [];
  if (nearby.length === 1) return { item: nearby[0], ambiguous: false };
  if (nearby.length > 1) return { ambiguous: true };

  // Product aliases such as "ยางในจักรยาน" may have a canonical shop-catalog name.
  const canonicalName = getShopInventoryDefaults(partName).catalogName;
  if (canonicalName) {
    const canonical = compact(canonicalName);
    const canonicalMatches = items.filter((item) => compact(item.name) === canonical);
    if (canonicalMatches.length === 1) return { item: canonicalMatches[0], ambiguous: false };
    if (canonicalMatches.length > 1) return { ambiguous: true };
  }
  return { ambiguous: false };
}

function makeInventoryId(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? `inv-${crypto.randomUUID()}`
    : `inv-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function makePartNo(id: string, items: InventoryItem[]): string {
  const suffix = id.replace(/[^a-z0-9]/gi, '').slice(-8).toUpperCase() || Date.now().toString().slice(-8);
  const base = `BOT-${suffix}`;
  if (!items.some((item) => item.partNo === base)) return base;
  let counter = 2;
  while (items.some((item) => item.partNo === `${base}-${counter}`)) counter++;
  return `${base}-${counter}`;
}

function safeStock(value: unknown): number {
  const number = typeof value === 'string' ? Number(value) : Number(value);
  return Number.isFinite(number) && number >= 0 ? Math.min(999_999, Math.floor(number)) : 0;
}

function canCreate(operation: InventoryMutationOperation): boolean {
  return (operation.createIfMissing === true || (operation.stockMode === 'add' && operation.createIfMissing !== false))
    && operation.stockMode !== 'deduct'
    && (operation.stockMode !== undefined || operation.category !== undefined
      || operation.sellPrice !== undefined || operation.servicePrice !== undefined || operation.autoPrice !== undefined);
}

/** Apply a confirmed inventory action atomically; matching must be unique before any item is touched. */
export function applyInventoryMutationOperations(
  currentItems: InventoryItem[],
  operations: InventoryMutationOperation[],
  options: { now?: string; idFactory?: () => string } = {},
): InventoryMutationResult {
  const nextItems = [...currentItems];
  const changes: InventoryMutationChange[] = [];
  const issues: InventoryMutationIssue[] = [];
  const warnings: string[] = [];
  const now = options.now || new Date().toISOString();
  const idFactory = options.idFactory || makeInventoryId;

  for (const [operationIndex, operation] of operations.slice(0, 20).entries()) {
    const partName = typeof operation.partName === 'string' ? operation.partName.trim().slice(0, 120) : '';
    if (!partName) continue;
    const resolved = resolveInventoryItem(nextItems, partName);
    if (resolved.ambiguous) {
      issues.push({
        operationIndex,
        partName,
        reason: 'ambiguous',
        message: `ชื่อ “${partName}” ตรงกับหลายรายการ จึงยังไม่แก้ข้อมูล — โปรดระบุชื่อเต็มหรือ Part No.`,
      });
      continue;
    }

    const defaults = operation.autoPrice ? getShopInventoryDefaults(partName) : undefined;
    if (!resolved.item) {
      if (!canCreate(operation)) {
        issues.push({
          operationIndex,
          partName,
          reason: 'not_found',
          message: `ไม่พบ “${partName}” ในคลัง จึงยังไม่เปลี่ยนรายการเดิม`,
        });
        continue;
      }
      const id = idFactory();
      const initialStock = operation.stockMode === 'set'
        ? safeStock(operation.quantity)
        : operation.stockMode === 'add'
          ? safeStock(operation.quantity)
          : 0;
      const item: InventoryItem = {
        id,
        name: partName,
        partNo: makePartNo(id, nextItems),
        category: operation.category?.trim() || defaults?.category || inferCategory(partName, detectShopVehicle(partName)),
        stock: initialStock,
        minThreshold: 2,
        costPrice: 0,
        costPriceKnown: false,
        sellPrice: operation.sellPrice ?? defaults?.sellPrice ?? 0,
        servicePrice: operation.servicePrice ?? defaults?.servicePrice,
        updatedAt: now,
      };
      nextItems.unshift(item);
      changes.push({ operationIndex, partName, itemId: item.id, created: true, after: item });
      if (operation.autoPrice && defaults?.sellPrice === undefined) {
        warnings.push(`ไม่พบราคาขายที่ตรงรายการ “${partName}” ในตารางร้าน จึงใช้ราคา 0 ไว้ก่อน`);
      }
      if (operation.autoPrice && defaults?.servicePrice === undefined) {
        warnings.push(`ไม่มีค่าแรงติดตั้งที่ยืนยันได้สำหรับ “${partName}” จึงยังไม่ตั้งราคาพร้อมติดตั้ง`);
      }
      continue;
    }

    const index = nextItems.findIndex((item) => item.id === resolved.item!.id);
    if (index < 0) continue;
    const before = nextItems[index];
    const updated: InventoryItem = { ...before };
    let shortfall: InventoryMutationChange['shortfall'];

    if (operation.stockMode && operation.quantity !== undefined) {
      const requested = safeStock(operation.quantity);
      const currentStock = safeStock(before.stock);
      if (operation.stockMode === 'add') {
        updated.stock = Math.min(999_999, currentStock + requested);
      } else if (operation.stockMode === 'deduct') {
        updated.stock = Math.max(0, currentStock - requested);
        if (requested > currentStock) shortfall = { requested, available: currentStock };
      } else {
        updated.stock = requested;
      }
    }

    if (operation.category !== undefined) updated.category = operation.category.trim().slice(0, 80);
    else if (defaults?.category && operation.autoPrice === 'catalog') updated.category = defaults.category;
    else if (defaults?.category && operation.autoPrice === 'fill_missing'
      && (!before.category || /^(?:ทั่วไป|อะไหล่ทั่วไป)$/i.test(before.category.trim()))) {
      updated.category = defaults.category;
    }

    const shouldApplyCatalog = operation.autoPrice === 'catalog';
    const shouldFillCatalog = operation.autoPrice === 'fill_missing';
    if (operation.sellPrice !== undefined) updated.sellPrice = operation.sellPrice;
    else if (defaults?.sellPrice !== undefined && (shouldApplyCatalog || (shouldFillCatalog && (!Number.isFinite(Number(before.sellPrice)) || Number(before.sellPrice) <= 0)))) {
      updated.sellPrice = defaults.sellPrice;
    }
    if (operation.servicePrice !== undefined) updated.servicePrice = operation.servicePrice;
    else if (defaults?.servicePrice !== undefined && (shouldApplyCatalog || (shouldFillCatalog && (!Number.isFinite(Number(before.servicePrice)) || Number(before.servicePrice) <= 0)))) {
      updated.servicePrice = defaults.servicePrice;
    }

    const changed = updated.stock !== before.stock
      || updated.category !== before.category
      || updated.sellPrice !== before.sellPrice
      || updated.servicePrice !== before.servicePrice;
    if (!changed) {
      issues.push({ operationIndex, partName, reason: 'no_change', message: `“${partName}” ไม่มีข้อมูลใหม่ให้บันทึก`, before });
      if (shortfall) warnings.push(`ตัด “${partName}” ไม่ครบ: ขอ ${shortfall.requested} แต่มี ${shortfall.available} หน่วย`);
      continue;
    }

    updated.updatedAt = now;
    nextItems[index] = updated;
    changes.push({ operationIndex, partName, itemId: updated.id, created: false, before, after: updated, shortfall });
    if (shortfall) warnings.push(`ตัด “${partName}” ไม่ครบ: ขอ ${shortfall.requested} แต่มี ${shortfall.available} หน่วย`);
    if (operation.autoPrice && defaults?.sellPrice === undefined) {
      warnings.push(`ไม่พบราคาขายที่ตรงรายการ “${partName}” ในตารางร้าน จึงคงราคาเดิม`);
    }
    if (operation.autoPrice && defaults?.servicePrice === undefined) {
      warnings.push(`ไม่มีค่าแรงติดตั้งที่ยืนยันได้สำหรับ “${partName}” จึงคงราคาพร้อมติดตั้งเดิม`);
    }
  }

  return { nextItems, changes, issues, warnings };
}
