/**
 * คิวนัดหมายงานซ่อมของร้าน (Repair Appointment Service)
 *
 * ทำไมต้องมีตัวนี้: โปรเจกต์นี้ไม่ผูกกับ Google Cloud/Google Calendar แล้ว (โครงการเก่าถูกลบ)
 * คิวงานจึงเก็บในเครื่องร้านเองผ่าน IndexedDB (Dexie) — เปิดดูได้แม้ออฟไลน์ ไม่มีโควต้า ไม่มีล็อกอิน
 *
 * หลักการสำคัญ:
 *  - ข้อมูลชื่อ/เบอร์ลูกค้า "ไม่ซิงค์ขึ้นคลาวด์" (ดู docs/DEPLOY_CLOUDFLARE.md) — อยู่ในเครื่องร้านเท่านั้น
 *  - ทุกวันที่ใช้เป็น "เวลาไทย" เสมอ (ร้านอยู่เมืองไทย — กันเพี้ยนเมื่อเครื่องตั้ง timezone อื่น)
 *  - Dexie ไม่พร้อม (เช่นเบราว์เซอร์เก่า/โหมดไม่เก็บข้อมูล) → ถอยไป localStorage ให้ยังจดคิวได้
 */

import { db as dexieDb, type RepairAppointmentRecord } from '../lib/db';

export type AppointmentKind = RepairAppointmentRecord['kind'];
export type AppointmentStatus = RepairAppointmentRecord['status'];

export const APPOINTMENT_KIND_LABELS: Record<AppointmentKind, string> = {
  drop_off: 'รับรถเข้าอู่',
  pick_up: 'ส่งรถให้ลูกค้า',
  service: 'เช็คระยะ/บำรุงรักษา',
  follow_up: 'ซ่อมต่อ/รออะไหล่',
  warranty: 'เคลมอะไหล่/รับประกัน',
  other: 'นัดอื่น ๆ',
};

export const APPOINTMENT_KIND_ICONS: Record<AppointmentKind, string> = {
  drop_off: '🏍️',
  pick_up: '🔑',
  service: '🛢️',
  follow_up: '🔧',
  warranty: '🛡️',
  other: '📌',
};

const LS_KEY = 'motorboy:repair_appointments_v1';
const TZ = 'Asia/Bangkok';

/** วันนี้ (YYYY-MM-DD) ตามเวลาไทย */
export function thaiToday(offsetDays = 0): string {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

/** ชั่วโมง:นาที ตอนนี้ ตามเวลาไทย */
export function thaiNowTime(): string {
  return new Intl.DateTimeFormat('en-TH', {
    timeZone: TZ,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date());
}

/** แสดงวันที่แบบไทยอ่านง่าย (เช่น พฤหัสบดี 26 พ.ย. 2569) */
export function formatThaiDate(dateStr: string): string {
  if (!dateStr) return '';
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  try {
    return new Intl.DateTimeFormat('th-TH', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: TZ,
    }).format(new Date(Date.UTC(y, m - 1, d)));
  } catch {
    return dateStr;
  }
}

/** ป้ายกำกับเทียบวัน: วันนี้ / พรุ่งนี้ / เลยนัด X วัน / อีก X วัน */
export function relativeDayLabel(dateStr: string): string {
  const today = thaiToday();
  if (dateStr === today) return 'วันนี้';
  if (dateStr === thaiToday(1)) return 'พรุ่งนี้';
  const diff = Math.round((toDateOnly(dateStr).getTime() - toDateOnly(today).getTime()) / 86_400_000);
  if (Number.isNaN(diff)) return '';
  if (diff < 0) return `เลยนัด ${Math.abs(diff)} วัน`;
  return `อีก ${diff} วัน`;
}

function toDateOnly(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y || 1970, (m || 1) - 1, d || 1));
}

// ---------- ที่เก็บสำรอง (localStorage) เมื่อ IndexedDB ไม่พร้อม ----------

function lsRead(): RepairAppointmentRecord[] {
  try {
    const raw = localStorage.getItem(LS_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function lsWrite(items: RepairAppointmentRecord[]): void {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(items.slice(-500)));
  } catch {
    // เต็ม/ไม่อนุญาต — ข้ามเงียบๆ ดีกว่าทำให้ช่างจดคิวไม่ได้
  }
}

function tableReady(): boolean {
  return Boolean(dexieDb && (dexieDb as any).repairAppointments);
}

async function ensureOpen(): Promise<void> {
  if (dexieDb && !dexieDb.isOpen()) {
    try {
      await dexieDb.open();
    } catch {
      // เปิดไม่ได้ → ใช้ localStorage แทน
    }
  }
}

// ---------- CRUD ----------

function makeId(): string {
  return `apt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export type NewAppointmentInput = Partial<Omit<RepairAppointmentRecord, 'id' | 'createdAt' | 'updatedAt'>> & {
  date?: string;
  time?: string;
  customerName?: string;
};

export async function createAppointment(input: NewAppointmentInput): Promise<RepairAppointmentRecord | null> {
  const now = new Date().toISOString();
  const record: RepairAppointmentRecord = {
    id: makeId(),
    date: normalizeDate(input.date),
    time: normalizeTime(input.time),
    customerName: String(input.customerName || '').trim().slice(0, 160) || 'ลูกค้าหน้าร้าน',
    phone: String(input.phone || '').trim().slice(0, 40) || undefined,
    licensePlate: String(input.licensePlate || '').trim().slice(0, 40) || undefined,
    bikeModel: String(input.bikeModel || '').trim().slice(0, 120) || undefined,
    kind: (input.kind as AppointmentKind) || 'drop_off',
    note: String(input.note || '').trim().slice(0, 1000) || undefined,
    status: 'scheduled',
    source: input.source === 'ai_confirmed' ? 'ai_confirmed' : 'manual',
    createdAt: now,
    updatedAt: now,
  };

  if (tableReady()) {
    try {
      await ensureOpen();
      await (dexieDb as any).repairAppointments.put(record);
      return record;
    } catch (err) {
      console.warn('Dexie appointment save warning:', err);
    }
  }
  const items = lsRead();
  items.push(record);
  lsWrite(items);
  return record;
}

export async function updateAppointment(
  id: string,
  patch: Partial<Omit<RepairAppointmentRecord, 'id' | 'createdAt'>>
): Promise<boolean> {
  const now = new Date().toISOString();
  if (tableReady()) {
    try {
      await ensureOpen();
      await (dexieDb as any).repairAppointments.update(id, { ...patch, updatedAt: now });
      return true;
    } catch (err) {
      console.warn('Dexie appointment update warning:', err);
    }
  }
  const items = lsRead().map((it) => (it.id === id ? { ...it, ...patch, updatedAt: now } : it));
  lsWrite(items);
  return true;
}

export async function deleteAppointment(id: string): Promise<boolean> {
  if (tableReady()) {
    try {
      await ensureOpen();
      await (dexieDb as any).repairAppointments.delete(id);
      return true;
    } catch (err) {
      console.warn('Dexie appointment delete warning:', err);
    }
  }
  lsWrite(lsRead().filter((it) => it.id !== id));
  return true;
}

export async function listAppointments(limit = 400): Promise<RepairAppointmentRecord[]> {
  let items: RepairAppointmentRecord[] = [];
  if (tableReady()) {
    try {
      await ensureOpen();
      items = await (dexieDb as any).repairAppointments.toArray();
    } catch (err) {
      console.warn('Dexie appointment list warning:', err);
      items = lsRead();
    }
  } else {
    items = lsRead();
  }
  // เรียงตามวัน+เวลา นัดเก่าเกิน 400 รายการตัดทิ้ง (กันตารางโตไม่จบ)
  return items
    .sort((a, b) => compareWhen(a, b))
    .slice(-limit);
}

function compareWhen(a: RepairAppointmentRecord, b: RepairAppointmentRecord): number {
  const ka = `${a.date}T${a.time || '00:00'}`;
  const kb = `${b.date}T${b.time || '00:00'}`;
  return ka < kb ? -1 : ka > kb ? 1 : 0;
}

/** คิวที่ยังไม่เสร็จ/ไม่ยกเลิก เรียงจากใกล้สุด */
export async function listUpcoming(): Promise<RepairAppointmentRecord[]> {
  const all = await listAppointments();
  const today = thaiToday();
  return all
    .filter((a) => a.status === 'scheduled')
    .sort((a, b) => compareWhen(a, b))
    .filter((a) => a.date >= today || isOverdue(a));
}

/** เลยเวลานัดแล้วยังไม่เสร็จ = ค้างนัด (ตัวที่ร้านต้องเห็นก่อนเสมอ) */
export function isOverdue(a: RepairAppointmentRecord): boolean {
  if (a.status !== 'scheduled') return false;
  const today = thaiToday();
  if (a.date > today) return false;
  if (a.date < today) return true;
  if (!a.time) return false;
  return a.time < thaiNowTime();
}

export interface AppointmentStats {
  today: number;
  overdue: number;
  next7Days: number;
  doneThisWeek: number;
  cancelled: number;
  total: number;
}

export async function getAppointmentStats(): Promise<AppointmentStats> {
  const all = await listAppointments(1000);
  const today = thaiToday();
  const in7 = thaiToday(7);
  const weekAgo = thaiToday(-7);
  return {
    today: all.filter((a) => a.status === 'scheduled' && a.date === today).length,
    overdue: all.filter(isOverdue).length,
    next7Days: all.filter((a) => a.status === 'scheduled' && a.date > today && a.date <= in7).length,
    doneThisWeek: all.filter((a) => a.status === 'done' && (a.completedAt || a.updatedAt) >= weekAgo).length,
    cancelled: all.filter((a) => a.status === 'cancelled').length,
    total: all.length,
  };
}

/** ข้อความสรุปคิวสำหรับส่งให้ AI เป็นบริบท (ไม่มีเบอร์โทร — ลดข้อมูลส่วนตัวที่ไหลออกนอกเครื่อง) */
export async function buildAppointmentContext(maxItems = 6): Promise<string[]> {
  const upcoming = await listUpcoming();
  if (upcoming.length === 0) return [];
  return upcoming.slice(0, maxItems).map((a) => {
    const when = `${formatThaiDate(a.date)}${a.time ? ` เวลา ${a.time} น.` : ''}`;
    const overdue = isOverdue(a) ? ' (เลยนัดแล้ว)' : '';
    const bike = a.bikeModel ? ` รถ ${a.bikeModel}` : '';
    const plate = a.licensePlate ? ` ทะเบียน ${a.licensePlate}` : '';
    return `นัด${APPOINTMENT_KIND_LABELS[a.kind] || 'งาน'}: ${a.customerName}${bike}${plate} — ${when}${overdue}${a.note ? ` (${a.note.slice(0, 60)})` : ''}`;
  });
}

// ---------- ตัวช่วยทำความสะอาด input ----------

function normalizeDate(raw?: string): string {
  const s = String(raw || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  // รองรับ "26/11/2026" หรือ "2026/11/26" เผื่อช่างพิมพ์เอง
  const m = s.match(/^(\d{1,4})[-/](\d{1,2})[-/](\d{1,4})$/);
  if (m) {
    let [, a, b, c] = m;
    if (a.length === 4) return `${a}-${b.padStart(2, '0')}-${c.padStart(2, '0')}`;
    if (c.length === 4) {
      const year = Number(c) > 2400 ? Number(c) - 543 : Number(c); // พ.ศ. (25xx) → ค.ศ. (20xx)
      return `${year}-${b.padStart(2, '0')}-${a.padStart(2, '0')}`;
    }
  }
  return thaiToday();
}

function normalizeTime(raw?: string): string {
  const s = String(raw || '').trim();
  const m = s.match(/^(\d{1,2}):(\d{2})/);
  if (!m) return '';
  const h = Math.min(23, Math.max(0, Number(m[1])));
  const min = Math.min(59, Math.max(0, Number(m[2])));
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

export const appointmentService = {
  createAppointment,
  updateAppointment,
  deleteAppointment,
  listAppointments,
  listUpcoming,
  getAppointmentStats,
  buildAppointmentContext,
  isOverdue,
  thaiToday,
  thaiNowTime,
  formatThaiDate,
  relativeDayLabel,
};
