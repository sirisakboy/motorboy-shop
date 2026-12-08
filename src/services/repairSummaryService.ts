import type { ActiveJob, JobLaborItem, JobPartItem } from '../types/job';
import { createAutoBill } from './autoBillService';
import { OWN_PARTS_WARRANTY, type BillMode } from './laborCatalog';

export interface RepairInvoiceLine {
  id: string;
  name: string;
  quantity: number;
  cost: number;
  price: number;
  type: 'part' | 'labor';
  partNo?: string;
  note?: string;
  partId?: string;
  source?: 'biggo' | 'inventory' | 'manual' | 'ai' | 'job';
}

export interface ChatSnippet {
  role: string;
  content: string;
}

export interface RepairSummary {
  customerName: string;
  phone?: string;
  licensePlate?: string;
  bikeModel: string;
  symptoms: string;
  diagnosis: string;
  workDone: string[];
  parts: RepairInvoiceLine[];
  labors: RepairInvoiceLine[];
  partsTotal: number;
  laborTotal: number;
  grandTotal: number;
  /** ชื่องานแพ็คเกจ (ถ้ามาจากแพ็คเกจงานใหญ่) */
  packageName?: string;
  /** เงื่อนไขรับประกันที่พิมพ์ลงบิล เช่น "รับประกันควันขาว 3 เดือน" */
  warranty?: string;
  /** เครื่องมือพิเศษที่ช่างต้องเตรียมก่อนรื้อ */
  toolsToPrepare?: string[];
  invoiceTitle: string;
  invoiceDetails: string;
  chatExcerpt: string;
  generatedAt: string;
  /** โหมดราคา: shop = อะไหล่ร้าน / own-parts = ลูกค้านำมาเอง */
  billMode: BillMode;
}

export interface RepairSummaryExtra {
  packageName?: string;
  warranty?: string;
  toolsToPrepare?: string[];
  billMode?: BillMode;
}

export type ActiveJobPartInput = Pick<JobPartItem, 'name' | 'partNo' | 'partId' | 'price' | 'cost' | 'note' | 'source'> & {
  quantity?: number;
};

/** Add selected invoice lines to the active job, merging only identical part, price, and note modes. */
export function addPartsToActiveJob(job: ActiveJob, incoming: ActiveJobPartInput[]): ActiveJob {
  const partsUsed = [...(job.partsUsed || [])];
  for (const part of incoming) {
    const quantity = Math.max(1, Math.floor(Number(part.quantity) || 1));
    const existingIndex = partsUsed.findIndex((item) =>
      item.name.trim().toLowerCase() === part.name.trim().toLowerCase()
        && String(item.partId || '') === String(part.partId || '')
        && Number(item.price) === Number(part.price)
        && String(item.note || '') === String(part.note || '')
    );
    if (existingIndex >= 0) {
      const existing = partsUsed[existingIndex];
      partsUsed[existingIndex] = { ...existing, quantity: (existing.quantity || 1) + quantity };
    } else {
      partsUsed.push({
        id: `part-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: part.name,
        partNo: part.partNo,
        partId: part.partId,
        quantity,
        price: part.price,
        cost: part.cost || 0,
        note: part.note,
        source: part.source,
      });
    }
  }
  return {
    ...job,
    partsUsed,
    totalPartsCost: partsUsed.reduce((sum, part) => sum + part.price * (part.quantity || 1), 0),
  };
}

function toNumber(v: unknown, fallback = 0): number {
  const n = typeof v === 'string' ? parseFloat(v) : (v as number);
  if (typeof n !== 'number' || Number.isNaN(n) || n < 0) return fallback;
  return n;
}

function cleanText(s: unknown, max = 220): string {
  if (typeof s !== 'string') return '';
  return s
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/[#*_`>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function samePartLine(
  left: { name?: string; note?: string; partId?: string; partNo?: string },
  right: { name?: string; note?: string; partId?: string; partNo?: string },
): boolean {
  if ((left.name || '').trim().toLowerCase() !== (right.name || '').trim().toLowerCase()) return false;
  if (cleanText(left.note, 180).toLowerCase() !== cleanText(right.note, 180).toLowerCase()) return false;
  if (left.partId && right.partId && left.partId !== right.partId) return false;
  const leftPartNo = left.partNo?.trim().toLowerCase();
  const rightPartNo = right.partNo?.trim().toLowerCase();
  if (leftPartNo && rightPartNo && leftPartNo !== rightPartNo) return false;
  return true;
}

function normalizeParts(parts: JobPartItem[] = []): RepairInvoiceLine[] {
  const normalized: RepairInvoiceLine[] = [];
  for (const p of parts) {
    const name = (p.name || '').trim();
    if (!name) continue;
    const note = cleanText(p.note, 180);
    const qty = Math.max(1, Math.round(toNumber((p as { quantity?: unknown }).quantity, 1)) || 1);
    const price = toNumber(p.price, 0);
    const cost = toNumber(p.cost, 0);
    const existing = normalized.find((item) => samePartLine(item, { ...p, name, note }));
    if (existing) {
      existing.quantity += qty;
      // keep the highest sell price seen, keep lowest cost seen
      if (price > existing.price) existing.price = price;
      if (cost > 0 && (existing.cost === 0 || cost < existing.cost)) existing.cost = cost;
      if (p.partNo && !existing.partNo) existing.partNo = p.partNo;
      if (p.partId && !existing.partId) existing.partId = p.partId;
    } else {
      normalized.push({
        id: p.id || `part-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name,
        quantity: qty,
        cost,
        price,
        type: 'part',
        partNo: p.partNo,
        partId: p.partId,
        note: note || undefined,
        source: p.source || 'manual',
      });
    }
  }
  return normalized.filter((i) => i.price > 0 || i.quantity > 0);
}

function normalizeLabors(labors: JobLaborItem[] = []): RepairInvoiceLine[] {
  const map = new Map<string, RepairInvoiceLine>();
  for (const l of labors) {
    const name = (l.name || '').trim();
    if (!name) continue;
    const key = name.toLowerCase();
    const price = toNumber(l.price, 0);
    const existing = map.get(key);
    if (existing) {
      existing.price += price;
      if (l.note && existing.note && !existing.note.includes(l.note)) {
        existing.note = `${existing.note} / ${l.note}`;
      } else if (l.note && !existing.note) {
        existing.note = l.note;
      }
    } else {
      map.set(key, {
        id: l.id || `labor-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name,
        quantity: 1,
        cost: 0,
        price,
        type: 'labor',
        note: l.note,
        source: 'job',
      });
    }
  }
  return [...map.values()];
}

export interface LooseLineItem {
  name?: string;
  price?: number | string;
  type?: string;
  quantity?: number | string;
  cost?: number | string;
  note?: string;
  partNo?: string;
  partId?: string;
}

/** แกะ string เพี้ยนๆ ให้เป็น object เช่น "หัวเทียน NGK 85฿" -> {name, price} */
function parseLooseLineItem(s: string): LooseLineItem | null {
  const text = s.trim();
  if (!text) return null;
  const m = text.match(/^(.*?)\s*(\d{1,6})\s*(?:฿|บาท)?\s*$/);
  if (m) {
    const name = m[1].replace(/[•\-–:]+$/g, '').trim();
    if (!name) return null;
    return { name, price: parseInt(m[2], 10) };
  }
  // ไม่มีตัวเลขเลย — เก็บเป็นชื่ออย่างเดียว ให้ปลายทางถามราคาเพิ่ม
  if (text.length >= 2 && text.length <= 80) return { name: text };
  return null;
}

/**
 * บีบทุก format ของ lineItems ให้เป็น object array มาตรฐาน
 * รับได้ทั้ง: object[], string[] ("ชื่อ ราคา"), JSON string, object เดี่ยว, อื่นๆ -> []
 * ใช้ร่วมกันทั้ง GarageActionCard, QuickInvoiceModal และ normalizeAiLineItems
 */
export function coerceInvoiceLineItems(input: unknown): LooseLineItem[] {
  if (!input) return [];
  if (typeof input === 'string') {
    const t = input.trim();
    if (!t) return [];
    // ลองเป็น JSON ก่อน (AI ชอบส่ง stringified array/object)
    if ((t.startsWith('[') && t.endsWith(']')) || (t.startsWith('{') && t.endsWith('}'))) {
      try {
        return coerceInvoiceLineItems(JSON.parse(t));
      } catch {
        // ไม่ใช่ JSON จริง — ตกลงไป parse แบบ loose
      }
    }
    const one = parseLooseLineItem(t);
    return one ? [one] : [];
  }
  if (Array.isArray(input)) {
    const out: LooseLineItem[] = [];
    for (const el of input) {
      if (!el) continue;
      if (typeof el === 'string') {
        const one = parseLooseLineItem(el);
        if (one) out.push(one);
      } else if (typeof el === 'object') {
        out.push(el as LooseLineItem);
      }
    }
    return out;
  }
  if (typeof input === 'object') return [input as LooseLineItem];
  return [];
}

function normalizeAiLineItems(
  items: unknown = []
): { parts: RepairInvoiceLine[]; labors: RepairInvoiceLine[] } {
  const parts: RepairInvoiceLine[] = [];
  const labors: RepairInvoiceLine[] = [];
  coerceInvoiceLineItems(items).forEach((raw, idx) => {
    const name = (raw.name || '').trim();
    if (!name) return;
    const type = raw.type === 'labor' ? 'labor' : 'part';
    const line: RepairInvoiceLine = {
      id: `ai-${Date.now()}-${idx}`,
      name,
      quantity: Math.max(1, Math.round(toNumber(raw.quantity, 1)) || 1),
      cost: toNumber(raw.cost, 0),
      price: toNumber(raw.price, 0),
      type,
      note: typeof raw.note === 'string' ? raw.note.slice(0, 120) : undefined,
      partNo: typeof raw.partNo === 'string' ? raw.partNo : undefined,
      partId: typeof raw.partId === 'string' ? raw.partId : undefined,
      source: 'ai',
    };
    if (type === 'labor') labors.push(line);
    else parts.push(line);
  });
  return { parts, labors };
}

function extractDiagnosisFromChat(history: ChatSnippet[] = []): string {
  const assistants = history.filter((h) => h.role === 'assistant' && typeof h.content === 'string').slice(-6);
  const candidates: string[] = [];
  for (const m of assistants) {
    const lines = m.content.split('\n').map((l) => l.trim()).filter(Boolean);
    for (const line of lines) {
      // ตัดหมายเลขข้อหน้าบรรทัดออกก่อน ("2. สาเหตุที่...") — ไม่งั้นคำวินิจฉัยจะขึ้นต้นด้วยเลขข้อหลุดบริบท
      const bare = line.replace(/^\s*(?:\d+|[a-z])[.)]\s*/, '');
      if (/สาเหตุ|วินิจฉัย|วิเคราะห์|สรุปงาน|พบว่า|น่าจะเป็นที่/i.test(bare)) {
        const c = cleanText(bare, 160);
        // กันสรุปซ้ำ: ข้อความ AI มักย้ำหัวเรื่องเดิมหลายบรรทัด → เคยเห็น "สาเหตุ... / สาเหตุ..." ซ้อนในการ์ดเดียว
        const head = c.slice(0, 24);
        if (c.length > 8 && !candidates.some((prev) => prev.slice(0, 24) === head || prev.includes(c))) candidates.push(c);
      }
    }
  }
  return candidates.slice(-2).join(' / ').slice(0, 280);
}

function extractWorkDoneFromChat(history: ChatSnippet[] = []): string[] {
  const out: string[] = [];
  const users = history.filter((h) => h.role === 'user' && typeof h.content === 'string').slice(-8);
  for (const m of users) {
    const text = m.content;
    if (/เปลี่ยน|ถอด|ล้าง|ตั้งวาล์ว|ผ่าเครื่อง|ซ่อม|เช็ค|ตรวจ|ทำ|เสร็จ|ส่งมอบ/i.test(text)) {
      const c = cleanText(text, 120);
      if (c.length > 4 && !out.includes(c)) out.push(c);
    }
  }
  return out.slice(-4);
}

/**
 * สรุปงานซ่อมจากเคสปัจจุบัน + รายการที่ track ไว้ + บทสนทนา
 * ใช้แปะลง QuickInvoiceModal แบบอัตโนมัติ แยกค่าแรง/ค่าอะไหล่ชัดเจน
 */
export function generateRepairSummary(
  job: ActiveJob,
  chatHistory: ChatSnippet[] = [],
  aiLineItems?: unknown,
  extra?: RepairSummaryExtra,
): RepairSummary {
  const trackedParts = normalizeParts(job.partsUsed || []);
  const trackedLabors = normalizeLabors(job.laborItems || []);

  // AI lineItems (จาก garage_action create_invoice) เอามาผสาน ไม่ใช่ทับ
  // แค่ส่ง lineItems ที่ถูกต้องมา — grandTotal จะคำนวณให้เองทันที
  let aiParts: RepairInvoiceLine[] = [];
  let aiLabors: RepairInvoiceLine[] = [];
  const coerced = coerceInvoiceLineItems(aiLineItems);
  if (coerced.length > 0) {
    const norm = normalizeAiLineItems(coerced);
    aiParts = norm.parts;
    aiLabors = norm.labors;
  }

  // ผสาน: ใช้ tracked เป็นหลัก, กันรายการ AI ซ้ำ แต่คงบรรทัดชื่อเดียวกันที่มีหมายเหตุ/โหมดราคาไม่เหมือนกัน
  const partNames = new Set(trackedParts.map((p) => p.name.toLowerCase()));
  const laborNames = new Set(trackedLabors.map((l) => l.name.toLowerCase()));
  for (const p of aiParts) {
    if (!trackedParts.some((tracked) => samePartLine(tracked, p))) {
      trackedParts.push(p);
    }
  }
  for (const l of aiLabors) {
    if (!laborNames.has(l.name.toLowerCase())) {
      trackedLabors.push(l);
      laborNames.add(l.name.toLowerCase());
    }
  }

  // Auto-populate อะไหล่ลงบิลอัตโนมัติ: ถ้ายังไม่มีอะไหล่ในงาน ดึงจากแชทหรือแคตตาล็อกร้าน/แพ็คเกจ
  let autoPkgName = extra?.packageName;
  let autoWarranty = extra?.warranty;
  let autoTools = extra?.toolsToPrepare;

  if (trackedParts.length === 0) {
    // 1) ตรวจดู RECOMMENDED_PARTS ใน chatHistory
    for (const snippet of chatHistory) {
      if (typeof snippet.content === 'string') {
        const match = snippet.content.match(/<!--RECOMMENDED_PARTS:([\s\S]*?)-->/);
        if (match) {
          try {
            const list = JSON.parse(match[1]);
            if (Array.isArray(list)) {
              list.forEach((partName, idx) => {
                const name = typeof partName === 'string' ? partName.trim() : '';
                if (name && !partNames.has(name.toLowerCase())) {
                  trackedParts.push({
                    id: `chat-part-${Date.now()}-${idx}`,
                    name,
                    quantity: 1,
                    cost: 0,
                    price: 0,
                    type: 'part',
                    source: 'ai',
                  });
                  partNames.add(name.toLowerCase());
                }
              });
            }
          } catch {
            // ignore
          }
        }
      }
    }

    // 2) รัน autoBillService ด้วยอาการ + รุ่นรถ + ประวัติการคุย
    const combinedChat = chatHistory.map((c) => c.content).join(' ');
    const query = [job.symptoms, job.bikeModel, combinedChat].filter(Boolean).join(' ');
    if (query.trim().length > 0) {
      const autoDraft = createAutoBill(query, 'motorcycle', job.customerName, job.bikeModel);
      if (autoDraft.items.length > 0) {
        for (const item of autoDraft.items) {
          if (item.kind === 'part' && !partNames.has(item.name.toLowerCase())) {
            trackedParts.push({
              id: `autobill-part-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              name: item.name,
              quantity: item.qty || 1,
              cost: 0,
              price: item.unitPrice || 0,
              type: 'part',
              partNo: item.partNo,
              note: item.note,
              source: 'ai',
            });
            partNames.add(item.name.toLowerCase());
          } else if (item.kind === 'labor' && trackedLabors.length === 0 && !laborNames.has(item.name.toLowerCase())) {
            trackedLabors.push({
              id: `autobill-labor-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              name: item.name,
              quantity: item.qty || 1,
              cost: 0,
              price: item.unitPrice || 0,
              type: 'labor',
              note: item.note,
              source: 'job',
            });
            laborNames.add(item.name.toLowerCase());
          }
        }
        if (!autoPkgName && autoDraft.packageName) autoPkgName = autoDraft.packageName;
        if (!autoWarranty && autoDraft.warranty) autoWarranty = autoDraft.warranty;
        if ((!autoTools || autoTools.length === 0) && autoDraft.toolsToPrepare) autoTools = autoDraft.toolsToPrepare;
      }
    }
  }

  const partsTotal = trackedParts.reduce((s, p) => s + p.price * p.quantity, 0);
  const laborTotal = trackedLabors.reduce((s, l) => s + l.price * l.quantity, 0);
  const grandTotal = partsTotal + laborTotal;

  const customerName = (job.customerName || '').trim() || 'ลูกค้าหน้าร้าน';
  const bikeModel = (job.bikeModel || '').trim() || 'รถจักรยานยนต์';
  const symptoms = cleanText(job.symptoms || '', 220) || 'ตรวจเช็คตามอาการทั่วไป';

  const chatDiagnosis = extractDiagnosisFromChat(chatHistory);
  const diagnosis =
    cleanText((job as { diagnosis?: unknown }).diagnosis, 280) ||
    chatDiagnosis ||
    `ตรวจพบอาการ ${symptoms} ต้องตรวจสอบหน้างานและแก้ไขตามมาตรฐานช่าง`;

  const chatWork = extractWorkDoneFromChat(chatHistory);
  const laborWork = trackedLabors.map((l) => l.note?.trim() ? `${l.name} (${l.note.trim()})` : l.name);
  const partWork = trackedParts.map((p) => `เปลี่ยน${p.name}${p.quantity > 1 ? ` x${p.quantity}` : ''}`);
  const noteWork = job.notes?.trim() ? [cleanText(job.notes, 140)] : [];
  const workDone = [...laborWork, ...partWork, ...chatWork, ...noteWork]
    .map((w) => w.trim())
    .filter((w, i, arr) => w.length > 1 && arr.indexOf(w) === i)
    .slice(0, 8);

  const invoiceTitle = `ใบเสร็จ/บิล ${bikeModel} - ${customerName}`;

  const partLines = trackedParts.length
    ? trackedParts.map((p) => `- ${p.name}${p.partNo ? ` (${p.partNo})` : ''} x${p.quantity} ฿${(p.price * p.quantity).toLocaleString()}`).join('\n')
    : '- (ยังไม่มีรายการอะไหล่)';
  const laborLines = trackedLabors.length
    ? trackedLabors.map((l) => `- ${l.name}${l.note ? ` (${l.note})` : ''} ฿${(l.price * l.quantity).toLocaleString()}`).join('\n')
    : '- (ยังไม่มีรายการค่าแรง)';

  const chatExcerpt = chatHistory
    .filter((h) => typeof h.content === 'string' && h.content.trim().length > 0)
    .slice(-4)
    .map((h) => `${h.role === 'user' ? 'ลูกพี่' : 'Racing MotorBoy'}: ${cleanText(h.content, 140)}`)
    .join('\n');

  const packageName = extra?.packageName || autoPkgName;
  const billMode: BillMode = extra?.billMode || 'shop';
  // โหมดลูกค้านำมาเอง: ถ้ายังไม่มีประกันเฉพาะ ให้ใส่ค่าเริ่มต้น (รับประกันเฉพาะงานติดตั้ง)
  const warranty = extra?.warranty || autoWarranty || (billMode === 'own-parts' ? OWN_PARTS_WARRANTY : undefined);
  const rawTools = (extra?.toolsToPrepare && extra.toolsToPrepare.length > 0) ? extra.toolsToPrepare : autoTools;
  const toolsToPrepare = rawTools?.filter((t) => t.trim().length > 0).slice(0, 6);

  const invoiceDetails =
    (billMode === 'own-parts' ? `โหมด: ลูกค้านำอะไหล่มาเอง (เรทนำมาเอง • ${OWN_PARTS_WARRANTY})\n` : '') +
    (packageName ? `แพ็คเกจ: ${packageName}\n` : '') +
    `อาการแจ้งซ่อม: ${symptoms}\n` +
    `วินิจฉัย: ${diagnosis}\n` +
    (workDone.length ? `งานที่ทำ:\n${workDone.map((w) => `- ${w}`).join('\n')}\n` : '') +
    `รายการอะไหล่:\n${partLines}\n` +
    `รายการค่าแรง:\n${laborLines}\n` +
    `รวมค่าอะไหล่ ฿${partsTotal.toLocaleString()} + ค่าแรง ฿${laborTotal.toLocaleString()} = ยอดรวม ฿${grandTotal.toLocaleString()}` +
    (warranty ? `\n${warranty}` : '') +
    (toolsToPrepare && toolsToPrepare.length > 0 ? `\nเครื่องมือที่ต้องเตรียม: ${toolsToPrepare.join(', ')}` : '') +
    (chatExcerpt ? `\nอ้างอิงบทสนทนา:\n${chatExcerpt}` : '');

  return {
    customerName,
    phone: job.phone,
    licensePlate: job.licensePlate,
    bikeModel,
    symptoms,
    diagnosis,
    workDone,
    parts: trackedParts,
    labors: trackedLabors,
    partsTotal,
    laborTotal,
    grandTotal,
    packageName,
    warranty,
    toolsToPrepare,
    invoiceTitle,
    invoiceDetails,
    chatExcerpt,
    generatedAt: new Date().toISOString(),
    billMode,
  };
}

/** แปลง RepairSummary เป็น lineItems สำหรับ initialCustomer ของ QuickInvoiceModal */
export function repairSummaryToInvoiceCustomer(summary: RepairSummary): {
  name?: string;
  phone?: string;
  licensePlate?: string;
  bikeModel?: string;
  laborFee?: number;
  partsTotal?: number;
  billMode?: BillMode;
  lineItems: Array<{ name: string; price: number; quantity: number; cost: number; type: 'part' | 'labor'; note?: string; partNo?: string; partId?: string }>;
  symptoms?: string;
  diagnosis?: string;
  workDone?: string[];
    packageName?: string;
    warranty?: string;
    toolsToPrepare?: string[];
  invoiceTitle?: string;
  invoiceDetails?: string;
} {
  return {
    name: summary.customerName,
    phone: summary.phone,
    licensePlate: summary.licensePlate,
    bikeModel: summary.bikeModel,
    laborFee: summary.laborTotal,
    partsTotal: summary.partsTotal,
    billMode: summary.billMode,
    lineItems: [
      ...summary.parts.map((p) => ({
        name: p.partNo ? `${p.name} (${p.partNo})` : p.name,
        price: p.price,
        quantity: p.quantity,
        cost: p.cost,
        type: 'part' as const,
        note: p.note,
        partNo: p.partNo,
        partId: p.partId,
      })),
      ...summary.labors.map((l) => ({
        name: l.name,
        price: l.price,
        quantity: l.quantity,
        cost: l.cost,
        type: 'labor' as const,
        note: l.note,
      })),
    ],
    symptoms: summary.symptoms,
    diagnosis: summary.diagnosis,
    workDone: summary.workDone,
    packageName: summary.packageName,
    warranty: summary.warranty,
    toolsToPrepare: summary.toolsToPrepare,
    invoiceTitle: summary.invoiceTitle,
    invoiceDetails: summary.invoiceDetails,
  };
}

/** แปลง RepairSummary เป็น InvoiceItem ตรงๆ สำหรับตั้งค่า items ในโมดัล */
export function repairSummaryToInvoiceItems(summary: RepairSummary): RepairInvoiceLine[] {
  return [...summary.parts, ...summary.labors];
}
