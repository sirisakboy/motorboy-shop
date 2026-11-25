import {
  doc,
  getDocFromServer,
  setDoc,
  updateDoc,
  serverTimestamp,
} from 'firebase/firestore';
import {
  auth,
  db,
  getScopeIdForUser,
  handleFirestoreError,
  OperationType,
  SHOP_OWNER_EMAIL,
} from './firebaseClient';
import type { Customer, InventoryItem } from '../types';
import type { PendingSyncItem } from '../types/job';
import type { CentralKnowledgeRecord, CustomBikeModelRecord } from './db';

export interface FirestoreSyncPayload {
  revision?: number;
  syncHash?: string;
  customers?: Customer[];
  inventoryItems?: InventoryItem[];
  pendingItems?: PendingSyncItem[];
  partEdits?: Record<string, any>;
  bikeModels?: CustomBikeModelRecord[];
  centralKnowledge?: CentralKnowledgeRecord[];
}

export interface FirestorePullResult {
  scopeId: string;
  revision: number;
  syncHash?: string;
  ownerEmail?: string;
  customers: Customer[];
  inventoryItems: InventoryItem[];
  pendingItems: PendingSyncItem[];
  partEdits: Record<string, any>;
  bikeModels: CustomBikeModelRecord[];
  centralKnowledge: CentralKnowledgeRecord[];
}

const CLIENT_FIRESTORE_COOLDOWN_MS = 5 * 60_000;
let clientFirestoreBlockedUntil = 0;

function isQuotaOrNetworkError(err: any): boolean {
  const msg = String(err?.message || err || '').toLowerCase();
  const code = String(err?.code || '').toLowerCase();
  return (
    code === 'resource-exhausted' ||
    code === 'unavailable' ||
    msg.includes('quota') ||
    msg.includes('offline') ||
    msg.includes('network')
  );
}

/**
 * Recursively strip `undefined`, NaN/Infinity, and oversized inline data-URLs
 * so Firestore documents remain strictly well-formed and well within the 1MB limit.
 */
function sanitizeForFirestore<T>(value: T, depth = 0): T {
  if (depth > 8) return undefined as unknown as T;
  if (value === null) return value;
  if (value === undefined) return undefined as unknown as T;

  if (typeof value === 'number') {
    return (Number.isFinite(value) ? value : 0) as unknown as T;
  }

  if (typeof value === 'string') {
    // Strip large inline base64 data URLs (e.g. customer photos or signatures) before writing sync blob
    if (value.startsWith('data:') && value.length > 256) {
      return '' as unknown as T;
    }
    return value;
  }

  if (typeof value === 'boolean') return value;

  if (Array.isArray(value)) {
    const cleaned: unknown[] = [];
    for (const item of value) {
      if (item === undefined || typeof item === 'function' || typeof item === 'symbol') continue;
      const sanitizedItem = sanitizeForFirestore(item, depth + 1);
      if (sanitizedItem !== undefined) {
        cleaned.push(sanitizedItem);
      }
    }
    return cleaned as unknown as T;
  }

  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v === undefined || typeof v === 'function' || typeof v === 'symbol') continue;
      // Explicitly strip binary media blobs
      if ((k === 'photoDataUrl' || k === 'imageDataUrl' || k === 'audioDataUrl' || k === 'signatureDataUrl') && typeof v === 'string' && v.startsWith('data:')) {
        continue;
      }
      const sanitizedVal = sanitizeForFirestore(v, depth + 1);
      if (sanitizedVal !== undefined) {
        out[k] = sanitizedVal;
      }
    }
    return out as unknown as T;
  }

  return undefined as unknown as T;
}

export async function pullShopSyncFromFirestore(): Promise<FirestorePullResult | null> {
  if (typeof window === 'undefined' || !db || !auth?.currentUser?.emailVerified) {
    return null;
  }
  if (Date.now() < clientFirestoreBlockedUntil) {
    return null;
  }

  const scopeId = getScopeIdForUser(auth.currentUser);
  if (!scopeId) return null;

  const docPath = `shop_sync_state/${scopeId}`;
  try {
    const snap = await getDocFromServer(doc(db, 'shop_sync_state', scopeId));
    if (!snap.exists()) return null;

    const data = snap.data() || {};
    return {
      scopeId,
      revision: Math.max(1, Number(data.revision) || 1),
      syncHash: typeof data.syncHash === 'string' ? data.syncHash : undefined,
      ownerEmail: typeof data.ownerEmail === 'string' ? data.ownerEmail : undefined,
      customers: Array.isArray(data.customers) ? (data.customers as Customer[]) : [],
      inventoryItems: Array.isArray(data.inventoryItems) ? (data.inventoryItems as InventoryItem[]) : [],
      pendingItems: Array.isArray(data.pendingItems) ? (data.pendingItems as PendingSyncItem[]) : [],
      partEdits: data.partEdits && typeof data.partEdits === 'object' ? (data.partEdits as Record<string, any>) : {},
      bikeModels: Array.isArray(data.bikeModels) ? (data.bikeModels as CustomBikeModelRecord[]) : [],
      centralKnowledge: Array.isArray(data.centralKnowledge)
        ? (data.centralKnowledge as CentralKnowledgeRecord[])
        : [],
    };
  } catch (err) {
    if (isQuotaOrNetworkError(err)) {
      clientFirestoreBlockedUntil = Date.now() + CLIENT_FIRESTORE_COOLDOWN_MS;
      return null;
    }
    handleFirestoreError(err, OperationType.GET, docPath);
  }
}

export async function pushShopSyncToFirestore(
  payload: FirestoreSyncPayload
): Promise<{ synced: boolean; scopeId?: string; revision?: number; error?: string }> {
  if (typeof window === 'undefined' || !db || !auth?.currentUser?.emailVerified) {
    return { synced: false, error: 'กรุณาเข้าสู่ระบบ Google ก่อนซิงค์ Firestore' };
  }
  if (Date.now() < clientFirestoreBlockedUntil) {
    return { synced: false, error: 'Firestore พักใช้งานชั่วคราว' };
  }

  const user = auth.currentUser;
  const scopeId = getScopeIdForUser(user);
  if (!scopeId) {
    return { synced: false, error: 'ไม่พบขอบเขตข้อมูลผู้ใช้' };
  }

  const docPath = `shop_sync_state/${scopeId}`;
  const ref = doc(db, 'shop_sync_state', scopeId);

  const customers = sanitizeForFirestore((payload.customers || []).slice(0, 500));
  const inventoryItems = sanitizeForFirestore((payload.inventoryItems || []).slice(0, 1000));
  const pendingItems = sanitizeForFirestore((payload.pendingItems || []).slice(0, 500));
  const bikeModels = sanitizeForFirestore((payload.bikeModels || []).slice(0, 500));
  const centralKnowledge = sanitizeForFirestore((payload.centralKnowledge || []).slice(0, 200));
  const partEdits = sanitizeForFirestore(payload.partEdits || {});

  const ownerEmail = (user.email || SHOP_OWNER_EMAIL).trim().slice(0, 160);
  const safeRevision = Math.max(1, Math.min(100_000_000, Math.floor(Number(payload.revision) || 1)));
  const syncHash = typeof payload.syncHash === 'string' ? payload.syncHash.slice(0, 64) : '';

  let exists = false;
  try {
    const snap = await getDocFromServer(ref);
    exists = snap.exists();
  } catch (err) {
    if (isQuotaOrNetworkError(err)) {
      clientFirestoreBlockedUntil = Date.now() + CLIENT_FIRESTORE_COOLDOWN_MS;
      return { synced: false, error: 'ไม่สามารถเชื่อมต่อ Firestore ได้ในขณะนี้' };
    }
    handleFirestoreError(err, OperationType.GET, docPath);
  }

  if (exists) {
    try {
      await updateDoc(ref, {
        lastUpdatedByUid: user.uid,
        ownerEmail,
        revision: safeRevision,
        syncHash,
        customers,
        inventoryItems,
        pendingItems,
        partEdits,
        bikeModels,
        centralKnowledge,
        updatedAt: serverTimestamp(),
      });
      return { synced: true, scopeId, revision: safeRevision };
    } catch (err) {
      if (isQuotaOrNetworkError(err)) {
        clientFirestoreBlockedUntil = Date.now() + CLIENT_FIRESTORE_COOLDOWN_MS;
        return { synced: false, error: 'Firestore เกินโควต้าหรือออฟไลน์ชั่วคราว' };
      }
      handleFirestoreError(err, OperationType.UPDATE, docPath);
    }
  } else {
    try {
      await setDoc(ref, {
        scopeId,
        ownerUid: user.uid,
        lastUpdatedByUid: user.uid,
        ownerEmail,
        revision: safeRevision,
        syncHash,
        customers,
        inventoryItems,
        pendingItems,
        partEdits,
        bikeModels,
        centralKnowledge,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return { synced: true, scopeId, revision: safeRevision };
    } catch (err) {
      if (isQuotaOrNetworkError(err)) {
        clientFirestoreBlockedUntil = Date.now() + CLIENT_FIRESTORE_COOLDOWN_MS;
        return { synced: false, error: 'Firestore เกินโควต้าหรือออฟไลน์ชั่วคราว' };
      }
      handleFirestoreError(err, OperationType.CREATE, docPath);
    }
  }
}
