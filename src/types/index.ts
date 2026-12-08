export * from './chat';
export * from './job';
export * from './agent';

export interface InventoryItem {
  id: string;
  name: string;
  partNo: string;
  category: string;
  stock: number;
  minThreshold: number;
  costPrice: number;
  /** True only after the purchase cost has been confirmed from a real source. */
  costPriceKnown?: boolean;
  /** Provenance required before a confirmed cost can be written to central inventory. */
  costSource?: 'purchase_invoice' | 'supplier_receipt' | 'owner_confirmed';
  costReference?: string;
  sellPrice: number;
  /** Optional combined selling price when the applicable installation/oil-change service is included. */
  servicePrice?: number;
  location?: string;
  supplier?: string;
  /** Shop-confirmed vehicle fitment labels; never inferred from part-name text. */
  compatibleModels?: string[];
  updatedAt?: string;
  /**
   * ภาพอะไหล่ที่ช่างถ่าย/เลือกเอง (data URL ของรูปที่ย่อแล้ว) — เก็บในเครื่องร้านเท่านั้น
   * ไม่เข้า snapshot และไม่ขึ้นคลาวด์ เพราะ localStorage/payload มีเพดาน (ดู src/lib/partImages.ts)
   */
  imageDataUrl?: string;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  licensePlate: string;
  bikeModel: string;
  totalSpent: number;
  repairCount: number;
  lastVisit: string;
  notes?: string;
  updatedAt?: string;
}

export interface RepairRecord {
  id: string;
  customerId?: string;
  customerName: string;
  phone?: string;
  bikeModel: string;
  licensePlate?: string;
  mileage?: number;
  symptoms: string;
  diagnosis?: string;
  partsUsed: Array<{ name: string; quantity: number; price: number; cost?: number }>;
  laborFee: number;
  totalAmount: number;
  status: 'pending' | 'in_progress' | 'completed' | 'cancelled';
  createdAt: string;
  completedAt?: string;
  technicianNote?: string;
}

export interface TorqueSpec {
  id: string;
  model: string;
  brand: string;
  partName: string;
  torqueNm: string;
  torqueKgf: string;
  boltSize: string;
  category: string;
  note: string;
}

export interface ValveSpec {
  model: string;
  brand: string;
  inlet: string;
  exhaust: string;
  sparkPlugGap: string;
  note: string;
}

export interface FICode {
  brand: string;
  code: number;
  sensor: string;
  symptom: string;
  checkPoints: string[];
  solution: string;
}

export interface SparkPlugSpec {
  model: string;
  brand: string;
  ngkStandard: string;
  ngkIridium: string;
  densoStandard: string;
  gap: string;
}
