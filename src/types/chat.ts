import React from 'react';

export interface BigGoPart {
  id: string;
  name: string;
  partNo?: string;
  compatibleModels: string[];
  price: number | null;
  originalPrice?: number | null;
  /** Optional in-shop bundle price when installation/oil-change service is included. */
  servicePrice?: number;
  /** The source inventory item for in-shop matches, used to keep invoice stock deduction linked. */
  inventoryId?: string;
  merchant: string;
  rating?: number;
  imageUrl?: string;
  affiliateUrl: string;
  inStock: boolean;
  tags?: string[];
  category?: string;
  repairSteps?: string;
  symptoms?: string;
  realCause?: string;
  solution?: string;
  symptomImageUrl?: string;
  cloudStatus?: 'pending' | 'synced' | 'error';
}

/** แหล่งที่มาของตัวเลือกอะไหล่ 1 กลุ่ม — ใช้ขึ้นป้ายในแชทให้ช่างรู้ว่าราคานี้มาจากไหน */
export type OfferGroupSource = 'inventory' | 'market-image' | 'catalog' | 'mixed';

/**
 * อะไหล่ 1 "รายการ" พร้อมตัวเลือกไม่เกิน 4 ร้าน (มติลูกพี่ 2026-11-30)
 * ฝั่งแชท (PartOfferPicker) เปิดให้ดูทีละรายการ — รายการถัดไปโผล่เมื่อกดเลือก/กดข้ามแล้วเท่านั้น
 */
export interface BigGoPartOfferGroup {
  /** id กลุ่ม (ใช้อ้างตอนบันทึกว่าช่างเลือกใบไหน) */
  id: string;
  /** ชื่อรายการอะไหล่ที่แสดงเป็นหัวกลุ่ม เช่น "โซ่ DID 428" */
  label: string;
  /** คำค้นจริงที่ใช้ดึงข้อมูล (ไว้ดีบัก/ค้นซ้ำ) */
  query: string;
  /** แหล่งข้อมูลของกลุ่มนี้ */
  source: OfferGroupSource;
  /** ตัวเลือกที่โชว์ทันที (ไม่เกิน 4) */
  offers: BigGoPart[];
  /** ตัวเลือกสำรองในรายการเดียวกัน (ปุ่ม "ดูร้านเพิ่ม") */
  moreOffers?: BigGoPart[];
  /** เจอทั้งหมดกี่รายการ (บอกช่างตรง ๆ ว่ามีอีก) */
  totalFound: number;
}

/** สถานะการตัดสินใจของช่างต่อ 1 รายการอะไหล่ */
export type PartDecisionStatus = 'chosen' | 'skipped';

export interface PartDecision {
  status: PartDecisionStatus;
  /** id ของตัวเลือกที่ถูกเลือก (เมื่อ status = chosen) */
  offerId?: string;
  /** ชื่อที่แสดงในสรุปย่อ (ประวัติแชทจะได้สั้น) */
  offerName?: string;
  /** ราคาที่ดึงลงบิลจริง — ห้ามเดา ถ้าไม่มีราคาเป็น undefined */
  price?: number;
  /** ชื่อร้าน/แหล่งที่เลือก */
  merchant?: string;
  /** เวลาที่กด (ms) */
  at: number;
}

/** ตารางตัดสินใจของทั้งข้อความแชท: groupId → การตัดสินใจ */
export type PartDecisions = Record<string, PartDecision>;

export type AIProvider = 'gemini' | 'public';
/** ชั้น AI ที่ตอบจริง — ต้องตรงกับค่า source ที่เซิร์ฟเวอร์ส่งมาใน meta (แผนแคสเคด v2) */
export type AISourceType = 'gemini' | 'workers_ai' | 'backup_ai' | 'offline_isan' | 'offline_fallback';
export type DialectMode = 'auto' | 'isan' | 'central';

export type InventoryStockMode = 'add' | 'deduct' | 'set';
export type InventoryAutoPriceMode = 'fill_missing' | 'catalog';

/** One reviewed mutation inside an inventory action card. */
export interface InventoryMutationOperation {
  partName: string;
  stockMode?: InventoryStockMode;
  quantity?: number;
  unit?: string;
  category?: string;
  sellPrice?: number;
  servicePrice?: number;
  /** fill_missing preserves existing shop prices; catalog explicitly reapplies the local shop price list. */
  autoPrice?: InventoryAutoPriceMode;
  createIfMissing?: boolean;
}

export type GarageActionType =
  | 'create_job'
  | 'create_invoice'
  | 'update_stock'
  | 'add_customer'
  | 'update_job_status'
  | 'schedule_calendar'
  | 'sync_store'
  | 'open_tool'
  | 'scan_low_stock';

export interface GarageAction {
  id: string;
  type: GarageActionType;
  title: string;
  status: 'pending_confirmation' | 'executed' | 'cancelled';
  summary?: string;
  data: any;
  timestamp: string;
  validated?: boolean;
}

export interface AIConfig {
  provider: AIProvider;
  geminiApiKey?: string;
  dialect?: DialectMode;
  /** โมเดล Gemini ที่ร้านเลือกให้ลองก่อน (ต้องอยู่ในรายการของเซิร์ฟเวอร์) */
  geminiModel?: string;
  /** ชื่อเรียกการเชื่อมต่อ ตั้งเองได้ */
  connectionNames?: Partial<Record<AIProvider, string>>;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string | React.ReactNode;
  image?: string;
  audio?: string;
  videoName?: string;
  videoFrames?: string[];
  timestamp: string;
  parts?: BigGoPart[];
  /**
   * ตัวเลือกอะไหล่แบบ "1 รายการ = ไม่เกิน 4 ร้าน" (มติลูกพี่ 2026-11-30)
   * ฝั่งแชทเปิดให้ดูทีละรายการ และยุบรายการที่ตัดสินใจแล้วเหลือบรรทัดเดียว
   * (`parts` แบบเดิมยังเก็บไว้เพื่อความเข้ากันได้ย้อนหลัง/บิลเก่า)
   */
  partGroups?: BigGoPartOfferGroup[];
  /** บันทึกว่าช่างเลือก/ข้ามรายการไหนไปแล้ว (groupId → การตัดสินใจ) */
  partDecisions?: PartDecisions;
  /** ข้อความตรง ๆ เมื่อค้นรูปผ่าน BigGo ไม่ได้ (เช่น ยังไม่ตั้งใบรับรอง) — ห้ามเดาว่าพร้อม */
  partGroupsNote?: string;
  provider?: AIProvider;
  aiSource?: AISourceType;
  aiModel?: string;
  mediaAnalyzed?: boolean;
  aiNotice?: string;
  /** แผนก AI ที่รับงานนี้ (id + ชื่อไทยสั้น) — ใช้ขึ้นป้ายให้ช่างรู้ว่าใครตอบ */
  aiDepartment?: string;
  aiDepartmentName?: string;
  action?: GarageAction;
  learnedMemory?: {
    id: string;
    title: string;
    content: string;
    category?: string;
    source?: string;
    bikeModel?: string;
    tags?: string[];
    styleSignature?: string;
    isUpdated?: boolean;
  };
}

