export interface SuggestedToolItem {
  id?: string;
  name: string;
  category: 'general' | 'special' | 'measuring' | 'safety';
  spec?: string;
  importance: 'essential' | 'recommended' | 'optional';
  tip?: string;
  isPrepared?: boolean;
}

export interface JobToolInsight {
  jobId?: string;
  bikeModel: string;
  symptom: string;
  tools: SuggestedToolItem[];
  precautions?: string[];
  estimatedPrepTimeMinutes?: number;
}

export interface JobPartItem {
  id: string;
  name: string;
  partNo?: string;
  partId?: string;
  quantity: number;
  price: number;
  cost?: number;
  note?: string;
  source: 'biggo' | 'inventory' | 'manual';
}

export interface JobLaborItem {
  id: string;
  name: string;
  price: number;
  note?: string;
}

export interface ActiveJob {
  id?: string;
  customerName?: string;
  phone?: string;
  licensePlate?: string;
  bikeModel: string;
  symptoms?: string;
  mileage?: string;
  startedAt?: string;
  notes?: string;
  status: 'pending' | 'repairing' | 'waiting_for_parts' | 'completed';
  requiredTools?: SuggestedToolItem[];
  /** ข้อควรระวังความปลอดภัยของงาน (ตอนนี้มีของงานรถไฟฟ้า/EV) */
  safetyNotes?: string[];
  partsUsed?: JobPartItem[];
  laborItems?: JobLaborItem[];
  totalPartsCost?: number;
  totalLaborCost?: number;
}

export type PaymentMethod = 'cash' | 'transfer' | 'credit' | 'card';
export type PaymentStatus = 'paid' | 'partial' | 'unpaid' | 'cancelled';

export interface InvoiceLineRecord {
  id?: string;
  name: string;
  price: number;
  quantity?: number;
  cost?: number;
  type?: 'part' | 'labor';
  partId?: string;
  partNo?: string;
  note?: string;
}

export interface DeductedPartRecord {
  id?: string;
  partNo?: string;
  name: string;
  quantity: number;
}

export interface PendingSyncItem {
  id: string;
  type: 'repair_note' | 'invoice' | 'inventory_update' | 'customer';
  title: string;
  customerId?: string;
  customerName?: string;
  phone?: string;
  licensePlate?: string;
  bikeModel?: string;
  details: string;
  symptoms?: string;
  amount?: number;
  subtotal?: number;
  discount?: number;
  deposit?: number;
  balanceDue?: number;
  costTotal?: number;
  netProfit?: number;
  paymentMethod?: PaymentMethod;
  paymentStatus?: PaymentStatus;
  billMode?: 'shop' | 'own-parts';
  deductedParts?: DeductedPartRecord[];
  cancelledAt?: string;
  cancelReason?: string;
  createdAt: string;
  updatedAt?: string;
  status: 'sync_pending' | 'synced' | 'failed' | 'local_only';
  syncedAt?: string;
  error?: string;
  requiredTools?: SuggestedToolItem[];
  /** บิลออโต้จากระบบ (เทียบเท่า bills.aiSuggested) */
  aiSuggested?: boolean;
  /** เลขบิลออโต้ เช่น AUTO-1718532000000 */
  billNo?: string;
  source?: 'auto-bill' | 'manual' | 'visual-library';
  /** รูปถ่ายจุดที่ชำรุดจากโมดูลกล้องในหน้าคลังผังอะไหล่ */
  imageUrl?: string;
  /** สาเหตุแท้จริงที่ชำรุด */
  realCause?: string;
  /** สภาพจุดที่ชำรุดที่พบจากภาพถ่าย */
  visualObservation?: string;
  /** ชื่ออะไหล่/จุดที่ชำรุด */
  partName?: string;
  /** รหัสพาร์ท OEM */
  partNo?: string;
  /** ชื่อผัง OEM ที่อ้างอิง */
  diagramTitle?: string;
  /** หมายเลข marker ในผัง OEM */
  marker?: string;
  /** ID ของบันทึกภาพที่เป็นต้นทาง; ใช้ลบรายการที่ผูกกันในเครื่องเท่านั้น */
  sourceRecordId?: string;
  /** รายการสินค้า/ค่าแรงในบิล */
  items?: InvoiceLineRecord[];
}

/** แคชราคาออนไลน์ (เทียบเท่า online_parts_cache) — เก็บ 3 ร้านถูกสุดจาก BigGo */
export interface OnlinePartsCache {
  query: string;
  results: Array<{ name: string; price: number; merchant: string; affiliateUrl: string }>;
  cheapestPrice: number;
  updatedAt: string;
}

/** ใบสั่งซื้ออะไหล่อัตโนมัติ (เทียบเท่า purchaseOrders) */
export interface PurchaseOrder {
  id?: number;
  billId?: string;
  billTitle?: string;
  partName: string;
  status: 'pending' | 'ordered' | 'received';
  supplier?: string;
  affiliateUrl?: string;
  price?: number;
  createdAt: string;
}


