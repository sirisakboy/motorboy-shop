/**
 * Mascot AI — บริบทหน้าจอ + ทางลัดคำถามแบบไม่ตายตัว
 *
 * แนวคิด: มาสคอตลอยตามช่างไปทุกหน้า รู้ว่าตอนนี้เปิดหน้าไหน แล้ว "โฟกัส" เรื่องนั้น
 * แต่ไม่ล็อกหัวข้อ — ทุกอย่างส่งให้ AI ตอบอิสระ ไม่มีคำสั่งตายตัวดักไว้
 *
 * ทางลัด (chips) ไม่ได้เป็นรายการสำเร็จรูป: สร้างสดจากข้อมูลร้านจริง ณ ตอนนั้น
 * (รุ่นรถที่เปิดเคส, ของที่ใกล้หมด, ลูกค้าล่าสุด, ยอดวันนี้, เวลาของวัน ฯลฯ)
 * และถูกแทนที่ด้วยทางลัดที่ AI คิดเองหลังตอบทุกครั้ง (ดู aiService → suggestions)
 */
import type { ActiveJob, Customer, InventoryItem, PendingSyncItem } from '../types';
import { buildMascotWorkspaceMap, getMascotScreenCapabilities } from './mascotCapabilities';

export type MascotScreenId =
  | 'dashboard'
  | 'inventory'
  | 'invoice'
  | 'new_case'
  | 'customers'
  | 'contacts'
  | 'history'
  | 'parts_library'
  | 'valve'
  | 'wiring'
  | 'sound'
  | 'inspector'
  | 'maintenance'
  | 'tool_maintenance'
  | 'notebook'
  | 'calendar'
  | 'ev_manual'
  | 'sync'
  | 'drive'
  | 'memory'
  | 'auth'
  | 'settings';

export interface MascotScreenContext {
  id: MascotScreenId;
  /** ชื่อหน้าที่โชว์บนป้ายโฟกัสของมาสคอต */
  title: string;
  /** บอก AI ว่าหน้านี้ควรเน้นเรื่องอะไร */
  focus: string;
  /** ข้อมูลสดของหน้านี้ (ส่งให้ AI + ใช้สร้างทางลัด) */
  facts: string[];
  /** ประโยคทักสั้นๆ ตอนช่างเปลี่ยนหน้า (ฟองคำพูดของมาสคอต) */
  hint: string;
  /** ตัวเลขสั้นๆ ของหน้านี้ สำหรับการ์ดในกล่องข้อความ (ค่าจริงเท่านั้น) */
  stats: Array<{ label: string; value: string }>;
}

export interface MascotLiveData {
  activeJob: ActiveJob;
  inventoryItems: InventoryItem[];
  customers: Customer[];
  pendingItems: PendingSyncItem[];
  isOnline: boolean;
  /** ร่างบิลที่เปิดอยู่ (ถ้ามี) */
  invoiceDraft?: { customerName?: string; bikeModel?: string; total?: number; partCount?: number; laborCount?: number } | null;
  /** ลูกค้าที่กำลังกรองดูประวัติ (ถ้ามี) */
  historyFilter?: string | null;
}

const SCREEN_META: Record<MascotScreenId, { title: string; focus: string }> = {
  dashboard: {
    title: 'ภาพรวมร้าน',
    focus: 'ภาพรวมงานวันนี้ ยอดขาย งานค้าง ของที่ต้องสั่ง และสิ่งที่ควรทำต่อ',
  },
  inventory: {
    title: 'คลังอะไหล่',
    focus: 'สต็อกอะไหล่ ของใกล้หมด การสั่งซื้อ ราคาทุน ราคาขายปกติ/พร้อมบริการ กำไร และการเทียบอะไหล่ตรงรุ่น',
  },
  invoice: {
    title: 'บิล / ใบเสนอราคา',
    focus: 'รายการในบิลนี้ ค่าแรง ค่าอะไหล่ ส่วนลด ความถูกต้องของยอด และคำอธิบายให้ลูกค้าเข้าใจ',
  },
  new_case: {
    title: 'เปิดเคสรับรถ',
    focus: 'การรับรถ ซักอาการลูกค้า จุดที่ควรเช็คก่อน และประเมินเวลา/ค่าใช้จ่ายเบื้องต้น',
  },
  customers: {
    title: 'ฐานข้อมูลลูกค้า',
    focus: 'ข้อมูลลูกค้า รถของลูกค้า ยอดใช้จ่าย การติดตามนัด และการดูแลลูกค้าประจำ',
  },
  contacts: {
    title: 'Google Contacts',
    focus: 'การนำเข้า/จับคู่รายชื่อลูกค้าจาก Google Contacts กับฐานลูกค้าร้าน',
  },
  history: {
    title: 'ประวัติงานซ่อม',
    focus: 'ประวัติซ่อมที่ผ่านมา อาการที่เคยเป็น อะไหล่ที่เคยเปลี่ยน และแนวโน้มอาการซ้ำ',
  },
  parts_library: {
    title: 'ผังอะไหล่แท้',
    focus: 'ผังระเบิดอะไหล่ เบอร์พาร์ทแท้ ราคาศูนย์ ชิ้นส่วนที่เกี่ยวข้อง และอะไหล่เทียบ',
  },
  valve: {
    title: 'สเปกระยะวาล์ว',
    focus: 'ระยะห่างวาล์วไอดี/ไอเสีย มาร์ค TDC ขั้นตอนตั้งวาล์ว และแรงขัน',
  },
  wiring: {
    title: 'วงจรสีสายไฟ',
    focus: 'รหัสสีสายไฟ วงจรชาร์จ/สตาร์ท/จุดระเบิด และวิธีไล่วัดไฟ',
  },
  sound: {
    title: 'บันทึกเสียงเครื่องและบรรยายอาการ',
    focus: 'บันทึกเสียงไว้ฟังเอง; แชทไม่ได้วิเคราะห์ไฟล์เสียง จึงให้ช่างเลือกอาการหรือพิมพ์คำบรรยายก่อนแนะนำวิธีตรวจ',
  },
  inspector: {
    title: 'ตรวจสภาพอะไหล่ด้วยกล้อง',
    focus: 'การอ่านสภาพสึกหรอของชิ้นส่วนจากภาพ เกณฑ์เปลี่ยน และคำแนะนำลูกค้า',
  },
  maintenance: {
    title: 'ตารางเช็คระยะ',
    focus: 'ระยะบำรุงรักษาตามกิโลเมตร รายการที่ต้องเปลี่ยน และแพ็คเกจเช็คระยะ',
  },
  tool_maintenance: {
    title: 'บำรุงเครื่องมือช่าง',
    focus: 'การดูแล สอบเทียบ และเลือกใช้เครื่องมือให้ถูกงาน',
  },
  notebook: {
    title: 'สมุดจดงาน',
    focus: 'โน้ตงานที่จดไว้ สรุปเป็นรายการอะไหล่/ค่าแรง และสิ่งที่ต้องทำต่อ',
  },
  calendar: {
    title: 'ปฏิทินนัดหมาย',
    focus: 'นัดหมายลูกค้า คิวงาน และการจัดเวลา',
  },
  ev_manual: {
    title: 'คู่มือจักรยานไฟฟ้า',
    focus: 'งานซ่อมรถไฟฟ้า/จักรยานไฟฟ้า 350W: มอเตอร์ดุม คอนโทรลเลอร์ แบตเตอรี่ มือเร่ง ฮอลล์เซนเซอร์ และความปลอดภัยงานไฟ 48V',
  },
  sync: {
    title: 'คิวซิงค์ / ออฟไลน์',
    focus: 'รายการที่รอซิงค์ สถานะออนไลน์ และการสำรองข้อมูล',
  },
  drive: {
    title: 'สำรองข้อมูล Drive',
    focus: 'การสำรอง/กู้คืนข้อมูลร้านบน Google Drive',
  },
  memory: {
    title: 'ความจำของ AI',
    focus: 'สิ่งที่ AI จำเกี่ยวกับร้าน นโยบายราคา และการสอนความจำใหม่',
  },
  auth: {
    title: 'บัญชี & สิทธิ์เข้าถึง',
    focus: 'บัญชีผู้ใช้ สิทธิ์ของทีมงาน และความปลอดภัยของข้อมูลร้าน',
  },
  settings: {
    title: 'ตั้งค่า',
    focus: 'การตั้งค่า AI เสียง ภาษา/สำเนียง และโหมดการแสดงผล',
  },
};

const baht = (n: number) => `฿${Math.round(n).toLocaleString()}`;

function isToday(iso?: string): boolean {
  if (!iso) return false;
  const d = new Date(iso);
  const now = new Date();
  return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
}

function shortName(name: string, max = 22): string {
  const clean = (name || '').replace(/\s*\([^)]*\)\s*$/, '').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

/** ตัวเลข/ข้อเท็จจริงที่ใช้ซ้ำทั้งตอนสร้างบริบทและทางลัด */
function digest(data: MascotLiveData) {
  const inv = data.inventoryItems || [];
  const outOfStock = inv.filter((i) => i.stock <= 0);
  const runningLow = inv.filter((i) => i.stock > 0 && i.stock <= (i.minThreshold ?? 2));
  const inStock = inv.filter((i) => i.stock > 0);
  const stockValue = inStock.reduce((s, i) => s + (i.costPrice || 0) * i.stock, 0);

  const pend = data.pendingItems || [];
  const invoices = pend.filter((p) => p.type === 'invoice' && Number(p.amount) > 0);
  const todayInvoices = invoices.filter((p) => isToday(p.createdAt));
  const todaySales = todayInvoices.reduce((s, p) => s + Number(p.amount || 0), 0);
  const unsynced = pend.filter((p) => p.status === 'sync_pending').length;
  const lastJobNote = pend.find((p) => p.type === 'repair_note');

  const cust = data.customers || [];
  const topCustomer = [...cust].sort((a, b) => (b.totalSpent || 0) - (a.totalSpent || 0))[0];
  const recentCustomer = [...cust].sort((a, b) => String(b.lastVisit || '').localeCompare(String(a.lastVisit || '')))[0];

  const job = data.activeJob;
  const model = (job?.bikeModel || '').trim();
  const partsTracked = job?.partsUsed?.length || 0;
  const laborTracked = job?.laborItems?.length || 0;
  const jobTotal = (job?.totalPartsCost || 0) + (job?.totalLaborCost || 0);

  return {
    inv, outOfStock, runningLow, inStock, stockValue,
    invoices, todayInvoices, todaySales, unsynced, lastJobNote,
    cust, topCustomer, recentCustomer,
    job, model, partsTracked, laborTracked, jobTotal,
  };
}

export function buildScreenContext(id: MascotScreenId, data: MascotLiveData): MascotScreenContext {
  const meta = SCREEN_META[id] || SCREEN_META.dashboard;
  const d = digest(data);
  const facts: string[] = [];
  let hint = '';

  if (d.model) {
    facts.push(
      `เคสที่เปิดอยู่: ${d.model}` +
        (d.job.customerName ? ` ของ ${d.job.customerName}` : '') +
        (d.job.licensePlate ? ` ทะเบียน ${d.job.licensePlate}` : '') +
        (d.job.symptoms ? ` อาการ: ${d.job.symptoms}` : ''),
    );
  }

  switch (id) {
    case 'inventory': {
      facts.push(`อะไหล่ในระบบ ${d.inv.length} รายการ มีของพร้อมขาย ${d.inStock.length} รายการ หมดสต็อก ${d.outOfStock.length} รายการ`);
      if (d.runningLow.length) {
        facts.push(`ใกล้หมด: ${d.runningLow.slice(0, 6).map((i) => `${i.name} (เหลือ ${i.stock})`).join(', ')}`);
      }
      if (d.stockValue > 0) facts.push(`มูลค่าทุนของในคลังประมาณ ${baht(d.stockValue)}`);
      hint = d.runningLow.length
        ? `${shortName(d.runningLow[0].name)} เหลือ ${d.runningLow[0].stock} ชิ้น ให้ช่วยคิดยอดสั่งไหมครับ`
        : d.inStock.length === 0
        ? 'คลังยังไม่มีของรับเข้า ให้ช่วยวางรายการสต็อกตั้งต้นไหมครับ'
        : 'ถามเรื่องสต็อก ราคา หรือของเทียบได้เลยครับ';
      break;
    }
    case 'invoice': {
      const dr = data.invoiceDraft;
      if (dr) {
        facts.push(
          `บิลที่เปิดอยู่: ${dr.customerName || 'ลูกค้าหน้าร้าน'}${dr.bikeModel ? ` • ${dr.bikeModel}` : ''}` +
            ` • อะไหล่ ${dr.partCount || 0} รายการ ค่าแรง ${dr.laborCount || 0} รายการ` +
            (dr.total ? ` • ยอดรวม ${baht(dr.total)}` : ''),
        );
      }
      if (d.partsTracked + d.laborTracked > 0) {
        facts.push(`รายการที่ track ในเคส: อะไหล่ ${d.partsTracked} ค่าแรง ${d.laborTracked} รวม ${baht(d.jobTotal)}`);
      }
      hint = dr?.total
        ? `บิลนี้ ${baht(dr.total)} ให้ช่วยตรวจรายการก่อนบันทึกไหมครับ`
        : 'บอกงานที่ทำมาได้เลย เดี๋ยวช่วยแตกเป็นค่าแรง/อะไหล่ให้ครับ';
      break;
    }
    case 'new_case': {
      facts.push(`ลูกค้าในระบบ ${d.cust.length} ราย`);
      hint = 'เล่าอาการที่ลูกค้าแจ้งมาได้เลย เดี๋ยวช่วยไล่จุดเช็คให้ครับ';
      break;
    }
    case 'customers':
    case 'contacts': {
      facts.push(`ลูกค้าในระบบ ${d.cust.length} ราย`);
      if (d.topCustomer?.totalSpent) facts.push(`ลูกค้ายอดสูงสุด: ${d.topCustomer.name} ${baht(d.topCustomer.totalSpent)} (${d.topCustomer.repairCount || 0} ครั้ง)`);
      if (d.recentCustomer?.name) facts.push(`เข้าร้านล่าสุด: ${d.recentCustomer.name} (${d.recentCustomer.bikeModel || '-'}) เมื่อ ${d.recentCustomer.lastVisit || '-'}`);
      hint = d.cust.length ? `มีลูกค้า ${d.cust.length} ราย อยากดูใครหรือให้สรุปกลุ่มไหนครับ` : 'ยังไม่มีลูกค้าในระบบ บอกชื่อ/ทะเบียนมาเดี๋ยวช่วยบันทึกครับ';
      break;
    }
    case 'history': {
      facts.push(`ประวัติในระบบ ${data.pendingItems.length} รายการ เป็นบิล ${d.invoices.length} ใบ`);
      if (data.historyFilter) facts.push(`กำลังดูประวัติของ: ${data.historyFilter}`);
      hint = data.historyFilter ? `ให้สรุปประวัติของ ${shortName(data.historyFilter)} ไหมครับ` : 'อยากย้อนดูงานของใครหรือรุ่นไหน บอกได้เลยครับ';
      break;
    }
    case 'sync':
    case 'drive': {
      facts.push(`สถานะ: ${data.isOnline ? 'ออนไลน์' : 'ออฟไลน์'} • รอซิงค์ ${d.unsynced} รายการ`);
      hint = d.unsynced ? `มี ${d.unsynced} รายการรอซิงค์ครับ` : 'ข้อมูลซิงค์ครบแล้วครับ';
      break;
    }
    case 'valve':
    case 'wiring':
    case 'sound':
    case 'inspector':
    case 'parts_library':
    case 'ev_manual':
    case 'maintenance': {
      hint = d.model ? `กำลังดู ${meta.title} — ถามของ ${d.model} ได้เลยครับ` : `บอกรุ่นรถมา เดี๋ยวตอบ${meta.title}ตรงรุ่นให้ครับ`;
      break;
    }
    case 'dashboard': {
      facts.push(`วันนี้ออกบิล ${d.todayInvoices.length} ใบ ยอด ${baht(d.todaySales)}`);
      facts.push(`คลัง: หมด ${d.outOfStock.length} / ใกล้หมด ${d.runningLow.length} จาก ${d.inv.length} รายการ • ลูกค้า ${d.cust.length} ราย • รอซิงค์ ${d.unsynced}`);
      hint = d.model
        ? `เคส ${d.model} ยังเปิดอยู่ ให้ช่วยต่อตรงไหนครับ`
        : d.todayInvoices.length
        ? `วันนี้ ${d.todayInvoices.length} บิล ${baht(d.todaySales)} แล้วครับ`
        : 'พร้อมช่วยครับลูกพี่ แตะเพื่อคุยได้เลย';
      break;
    }
    default:
      hint = `อยู่หน้า${meta.title} — ถามได้ทุกเรื่องครับ`;
  }

  const dr = data.invoiceDraft;
  const stats: Array<{ label: string; value: string }> =
    id === 'dashboard'
      ? [
          { label: 'บิลวันนี้', value: String(d.todayInvoices.length) },
          { label: 'ยอดวันนี้', value: baht(d.todaySales) },
          { label: 'ของใกล้หมด', value: String(d.runningLow.length) },
        ]
      : id === 'inventory'
      ? [
          { label: 'ทั้งหมด', value: String(d.inv.length) },
          { label: 'ใกล้หมด', value: String(d.runningLow.length) },
          { label: 'หมด', value: String(d.outOfStock.length) },
        ]
      : id === 'invoice' && dr
      ? [
          { label: 'อะไหล่', value: String(dr.partCount || 0) },
          { label: 'ค่าแรง', value: String(dr.laborCount || 0) },
          { label: 'ยอดรวม', value: baht(dr.total || 0) },
        ]
      : id === 'customers' || id === 'contacts'
      ? [{ label: 'ลูกค้าในระบบ', value: String(d.cust.length) }]
      : id === 'history'
      ? [
          { label: 'ประวัติ', value: String(data.pendingItems.length) },
          { label: 'บิล', value: String(d.invoices.length) },
        ]
      : id === 'sync' || id === 'drive'
      ? [
          { label: 'สถานะ', value: data.isOnline ? 'ออนไลน์' : 'ออฟไลน์' },
          { label: 'รอซิงค์', value: String(d.unsynced) },
        ]
      : [];

  const capabilities = getMascotScreenCapabilities(id);
  if (capabilities.length) {
    facts.push(
      `ความสามารถที่ยืนยันแล้วในหน้านี้: ${capabilities.map((item) =>
        `[${item.group}] ${item.label} — ${item.purpose} (ระดับ ${item.safety})`
      ).join(' | ')}`,
    );
  }
  // RCMB รู้จักแผนที่ระบบทั้งหมด แต่ต้องคงหน้าปัจจุบันเป็นขอบเขตหลักของผู้ใช้
  facts.push(buildMascotWorkspaceMap(id));

  return { id, title: meta.title, focus: meta.focus, facts, hint, stats };
}

/** สุ่มแบบกำหนด seed ได้ — กดรีเฟรชแล้วได้ชุดใหม่ แต่ไม่กระพริบเปลี่ยนเองทุกเรนเดอร์ */
function seededShuffle<T>(list: T[], seed: number): T[] {
  const out = [...list];
  let s = (seed * 9301 + 49297) % 233280;
  for (let i = out.length - 1; i > 0; i--) {
    s = (s * 9301 + 49297) % 233280;
    const j = Math.floor((s / 233280) * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

interface Candidate {
  text: string;
  /** ยิ่งมากยิ่งเกี่ยวกับสถานการณ์ตอนนี้ */
  weight: number;
}

/**
 * ทางลัดคำถามจากข้อมูลจริง ณ ตอนนี้ (ใช้ตอน AI ยังไม่ได้เสนอเอง / ออฟไลน์)
 * ทุกข้อเป็น "ข้อความธรรมดา" ที่ส่งให้ AI ตอบอิสระ — ไม่ใช่คำสั่งที่ระบบดักไว้
 */
export function buildSuggestions(
  ctx: MascotScreenContext,
  data: MascotLiveData,
  opts: { seed?: number; lastUserText?: string; max?: number } = {},
): string[] {
  const d = digest(data);
  const c: Candidate[] = [];
  const add = (text: string | false | null | undefined, weight = 1) => {
    if (text) c.push({ text, weight });
  };
  const m = d.model;
  const hour = new Date().getHours();

  switch (ctx.id) {
    case 'inventory':
      add(d.runningLow[0] && `ควรสั่ง ${shortName(d.runningLow[0].name)} เพิ่มกี่ชิ้น`, 5);
      add(d.runningLow.length > 1 && `จัดลำดับของใกล้หมด ${d.runningLow.length} รายการ`, 4);
      add(d.inStock.length === 0 && 'ร้านเปิดใหม่ควรสต็อกอะไรก่อน', 5);
      add(d.outOfStock.length > 0 && d.inStock.length > 0 && `ของหมด ${d.outOfStock.length} รายการ อันไหนต้องรีบสั่ง`, 4);
      add(m && `อะไหล่สิ้นเปลือง ${m} ควรมีติดร้านอะไรบ้าง`, 3);
      add(d.inStock[0] && `ราคาขาย ${shortName(d.inStock[0].name)} เหมาะไหม`, 2);
      add(d.stockValue > 0 && 'ของตัวไหนจมทุนนานสุด', 2);
      add('ตั้งราคาขายให้ได้กำไรเท่าไหร่ดี', 1);
      add(d.inv[0] && `${shortName(d.inv[0].name)} มีของเทียบอะไรใช้แทนได้`, 2);
      add(d.inv.length > 0 && 'หมวดไหนควรสต็อกเยอะสุด', 1.5);
      add('หาร้านส่งอะไหล่ราคาดีให้หน่อย', 1);
      break;
    case 'invoice':
      add(data.invoiceDraft?.total ? 'ตรวจบิลนี้ให้หน่อย มีอะไรตกหล่นไหม' : null, 5);
      add(m && `ค่าแรงมาตรฐานงาน ${m} คิดเท่าไหร่`, 4);
      add(d.job.symptoms && `อาการ "${shortName(d.job.symptoms, 18)}" ควรมีรายการอะไรในบิล`, 4);
      add(data.invoiceDraft?.total ? 'ลด 10% แล้วยังเหลือกำไรเท่าไหร่' : null, 3);
      add('อธิบายบิลนี้ให้ลูกค้าเข้าใจง่ายๆ', 2);
      add('ลูกค้าเอาอะไหล่มาเอง คิดค่าแรงยังไง', 2);
      add('เขียนเงื่อนไขรับประกันงานนี้ให้หน่อย', 1);
      break;
    case 'new_case':
      add(m && `${m} เข้ามาบ่อยด้วยอาการอะไร`, 4);
      add('ควรถามลูกค้าอะไรบ้างตอนรับรถ', 3);
      add(d.recentCustomer?.name && `${shortName(d.recentCustomer.name)} เคยซ่อมอะไรไว้`, 3);
      add('สตาร์ทไม่ติด ไล่เช็คจากตรงไหนก่อน', 2);
      add('ประเมินเวลาซ่อมให้ลูกค้ายังไงดี', 1);
      break;
    case 'customers':
    case 'contacts':
      add(d.topCustomer?.totalSpent ? `สรุปประวัติ ${shortName(d.topCustomer.name)}` : null, 4);
      add(d.recentCustomer?.name && `${shortName(d.recentCustomer.name)} ถึงรอบเช็คอะไรแล้ว`, 4);
      add(d.cust.length > 3 && 'ลูกค้าคนไหนหายไปนาน ควรทักกลับ', 3);
      add(d.cust.length > 0 && 'ร่างข้อความนัดเช็คระยะส่งลูกค้า', 2);
      add(d.cust.length === 0 && 'เพิ่มลูกค้าใหม่ต้องเก็บข้อมูลอะไรบ้าง', 4);
      add('ทำโปรลูกค้าประจำแบบไหนดี', 1);
      break;
    case 'history':
      add(data.historyFilter && `สรุปประวัติซ่อมของ ${shortName(data.historyFilter)}`, 5);
      add(data.historyFilter && 'มีอาการไหนเป็นซ้ำบ้าง', 4);
      add(d.invoices.length > 0 && 'งานแบบไหนทำเงินให้ร้านมากสุด', 3);
      add(d.lastJobNote?.bikeModel && `งานล่าสุด ${shortName(d.lastJobNote.bikeModel)} ควรนัดตามเมื่อไหร่`, 3);
      add('รุ่นไหนเข้าร้านบ่อยสุด', 2);
      break;
    case 'parts_library':
      add(m && `เบอร์พาร์ทแท้ที่เปลี่ยนบ่อยของ ${m}`, 4);
      add(m && `${m} ใช้อะไหล่ร่วมกับรุ่นไหนได้บ้าง`, 3);
      add('แท้กับเทียบ ต่างกันตรงไหน คุ้มไหม', 2);
      add('หาเบอร์พาร์ทจากชื่ออะไหล่ให้หน่อย', 2);
      break;
    case 'valve':
      add(m ? `ระยะวาล์ว ${m} ตั้งเท่าไหร่` : 'ระยะวาล์ว Wave 110i ตั้งเท่าไหร่', 5);
      add(m && `ขั้นตอนหา TDC ของ ${m}`, 4);
      add('วาล์วดังหลังตั้งแล้ว เกิดจากอะไร', 3);
      add('ตั้งวาล์วตอนเครื่องร้อนได้ไหม', 2);
      break;
    case 'wiring':
      add(m ? `สีสายไฟชาร์จ ${m}` : 'ไล่วงจรไฟชาร์จยังไง', 5);
      add('ไฟไม่ชาร์จ วัดตรงไหนก่อน', 4);
      add(m && `ตำแหน่งฟิวส์/รีเลย์ ${m}`, 3);
      add('วัดคอยล์จุดระเบิดค่าเท่าไหร่ถึงปกติ', 2);
      break;
    case 'sound':
      add(m ? `${m} เสียงดังแต๊กๆ ที่ฝาสูบ คืออะไร` : 'เสียงแต๊กๆ ที่ฝาสูบ คืออะไร', 4);
      add('แยกเสียงโซ่ราวลิ้นกับวาล์วยังไง', 3);
      add('เสียงหอนตอนเร่ง เกิดจากอะไรได้บ้าง', 3);
      add('บรรยายเสียงยังไงให้แชทช่วยแนะนำขั้นตอนตรวจได้', 2);
      break;
    case 'inspector':
      add('ผ้าเบรกเหลือเท่าไหร่ต้องเปลี่ยน', 4);
      add('ดูสีหัวเทียนบอกอะไรได้บ้าง', 3);
      add(m && `สายพาน ${m} ดูยังไงว่าหมดอายุ`, 3);
      add('ถ่ายรูปมุมไหนให้ AI ดูชัดสุด', 2);
      break;
    case 'maintenance':
      add(m ? `${m} ครบระยะต้องเปลี่ยนอะไรบ้าง` : 'เช็คระยะ 10,000 กม. ทำอะไรบ้าง', 5);
      add('จัดแพ็คเกจเช็คระยะให้ร้านหน่อย', 3);
      add('น้ำมันเฟืองท้ายเปลี่ยนทุกกี่โล', 2);
      break;
    case 'tool_maintenance':
      add('ประแจปอนด์ควรสอบเทียบบ่อยแค่ไหน', 3);
      add(m && `งาน ${m} ต้องเตรียมเครื่องมือพิเศษอะไร`, 4);
      add('เครื่องมือชิ้นไหนควรลงทุนก่อน', 2);
      break;
    case 'notebook':
      add('สรุปโน้ตล่าสุดเป็นรายการอะไหล่', 4);
      add('แปลงโน้ตเป็นบิลให้หน่อย', 3);
      add(m && `จดงาน ${m} ควรบันทึกอะไรบ้าง`, 2);
      break;
    case 'calendar':
      add(d.recentCustomer?.name && `นัด ${shortName(d.recentCustomer.name)} เช็คระยะเมื่อไหร่ดี`, 4);
      add('จัดคิวงานพรุ่งนี้ให้หน่อย', 3);
      add('ร่างข้อความเตือนนัดลูกค้า', 2);
      break;
    case 'ev_manual':
      add(m && `${shortName(m)} เป็นรถไฟฟ้า ต้องเช็คอะไรบ้าง`, 5);
      add('ไฟติดแต่บิดแล้วไม่วิ่ง ไล่ยังไง', 4);
      add('แรงดันแบต 48V เต็มชาร์จต้องได้เท่าไหร่', 3);
      add('ข้อห้ามความปลอดภัยตอนทำงานกับแบตลิเธียม', 3);
      break;
    case 'sync':
    case 'drive':
      add(d.unsynced > 0 && `มี ${d.unsynced} รายการรอซิงค์ ต้องทำอะไร`, 5);
      add('ถ้าเครื่องพัง ข้อมูลร้านหายไหม', 3);
      add('ควรสำรองข้อมูลบ่อยแค่ไหน', 2);
      break;
    case 'memory':
      add('ตอนนี้จำอะไรเกี่ยวกับร้านไว้บ้าง', 4);
      add('จำไว้ว่าร้านเราคิดค่าแรงขั้นต่ำเท่าไหร่', 3);
      add('ควรสอนอะไรให้ AI ตอบแม่นขึ้น', 2);
      break;
    case 'auth':
    case 'settings':
      add('แต่ละสิทธิ์ทำอะไรได้บ้าง', 2);
      add('ตั้งค่าเสียงตอบให้เร็วขึ้นยังไง', 2);
      add('โหมดภาษาอีสานต่างจากไทยกลางยังไง', 1);
      break;
    default: {
      // dashboard — เลือกตามสถานการณ์ร้านตอนนี้
      add(m && d.job.symptoms && `${m} ${shortName(d.job.symptoms, 16)} เช็คอะไรต่อ`, 6);
      add(m && !d.job.symptoms && `${m} มีจุดอ่อนอะไรที่ควรเช็ค`, 4);
      add(d.partsTracked + d.laborTracked > 0 && 'สรุปงานเคสนี้แล้วออกบิลเลย', 5);
      add(d.runningLow.length > 0 && `ของใกล้หมด ${d.runningLow.length} รายการ สั่งอะไรก่อน`, 4);
      add(d.todayInvoices.length > 0 && 'สรุปยอดขายวันนี้ให้หน่อย', hour >= 16 ? 5 : 3);
      add(d.unsynced > 0 && `ซิงค์งานที่ค้าง ${d.unsynced} รายการ`, 2);
      add(hour < 11 && 'วันนี้ควรเริ่มงานไหนก่อน', 3);
      add(hour >= 17 && 'ปิดร้านวันนี้ต้องเช็คอะไรบ้าง', 3);
      add(!m && 'รับรถเข้าใหม่ ช่วยเปิดเคสให้หน่อย', 3);
      add(d.recentCustomer?.name && `${shortName(d.recentCustomer.name)} ควรนัดกลับมาเมื่อไหร่`, 2);
      add('รถสตาร์ทติดยากตอนเช้า เกิดจากอะไร', 1);
      add(d.cust.length === 0 && 'เริ่มเก็บฐานลูกค้ายังไงดี', 2);
      add(d.todayInvoices.length === 0 && hour >= 12 && 'วันนี้ยังไม่มีบิล ทำโปรอะไรดึงลูกค้าดี', 2);
      add(d.inStock.length === 0 && d.inv.length > 0 && 'ช่วยวางแผนรับของเข้าคลังรอบแรก', 2);
      add('ตั้งราคาค่าแรงมาตรฐานของร้านยังไง', 1);
      add('เครื่องสะดุดตอนเร่ง ไล่เช็คอะไรก่อน', 1);
    }
  }

  // ข้อที่ใช้ได้ทุกหน้า (น้ำหนักต่ำ ไว้เติมให้ครบ)
  add(m && ctx.id !== 'dashboard' && `เคส ${m} ถึงไหนแล้ว ทำอะไรต่อ`, 1.5);
  add(`หน้า${ctx.title}นี้ ช่วยอะไรได้บ้าง`, 0.4);

  const last = (opts.lastUserText || '').trim();
  const seed = opts.seed ?? 0;
  const max = opts.max ?? 4;

  // ข้อที่ตรงสถานการณ์ที่สุด 2 ข้อแรกอยู่เสมอ ที่เหลือหมุนเวียนตาม seed → กดรีเฟรชได้ชุดใหม่
  const seen = new Set<string>();
  const ranked = seededShuffle(c, seed)
    .sort((x, y) => y.weight - x.weight)
    .filter((cand) => {
      if (cand.text === last || seen.has(cand.text)) return false;
      seen.add(cand.text);
      return true;
    });
  const pinned = ranked.slice(0, Math.min(2, max));
  const pool = ranked.slice(pinned.length);
  const need = Math.max(0, max - pinned.length);
  const start = pool.length > need ? (seed * need) % pool.length : 0;
  const rest = pool.length > need ? Array.from({ length: need }, (_, i) => pool[(start + i) % pool.length]) : pool;
  const out = [...pinned, ...rest].map((cand) => cand.text);
  return out;
}
