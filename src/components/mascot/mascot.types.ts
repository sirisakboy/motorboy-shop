/**
 * Mascot UI — types (แสดงผลอย่างเดียว ไม่มี logic ธุรกิจ)
 * สถานะทั้งหมดถูกป้อนจากภายนอก (App) แล้วคอมโพเนนต์เรนเดอร์ตามที่ได้รับ
 */
import type { ApprovalPrompt } from '../../lib/approvalQuickRow';
import type { MascotRuntimeSnapshot } from './mascot.runtime';

/** สถานะการแสดงผลของมาสคอต */
export type MascotVisualState =
  /** ยืนลอยเฉยๆ ไม่มีกล่องข้อความ */
  | 'idle'
  /** เปิดกล่องข้อความ (กำลังคุย/แจ้งเตือน) */
  | 'talking'
  /** ย่อตัวเล็ก กล่องข้อความพับ */
  | 'minimized'
  /** เหลือชิปเล็ก "AI · เงียบ" กดเพื่อเรียกกลับ */
  | 'quiet'
  /** ไม่เรนเดอร์อะไรเลย (เช่น ระหว่างโหมดโทร / เปิดแชทเต็ม) */
  | 'hidden';

/** สถานะ/กิจกรรมที่บอกผู้ใช้ว่ามาสคอตกำลังทำอะไร */
export type MascotActivity =
  | 'idle'
  | 'welcome'
  | 'explain'
  | 'think'
  | 'working'
  | 'scanning'
  | 'connecting'
  | 'waiting'
  | 'success'
  | 'alert'
  | 'error'
  | 'tired'
  | 'happy';

/** 12 poses มาตรฐานของ RCMB — identity เดียวกันทุกแอปและทุก state */
export type MascotPose =
  | 'idle'
  | 'welcome'
  | 'explain'
  | 'think'
  | 'working'
  | 'scanning'
  | 'connecting'
  | 'waiting'
  | 'success'
  | 'alert'
  | 'error'
  | 'tired_happy';

/** ระดับการเน้น — มีข้อความ/ไอคอนกำกับเสมอ ไม่ใช้สีอย่างเดียว */
export type MascotAccent = 'normal' | 'warning' | 'critical';

/** เพศ/รูปลักษณ์ของคาแรกเตอร์ที่เลือกตามหน้าฟีเจอร์ */
export type MascotCharacterVariant = 'feminine' | 'masculine';

/** ตัวเลขสั้นๆ ของหน้าปัจจุบัน (ค่าจริงจากร้านเท่านั้น) */
export interface MascotStat {
  label: string;
  value: string;
}

export interface MascotAction {
  label: string;
  onClick: () => void;
}

/** เรื่องที่รอการอนุมัติ + ปุ่มจริง (ตรรกะแถวอยู่ที่ src/lib/approvalQuickRow.ts) */
export type { ApprovalPrompt, ApprovalTone, QuickRowItem } from '../../lib/approvalQuickRow';

export interface MascotBubbleProps {
  name: string;
  /** หน้าที่มาสคอตกำลังโฟกัส เช่น "คลังอะไหล่" */
  focusTitle?: string;
  message: string;
  accent: MascotAccent;
  /** ข้อความกำกับระดับเตือน เช่น "ออฟไลน์" / "ส่งไม่สำเร็จ" */
  accentLabel?: string;
  /** ป้ายบอกโหมด AI จริง (เช่น AI สำรอง / โหมดออฟไลน์ / อ่านไฟล์สื่อไม่ได้) */
  sourceNotice?: string;
  isBusy: boolean;
  /** สถานะที่ adapter ยืนยันได้; หากไม่ส่งมาจะอนุมานจาก isBusy/accent/state */
  activity?: MascotActivity;
  /** Optional Phase 3 config label; falls back to the localized built-in activity label. */
  activityLabel?: string;
  stats?: MascotStat[];
  /** ทางลัดคำถามของหน้านี้ (ไม่ตายตัว — ส่งมาจากภายนอก) */
  suggestions?: string[];
  onPickSuggestion?: (text: string) => void;
  onRefreshSuggestions?: () => void;
  /** เปิดเมนูฟังก์ชันของหน้าที่ RCMB กำลังโฟกัส */
  onOpenPageMenu?: () => void;
  /** คีย์ลัดที่อ่านจากปุ่มจริงในหน้าปัจจุบัน */
  pageMenuActions?: Array<{ id: string; label: string; kind: string; onRun: () => void }>;
  onClosePageMenu?: () => void;
  /**
   * เรื่องที่ AI ขออนุมัติก่อนลงมือ (ถ้ามี) — ปุ่มจริงจะกินช่องคำถามด่วนเท่าจำนวนปุ่ม
   * แล้วคำถามด่วนที่เหลือคงไว้เหมือนเดิม พอกดปุ่มจึงคืนแถวเป็นคำถามด่วนชุดเดิม
   */
  approval?: ApprovalPrompt | null;
  /** กดปุ่มอนุมัติ/ยกเลิก (ส่ง id ของปุ่มกลับมา) */
  onApprovalPress?: (buttonId: string) => void;
  primaryAction?: MascotAction;
  inputValue: string;
  onInputChange: (value: string) => void;
  onSend: () => void;
  inputPlaceholder?: string;
  /** ให้ AI อ่านข้อความออกเสียง */
  onSpeak?: () => void;
  isSpeaking?: boolean;
  /** ปิดเสียงตอบอัตโนมัติอยู่หรือไม่ */
  muted: boolean;
  onToggleMute: () => void;
  onMinimize: () => void;
  /** ซ่อนมาสคอต (เหลือชิปเล็กไว้เรียกกลับ) */
  onHide: () => void;
  /** กล่องอยู่ฝั่งไหนของตัวละคร — ใช้วางหางชี้ */
  side: 'left' | 'right';
  /** หางชี้อยู่บนหรือล่าง — 'none' เมื่อกล่องซ้อนอยู่เหนือ/ใต้ตัวละคร */
  tail: 'top' | 'bottom' | 'none';
  maxHeight?: number;
}

export interface MascotOverlayProps
  extends Omit<MascotBubbleProps, 'side' | 'tail' | 'maxHeight' | 'onMinimize' | 'onHide'> {
  state: MascotVisualState;
  /** รูปตัวละคร PNG/WebP พื้นโปร่งใส (ท่าพื้นฐาน ใช้เมื่อไม่มีภาพของท่านั้น) */
  characterSrc: string;
  /** ประเภทตัวละครจากภาพแนบ — เปิด CSS แอนิเมชันตา/ผมสำหรับคาแรกเตอร์นี้ */
  characterVariant?: MascotCharacterVariant;
  /** ตัวละครคู่เมื่อ AI ออฟไลน์หรือใช้ fallback จากโควตา/คำขอล้มเหลว */
  companionSrc?: string;
  companionVariant?: MascotCharacterVariant;
  /** ชุดท่าทาง (ไม่บังคับ) — ภาพทุกท่าควรมีขนาดผืนเท่ากัน */
  poses?: Partial<Record<MascotPose, string>>;
  /** บังคับท่าเอง (ไม่ใส่ = เลือกจากสถานะ) */
  pose?: MascotPose;
  /** Phase 3 controller snapshot from the live chat runtime; optional for the DEV demo/legacy host. */
  runtimeSnapshot?: MascotRuntimeSnapshot;
  /** มีคำตอบใหม่ที่ยังไม่ได้เปิดดู */
  hasUnread?: boolean;
  /** กดที่ตัวละคร = เปิด/ปิดกล่องข้อความ */
  onToggleBubble: () => void;
  onMinimize: () => void;
  onHide: () => void;
  /** กดชิป "AI · เงียบ" เพื่อเรียกมาสคอตกลับ */
  onRestore: () => void;
  /** key ของ localStorage สำหรับจำตำแหน่ง (หน้า demo ใช้ key แยก) */
  storageKey?: string;
}
