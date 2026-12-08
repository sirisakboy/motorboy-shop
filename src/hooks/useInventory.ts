import { applyStockAdjustments, type StockDeltaRequest, type StockAdjustmentResult } from '../services/invoiceMath';
import { useLocalStorage } from './useLocalStorage';
import { InventoryItem } from '../types';
import { shopPartsForSeed } from '../services/shopPriceList';
import { useEffect, useRef, useState } from 'react';
import { fetchInventoryCloud, fetchInventoryChangeCheckpoint, fetchInventoryChanges, loginInventoryCloud, logoutInventoryCloud, pushInventoryDeactivation, pushInventoryUpsert, InventoryCloudWriteError, toInventoryItem, type CloudInventoryRow } from '../services/inventoryCloud';
import { enqueueInventoryConflictReplacement, enqueueInventoryOperation, listInventoryOutbox, markInventoryOperationCompleted, markInventoryOperationConflict, markInventoryOperationFailed, markInventoryOperationResolved, markInventoryOperationSending, recoverInterruptedInventoryOperations, retryInventoryOperation } from '../lib/inventoryOutbox';

const VEHICLE_PREFIX: Record<string, string> = { motorcycle: 'M', bicycle: 'B', ebike: 'E' };
const VEHICLE_LABEL: Record<string, string> = { motorcycle: 'มอเตอร์ไซค์', bicycle: 'จักรยาน', ebike: 'อีไบค์' };

/**
 * สต็อกตั้งต้นจากตารางราคาร้าน — อะไหล่ทุกชิ้น stock 0 (ยังไม่รับของเข้าร้าน)
 * ราคาขาย = defaultPrice; ต้นทุนไม่ทราบจนกว่าจะยืนยันจากใบซื้อจริง
 */
function buildInitialInventory(): InventoryItem[] {
  const counters: Record<string, number> = {};
  return shopPartsForSeed().map((p) => {
    const prefix = VEHICLE_PREFIX[p.vehicleType] || 'X';
    counters[prefix] = (counters[prefix] || 0) + 1;
    const num = String(counters[prefix]).padStart(2, '0');
    return {
      id: `shop-${p.vehicleType}-${num}`,
      name: `${p.name}${p.unit ? ` (${p.unit})` : ''}`,
      partNo: `SHOP-${prefix}${num}`,
      category: `${VEHICLE_LABEL[p.vehicleType] || p.vehicleType} · ${p.category}`,
      stock: 0,
      minThreshold: 2,
      costPrice: 0,
      costPriceKnown: false,
      sellPrice: p.defaultPrice,
      location: 'รอรับเข้า',
    };
  });
}

export const INITIAL_INVENTORY: InventoryItem[] = buildInitialInventory();

export function useInventory() {
  // v3: คงข้อมูลในเครื่องไว้จนกว่าจะมีขั้นตอนเทียบและอนุมัติการนำเข้าข้อมูล
  const [items, setItems] = useLocalStorage<InventoryItem[]>('motorboy:inventory:v3', INITIAL_INVENTORY);

  const [cloudStatus, setCloudStatus] = useState<'disconnected' | 'connecting' | 'connected' | 'error'>('disconnected');
  const [cloudError, setCloudError] = useState('');
  const [cloudItems, setCloudItems] = useState<CloudInventoryRow[]>([]);
  const cloudIds = useRef<Set<string>>(new Set());
  const changeCursor = useRef<string | null>(null);
  const changePollInFlight = useRef(false);
  const cloudMutationBusyIds = useRef<Set<string>>(new Set());

  const acceptCloudSnapshot = (rows: CloudInventoryRow[]) => {
    cloudIds.current = new Set(rows.map((row) => row.id));
    // เก็บ snapshot แยกจาก LocalStorage: ห้ามเขียนทับข้อมูลเครื่องก่อนมีหน้าจอ reconciliation
    setCloudItems(rows);
  };

  const refreshCloud = async () => {
    setCloudStatus('connecting');
    setCloudError('');
    try {
      const checkpoint = await fetchInventoryChangeCheckpoint();
      const rows = await fetchInventoryCloud();
      changeCursor.current = checkpoint;
      acceptCloudSnapshot(rows);
      setCloudStatus('connected');
    } catch (error) {
      setCloudStatus('error');
      setCloudError(error instanceof Error ? error.message : 'เชื่อมต่อคลังกลางไม่สำเร็จ');
      throw error;
    }
  };

  const connectCloud = async (pin: string) => {
    setCloudStatus('connecting');
    setCloudError('');
    try {
      await loginInventoryCloud(pin);
      await refreshCloud();
    } catch (error) {
      setCloudStatus('error');
      setCloudError(error instanceof Error ? error.message : 'เข้าสู่ระบบคลังกลางไม่สำเร็จ');
      throw error;
    }
  };

  const publishCloudItem = async (id: string) => {
    if (cloudStatus !== 'connected') throw new Error('ต้องเชื่อมต่อคลังกลางก่อนส่งข้อมูล');
    const item = items.find((entry) => entry.id === id);
    if (!item) throw new Error('ไม่พบสินค้าในข้อมูลเครื่อง');
    if (item.stock !== 0) throw new Error('รอบนี้ส่งขึ้นคลาวด์ได้เฉพาะข้อมูลที่สต็อกเป็นศูนย์ เพื่อไม่ให้นำเข้าสต็อกเก่าโดยไม่มีหลักฐาน');
    if (cloudItems.some((row) => row.id === id)) throw new Error('สินค้านี้มีอยู่ในคลังกลางแล้ว กรุณาใช้ขั้นตอนเทียบข้อมูล');
    const pending = (await listInventoryOutbox()).find((entry) => entry.entityId === id && entry.status !== 'completed' && entry.status !== 'resolved');
    if (pending && pending.operation !== 'upsert') throw new Error('สินค้านี้มีรายการคลาวด์ชนิดอื่นค้างอยู่ กรุณาตรวจสอบก่อน');
    if (pending?.status === 'conflict' || pending?.status === 'sending') throw new Error('รายการเดิมยังต้องตรวจสอบก่อนส่งซ้ำ');
    const payload = {
      name: item.name, partNo: item.partNo || '', category: item.category || 'อะไหล่ทั่วไป',
      minThreshold: item.minThreshold, costPrice: item.costPriceKnown === true ? item.costPrice : null,
      costSource: item.costPriceKnown === true ? item.costSource || null : null,
      costReference: item.costPriceKnown === true ? item.costReference || null : null,
      sellPrice: item.sellPrice, location: item.location || null, supplier: item.supplier || null,
      compatibleModels: item.compatibleModels || [], stockDelta: 0,
    };
    const operation = pending || await enqueueInventoryOperation({ entityId: id, operation: 'upsert', payload, expectedVersion: null });
    if (operation.expectedVersion !== null || operation.payloadJson !== JSON.stringify(payload)) {
      throw new Error('รายการส่งขึ้นคลาวด์เดิมมีข้อมูลไม่ตรงกับปัจจุบัน กรุณาตรวจสอบก่อน');
    }
    const sending = await markInventoryOperationSending(operation.id);
    try {
      const result = await pushInventoryUpsert(sending);
      await markInventoryOperationCompleted(operation.id);
      try {
        const rows = await fetchInventoryCloud(); acceptCloudSnapshot(rows); setCloudStatus('connected'); setCloudError('');
      } catch { setCloudError('ส่งข้อมูลขึ้นคลาวด์สำเร็จแล้ว แต่รีเฟรชรายการไม่สำเร็จ กรุณากดรีเฟรชข้อมูล'); }
      return result;
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'ส่งข้อมูลขึ้นคลาวด์ไม่สำเร็จ';
      if (error instanceof InventoryCloudWriteError && error.conflict) await markInventoryOperationConflict(operation.id, reason);
      else await markInventoryOperationFailed(operation.id, reason);
      setCloudError(reason); throw error;
    }
  };
  const deactivateCloudItem = async (id: string, expectedVersion: number) => {
    if (cloudStatus !== 'connected') throw new Error('ต้องเชื่อมต่อคลังกลางก่อนปิดใช้งานสินค้า');
    const existing = (await listInventoryOutbox()).find((entry) => entry.entityId === id && entry.status !== 'completed' && entry.status !== 'resolved');
    if (existing && existing.operation !== 'deactivate') {
      throw new Error('สินค้านี้มีรายการซิงค์อื่นค้างอยู่ กรุณาตรวจสอบรายการเดิมก่อน');
    }
    if (existing?.status === 'conflict' || existing?.status === 'sending') {
      throw new Error('รายการปิดใช้งานเดิมยังต้องตรวจสอบก่อนส่งซ้ำ');
    }
    const operation = existing || await enqueueInventoryOperation({
      entityId: id, operation: 'deactivate', payload: {}, expectedVersion,
    });
    if (operation.expectedVersion !== expectedVersion) {
      throw new Error('เวอร์ชันที่ยืนยันไม่ตรงกับรายการค้างเดิม กรุณารีเฟรชและตรวจสอบก่อน');
    }
    const sending = await markInventoryOperationSending(operation.id);
    try {
      const result = await pushInventoryDeactivation(sending);
      await markInventoryOperationCompleted(operation.id);
      try {
        const rows = await fetchInventoryCloud();
        cloudIds.current = new Set(rows.map((row) => row.id));
        setCloudItems(rows);
        setCloudStatus('connected');
        setCloudError('');
      } catch {
        setCloudError('ปิดใช้งานบนคลาวด์สำเร็จแล้ว แต่รีเฟรชรายการไม่สำเร็จ กรุณากดรีเฟรชข้อมูล');
      }
      return result;
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'ปิดใช้งานบนคลาวด์ไม่สำเร็จ';
      if (error instanceof InventoryCloudWriteError && error.conflict) {
        await markInventoryOperationConflict(operation.id, reason);
      } else {
        await markInventoryOperationFailed(operation.id, reason);
      }
      setCloudError(reason);
      throw error;
    }
  };
  /** Explicitly retry one failed Outbox entry after checking its cloud preconditions. */
  const retryFailedInventoryOperation = async (id: string) => {
    if (cloudStatus !== 'connected') throw new Error('ต้องเชื่อมต่อคลังกลางก่อนตรวจสอบและส่งรายการซ้ำ');
    const operation = (await listInventoryOutbox()).find((entry) => entry.id === id);
    if (!operation || operation.status !== 'failed') {
      throw new Error('อนุญาตให้ส่งซ้ำเฉพาะรายการที่ล้มเหลวและผ่านการตรวจสอบแล้ว');
    }

    // Refresh the observed snapshot for the UI, but let the server resolve the
    // durable idempotency key before applying expectedVersion. A previous write may
    // already have committed even when this client never received its response.
    const latestRows = await fetchInventoryCloud();
    acceptCloudSnapshot(latestRows);

    await retryInventoryOperation(operation.id);
    const sending = await markInventoryOperationSending(operation.id);
    let committed = false;
    try {
      if (sending.operation === 'upsert') await pushInventoryUpsert(sending);
      else await pushInventoryDeactivation(sending);
      await markInventoryOperationCompleted(operation.id);
      committed = true;
      const rows = await fetchInventoryCloud();
      acceptCloudSnapshot(rows);
      setCloudStatus('connected');
      setCloudError('');
      return { id: operation.id, replayed: true };
    } catch (error) {
      if (!committed) {
        const reason = error instanceof Error ? error.message : 'ส่งรายการซ้ำไม่สำเร็จ';
        if (error instanceof InventoryCloudWriteError && error.conflict) {
          await markInventoryOperationConflict(operation.id, reason);
        } else {
          await markInventoryOperationFailed(operation.id, reason);
        }
      }
      throw error;
    }
  };

  /**
   * Resolve one conflict only after fetching the current D1 row.
   * "keep_cloud" closes the attempted local write; "use_attempted" creates a
   * new idempotency key against the latest version and sends only after owner action.
   */
  const resolveInventoryConflict = async (id: string, resolution: 'keep_cloud' | 'use_attempted') => {
    if (cloudStatus !== 'connected') throw new Error('ต้องเชื่อมต่อคลังกลางก่อนแก้ Conflict');
    const operation = (await listInventoryOutbox()).find((entry) => entry.id === id);
    if (!operation || operation.status !== 'conflict') {
      throw new Error('ไม่พบรายการ Conflict ที่รอการตรวจสอบ');
    }
    const latestRows = await fetchInventoryCloud();
    acceptCloudSnapshot(latestRows);
    const remote = latestRows.find((row) => row.id === operation.entityId && row.isActive);
    if (resolution === 'keep_cloud') {
      await markInventoryOperationResolved(operation.id);
      setItems((previous) => remote
        ? previous.map((item) => item.id === remote.id ? toInventoryItem(remote, item) : item)
        : previous.filter((item) => item.id !== operation.entityId));
      return { resolved: true, kept: 'cloud' as const };
    }
    if (operation.operation !== 'upsert') {
      throw new Error('รายการปิดใช้งานไม่สามารถนำกลับมาใช้เป็นการแก้ไขสินค้าได้');
    }
    if (!remote) throw new Error('ไม่พบสินค้า Active ในคลังกลาง จึงยัง Rebase รายการนี้ไม่ได้');
    let attempted: unknown;
    try { attempted = JSON.parse(operation.payloadJson); }
    catch { throw new Error('ข้อมูลที่พยายามส่งเดิมอ่านไม่ได้ กรุณาเก็บข้อมูลคลาวด์ไว้ก่อน'); }
    if (!attempted || typeof attempted !== 'object' || Array.isArray(attempted)) {
      throw new Error('ข้อมูลที่พยายามส่งเดิมไม่ถูกต้อง');
    }
    const payload = { ...(attempted as Record<string, unknown>) };
    delete payload.id;
    delete payload.expectedVersion;
    delete payload.idempotencyKey;
    if (typeof payload.stockDelta !== 'number' || !Number.isSafeInteger(payload.stockDelta)) {
      throw new Error('รายการเดิมไม่มี stock delta ที่ตรวจสอบได้');
    }
    const replacement = await enqueueInventoryConflictReplacement(operation.id, {
      entityId: operation.entityId,
      operation: 'upsert',
      payload,
      expectedVersion: remote.version,
    });
    const sending = await markInventoryOperationSending(replacement.id);
    let committed = false;
    try {
      await pushInventoryUpsert(sending);
      await markInventoryOperationCompleted(replacement.id);
      committed = true;
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'ส่งรายการที่แก้ Conflict ใหม่ไม่สำเร็จ';
      if (error instanceof InventoryCloudWriteError && error.conflict) {
        await markInventoryOperationConflict(replacement.id, reason);
      } else {
        await markInventoryOperationFailed(replacement.id, reason);
      }
      setCloudError(reason);
      throw error;
    }

    // A committed write must stay completed even if the follow-up snapshot fails.
    try {
      const rows = await fetchInventoryCloud();
      acceptCloudSnapshot(rows);
      const confirmed = rows.find((row) => row.id === replacement.entityId && row.isActive);
      if (confirmed) {
        setItems((previous) => previous.map((item) => item.id === confirmed.id
          ? toInventoryItem(confirmed, item)
          : item));
      }
      setCloudStatus('connected');
      setCloudError('');
      return { resolved: true, replacementId: replacement.id, refreshed: true };
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'รีเฟรชข้อมูลคลาวด์ไม่สำเร็จ';
      setCloudError(`บันทึกการแก้ Conflict บนคลาวด์แล้ว แต่รีเฟรชรายการไม่สำเร็จ: ${reason}`);
      return { resolved: true, replacementId: replacement.id, refreshed: false, committed };
    }
  };

  const disconnectCloud = async () => {
    try {
      await logoutInventoryCloud();
    } finally {
      cloudIds.current = new Set();
      changeCursor.current = null;
      setCloudItems([]);
      setCloudStatus('disconnected');
      setCloudError('');
    }
  };

  // Recover interrupted sends locally only; never retries or calls the cloud.
  useEffect(() => {
    void recoverInterruptedInventoryOperations().catch((error) => {
      console.warn('[Inventory Outbox] recovery skipped:', error);
    });
  }, []);

  // Establish a high-water mark before the first snapshot. Changes committed while
  // that snapshot is loading will be picked up by the feed poller below.
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const checkpoint = await fetchInventoryChangeCheckpoint();
        const rows = await fetchInventoryCloud();
        if (!active) return;
        changeCursor.current = checkpoint;
        cloudIds.current = new Set(rows.map((row) => row.id));
        setCloudItems(rows);
        setCloudStatus('connected');
        setCloudError('');
      } catch {
        // 401 means no owner session; preserve the existing local-only experience.
        if (active) setCloudStatus('disconnected');
      }
    })();
    return () => { active = false; };
  }, []);

  // Poll the append-only feed. Events refresh only the cloud snapshot; local
  // LocalStorage records are never overwritten or silently reconciled here.
  useEffect(() => {
    if (cloudStatus !== 'connected') return;
    let active = true;
    const poll = async () => {
      if (!active || changePollInFlight.current) return;
      changePollInFlight.current = true;
      try {
        let cursor = changeCursor.current;
        let changed = false;
        let hasMore = true;
        while (active && hasMore) {
          const page = await fetchInventoryChanges(cursor, 100);
          if (page.events.length > 0) changed = true;
          cursor = page.nextCursor;
          hasMore = page.hasMore;
          if (hasMore && cursor === changeCursor.current) {
            throw new Error('Inventory change feed did not advance its cursor.');
          }
        }
        if (!active) return;
        if (changed) {
          const rows = await fetchInventoryCloud();
          if (!active) return;
          cloudIds.current = new Set(rows.map((row) => row.id));
          setCloudItems(rows);
        }
        changeCursor.current = cursor;
        setCloudError('');
      } catch (error) {
        if (active) setCloudError(error instanceof Error ? error.message : 'ซิงค์สถานะคลังกลางไม่สำเร็จ');
      } finally {
        changePollInFlight.current = false;
      }
    };
    void poll();
    const timer = window.setInterval(() => { void poll(); }, 2500);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [cloudStatus]);

  /**
   * Write-through only for records already linked to D1. Local-only records are
   * never created remotely as a side effect of editing. A single in-flight write
   * per item plus the server version guard prevents overlapping stock mutations.
   */
  const syncLinkedCloudItem = async (target: InventoryItem, remote: CloudInventoryRow, stockDelta: number) => {
    if (cloudStatus !== 'connected') {
      // A linked cloud row must not drift locally when the transport is unavailable.
      // Keep the last observed cloud values; local-only rows remain independently editable.
      setItems((prev) => prev.map((item) => item.id === target.id
        ? toInventoryItem(remote, item)
        : item));
      setCloudError('ยังไม่ซิงค์: คืนรายการที่ผูกกับคลาวด์เป็นข้อมูลล่าสุดที่ทราบ กรุณาเชื่อมต่อก่อนแก้ไขอีกครั้ง');
      return;
    }
    if (cloudMutationBusyIds.current.has(target.id)) {
      setCloudError('รายการนี้กำลังซิงค์อยู่ กรุณารอให้เสร็จก่อนแก้ไขซ้ำ');
      return;
    }
    cloudMutationBusyIds.current.add(target.id);
    let operationId: string | null = null;
    let sending = false;
    let writeCommitted = false;
    try {
      if (remote.costPrice !== null && target.costPriceKnown !== true) {
        throw new Error('คลังกลางมีต้นทุนที่ยืนยันแล้ว ต้องตรวจสอบข้อมูลต้นทุนก่อนแก้ไขรายการนี้');
      }
      const costPrice = target.costPriceKnown === true ? target.costPrice : null;
      const costSource = costPrice === null ? null : target.costSource || null;
      const costReference = costPrice === null ? null : target.costReference?.trim() || null;
      if (costPrice !== null && (!costSource || !costReference)) {
        throw new Error('ต้องระบุแหล่งที่มาและเลขอ้างอิงต้นทุนก่อนซิงค์');
      }
      if (costPrice !== null && target.sellPrice < costPrice) {
        throw new Error('ราคาขายต้องไม่น้อยกว่าต้นทุนจริง');
      }
      if (!Number.isSafeInteger(stockDelta)) throw new Error('จำนวนสต็อกต้องเป็นจำนวนเต็ม');
      const payload = {
        name: target.name,
        partNo: target.partNo || '',
        category: target.category || 'อะไหล่ทั่วไป',
        minThreshold: target.minThreshold,
        costPrice,
        costSource,
        costReference,
        sellPrice: target.sellPrice,
        location: target.location || null,
        supplier: target.supplier || null,
        compatibleModels: target.compatibleModels || [],
        stockDelta,
      };
      const operation = await enqueueInventoryOperation({
        entityId: target.id,
        operation: 'upsert',
        payload,
        expectedVersion: remote.version,
      });
      operationId = operation.id;
      const markedSending = await markInventoryOperationSending(operation.id);
      sending = true;
      await pushInventoryUpsert(markedSending);
      await markInventoryOperationCompleted(operation.id);
      sending = false;
      writeCommitted = true;
      const rows = await fetchInventoryCloud();
      cloudIds.current = new Set(rows.map((row) => row.id));
      setCloudItems(rows);
      const confirmed = rows.find((row) => row.id === target.id);
      if (confirmed) {
        setItems((prev) => prev.map((item) => item.id === target.id
          ? toInventoryItem(confirmed, item)
          : item));
      }
      setCloudError('');
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'ซิงค์สินค้าไปคลังกลางไม่สำเร็จ';
      if (operationId && sending) {
        if (error instanceof InventoryCloudWriteError && error.conflict) {
          await markInventoryOperationConflict(operationId, reason);
        } else {
          await markInventoryOperationFailed(operationId, reason);
        }
      }
      if (!writeCommitted) {
        // Preserve the last observed cloud row after a failed/offline write.
        // The durable outbox entry keeps the attempted payload for explicit review.
        setItems((prev) => prev.map((item) => item.id === target.id
          ? toInventoryItem(remote, item)
          : item));
      }
      setCloudError(writeCommitted
        ? `${reason} — บันทึกบนคลาวด์แล้ว แต่รีเฟรชข้อมูลไม่สำเร็จ`
        : `${reason} — คืนข้อมูลเครื่องเป็นรายการคลาวด์ล่าสุดที่ทราบ; ตรวจสอบ Outbox ก่อนส่งซ้ำ`);
    } finally {
      cloudMutationBusyIds.current.delete(target.id);
    }
  };

  const updateStock = (id: string, newStock: number) => {
    const current = items.find((item) => item.id === id);
    if (!current) return;
    const remote = cloudItems.find((row) => row.id === id && row.isActive);
    if (remote && cloudMutationBusyIds.current.has(id)) {
      setCloudError('รายการนี้กำลังซิงค์อยู่ กรุณารอให้เสร็จก่อนปรับสต็อกอีกครั้ง');
      return;
    }
    const updated = { ...current, stock: Math.max(0, Math.floor(newStock)), updatedAt: new Date().toISOString() };
    setItems((prev) => prev.map((item) => item.id === id ? updated : item));
    if (remote && updated.stock !== current.stock) {
      const cloudTarget = toInventoryItem(remote, current);
      void syncLinkedCloudItem(cloudTarget, remote, updated.stock - current.stock);
    }
  };

  const updateItem = (id: string, updates: Partial<InventoryItem>) => {
    const current = items.find((item) => item.id === id);
    if (!current) return;
    const remote = cloudItems.find((row) => row.id === id && row.isActive);
    if (remote && cloudMutationBusyIds.current.has(id)) {
      setCloudError('รายการนี้กำลังซิงค์อยู่ กรุณารอให้เสร็จก่อนบันทึกอีกครั้ง');
      return;
    }
    const updated = { ...current, ...updates, updatedAt: new Date().toISOString() };
    setItems((prev) => prev.map((item) => item.id === id ? updated : item));
    if (remote) {
      const cloudFieldsChanged =
        updated.name !== current.name ||
        updated.partNo !== current.partNo ||
        updated.category !== current.category ||
        JSON.stringify(updated.compatibleModels || []) !== JSON.stringify(current.compatibleModels || []) ||
        updated.stock !== current.stock ||
        updated.minThreshold !== current.minThreshold ||
        updated.costPrice !== current.costPrice ||
        updated.costPriceKnown !== current.costPriceKnown ||
        updated.costSource !== current.costSource ||
        updated.costReference !== current.costReference ||
        updated.sellPrice !== current.sellPrice ||
        updated.location !== current.location ||
        updated.supplier !== current.supplier;
      if (cloudFieldsChanged) {
        const cloudTarget = toInventoryItem(remote, current);
        const cloudKeys: Array<keyof InventoryItem> = [
          'name', 'partNo', 'category', 'compatibleModels', 'minThreshold', 'costPrice',
          'costPriceKnown', 'costSource', 'costReference', 'sellPrice',
          'location', 'supplier',
        ];
        const mutableCloudTarget = cloudTarget as unknown as Record<string, unknown>;
        for (const key of cloudKeys) {
          const value = updates[key];
          if (value !== undefined && value !== current[key]) mutableCloudTarget[key] = value;
        }
        const stockDelta = updates.stock !== undefined && updated.stock !== current.stock
          ? updated.stock - current.stock
          : 0;
        void syncLinkedCloudItem(cloudTarget, remote, stockDelta);
      }
    }
  };

  const addItem = (item: Omit<InventoryItem, 'id' | 'updatedAt'>) => {
    const newItem: InventoryItem = {
      ...item,
      id: `inv-${Date.now()}`,
      updatedAt: new Date().toISOString(),
    };
    setItems((prev) => [newItem, ...prev]);
  };

  const deleteItem = (id: string) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
  };

  const adjustStockBatch = (requests: StockDeltaRequest[]): StockAdjustmentResult => {
    const preview = applyStockAdjustments(items, requests);
    // Reject the whole batch before changing local stock if any linked item is
    // already sending. Partial local application would leave the batch ambiguous.
    const busyLinkedItem = preview.nextItems.find((updated) => {
      const previous = items.find((item) => item.id === updated.id);
      if (!previous || previous.stock === updated.stock) return false;
      const remote = cloudItems.find((row) => row.id === updated.id && row.isActive);
      return Boolean(remote && cloudMutationBusyIds.current.has(updated.id));
    });
    if (busyLinkedItem) {
      setCloudError('ชุดปรับสต็อกถูกยกเลิก: มีสินค้าที่กำลังซิงค์อยู่ กรุณารอแล้วลองใหม่');
      return {
        ...preview,
        nextItems: items,
        deducted: [],
        restored: [],
      };
    }

    setItems((prev) => applyStockAdjustments(prev, requests).nextItems);
    for (const updated of preview.nextItems) {
      const previous = items.find((item) => item.id === updated.id);
      if (!previous || previous.stock === updated.stock) continue;
      const remote = cloudItems.find((row) => row.id === updated.id && row.isActive);
      if (remote) {
        const cloudTarget = toInventoryItem(remote, previous);
        void syncLinkedCloudItem(cloudTarget, remote, updated.stock - previous.stock);
      }
    }
    return preview;
  };

  return {
    items,
    cloudStatus,
    cloudError,
    cloudItemCount: cloudItems.length,
    cloudItems,
    cloudOnlyCount: cloudItems.filter((remote) => !items.some((local) => local.id === remote.id)).length,
    localOnlyCount: items.filter((item) => !cloudIds.current.has(item.id)).length,
    cloudConflictCount: items.filter((local) => {
      const remote = cloudItems.find((row) => row.id === local.id);
      return remote !== undefined && (
        local.name !== remote.name ||
        local.partNo !== remote.partNo ||
        local.category !== remote.category ||
        JSON.stringify(local.compatibleModels || []) !== JSON.stringify(remote.compatibleModels || []) ||
        local.stock !== remote.stock ||
        local.minThreshold !== remote.minThreshold ||
        (local.costPriceKnown === true ? local.costPrice : null) !== remote.costPrice ||
        (local.costSource || null) !== remote.costSource ||
        (local.costReference || null) !== remote.costReference ||
        local.sellPrice !== remote.sellPrice ||
        (local.location || '') !== (remote.location || '') ||
        (local.supplier || null) !== remote.supplier
      );
    }).length,
    connectCloud,
    disconnectCloud,
    refreshCloud,
    publishCloudItem,
    deactivateCloudItem,
    retryFailedInventoryOperation,
    resolveInventoryConflict,
    setItems,
    updateStock,
    updateItem,
    addItem,
    deleteItem,
    adjustStockBatch,
  };
}
