import React from 'react';

export interface BigGoPart {
  id: string;
  name: string;
  partNo?: string;
  compatibleModels: string[];
  price: number | null;
  originalPrice?: number | null;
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

export type AIProvider = 'gemini' | 'public';
/** ชั้น AI ที่ตอบจริง — ต้องตรงกับค่า source ที่เซิร์ฟเวอร์ส่งมาใน meta (แผนแคสเคด v2) */
export type AISourceType = 'gemini' | 'workers_ai' | 'backup_ai' | 'offline_isan' | 'offline_fallback';
export type DialectMode = 'auto' | 'isan' | 'central';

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

