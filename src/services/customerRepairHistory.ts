import type { PendingSyncItem } from '../types';

export interface CustomerRepairSummary {
  customerKey: string;
  displayName: string;
  totalCases: number;
  totalInvoices: number;
  totalSpent: number;
  lastVisit: string | null;
  lastBikeModel?: string;
  lastLicensePlate?: string;
  frequentSymptoms: string[];
  commonBikeModels: string[];
  recentItems: PendingSyncItem[];
  billingHint: string;
  referenceText: string;
}

const HISTORY_KEYWORDS = [
  'สตาร์ทไม่ติด', 'เบาดับ', 'สตาร์ทติดยาก', 'ควันขาว', 'ควันดำ', 'กินน้ำมัน',
  'เบรก', 'ผ้าเบรก', 'จานเบรก', 'โซ่', 'สเตอร์', 'สายพาน', 'เม็ดชาม', 'คลัตช์',
  'หัวเทียน', 'หัวฉีด', 'ปั๊มติ๊ก', 'แบตเตอรี่', 'แผ่นชาร์จ', 'ไฟไม่ชาร์จ',
  'น้ำมันเครื่อง', 'กรองอากาศ', 'กรองน้ำมัน', 'วาล์ว', 'วาล์วยัน', 'ลูกสูบ',
  'โช้ค', 'ซีลโช้ค', 'ยาง', 'ไฟหน้า', 'แตร', 'สวิตช์', 'คาบู', 'ล้างคาบู',
  'ตั้งวาล์ว', 'ผ่าเครื่อง', 'คว้าน', 'ฟิตเครื่อง', 'ระบบไฟ', 'รีเลย์',
];

function normalizeKey(v?: string): string {
  return (v || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function matchCustomer(item: PendingSyncItem, nameKey: string, plateKey: string, phoneKey: string): boolean {
  if (!nameKey && !plateKey && !phoneKey) return false;
  const itemName = normalizeKey(item.customerName);
  const itemPlate = normalizeKey(item.licensePlate).replace(/\s+/g, '');
  const qPlate = plateKey.replace(/\s+/g, '');
  const itemPhone = (item.phone || '').replace(/\D/g, '');
  const phoneQueries = [nameKey, plateKey, phoneKey].map((value) => value.replace(/\D/g, '')).filter((value) => value.length >= 8);
  if (nameKey && itemName && (itemName === nameKey || itemName.includes(nameKey) || nameKey.includes(itemName))) {
    return true;
  }
  if (qPlate && itemPlate && (itemPlate === qPlate || itemPlate.includes(qPlate) || qPlate.includes(itemPlate))) {
    return true;
  }
  if (itemPhone.length >= 8 && phoneQueries.some((query) => itemPhone === query || itemPhone.includes(query) || query.includes(itemPhone))) {
    return true;
  }
  return false;
}

/**
 * ดึงรายการซ่อมล่าสุดของลูกค้านั้นๆ มาสรุปเป็นประวัติย่อ (Summary)
 * ใช้เป็นฐานข้อมูลอ้างอิงในการออกบิลครั้งถัดไปให้แม่นยำขึ้น
 */
export function getCustomerRepairSummary(
  pendingItems: PendingSyncItem[],
  customerName?: string | null,
  licensePlate?: string | null,
  limit = 5,
  customerPhone?: string | null,
): CustomerRepairSummary | null {
  const nameKey = normalizeKey(customerName || '');
  const plateKey = normalizeKey(licensePlate || '');
  const phoneKey = normalizeKey(customerPhone || '');
  if (!nameKey && !plateKey && !phoneKey) return null;

  const matched = pendingItems
    .filter((i) => matchCustomer(i, nameKey, plateKey, phoneKey))
    .sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt));
  if (matched.length === 0) return null;

  const recentItems = matched.slice(0, Math.max(1, Math.min(limit, 10)));
  const invoices = matched.filter((i) => i.type === 'invoice');
  const cases = matched.filter((i) => i.type !== 'invoice');
  const totalSpent = invoices.reduce((s, i) => s + (typeof i.amount === 'number' && !Number.isNaN(i.amount) ? i.amount : 0), 0);

  const symptomCount = new Map<string, number>();
  for (const item of matched) {
    const text = `${item.symptoms || ''} ${item.details || ''} ${item.title || ''}`;
    for (const kw of HISTORY_KEYWORDS) {
      if (text.includes(kw)) symptomCount.set(kw, (symptomCount.get(kw) || 0) + 1);
    }
  }
  const frequentSymptoms = [...symptomCount.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([kw]) => kw);

  const bikeCount = new Map<string, number>();
  for (const item of matched) {
    const bike = (item.bikeModel || '').trim();
    if (bike) bikeCount.set(bike, (bikeCount.get(bike) || 0) + 1);
  }
  const commonBikeModels = [...bikeCount.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([bike]) => bike);

  const latest = matched[0];
  const displayName = latest.customerName || customerName || 'ลูกค้าหน้าร้าน';
  const lastVisit = latest.createdAt || null;

  const hintParts: string[] = [];
  if (frequentSymptoms.length > 0) hintParts.push(`อาการประจำ: ${frequentSymptoms.slice(0, 3).join(', ')}`);
  if (invoices.length > 0) {
    const avg = Math.round(totalSpent / Math.max(1, invoices.length));
    hintParts.push(`เคยออกบิล ${invoices.length} ครั้ง ยอดรวม ฿${totalSpent.toLocaleString()} (เฉลี่ยครั้งละ ฿${avg.toLocaleString()})`);
  } else if (cases.length > 0) {
    hintParts.push(`เคยเปิดเคสซ่อม ${cases.length} ครั้ง ยังไม่เคยออกบิลในระบบ`);
  }
  if (commonBikeModels.length > 0) hintParts.push(`รถที่ใช้ประจำ: ${commonBikeModels.join(', ')}`);
  const billingHint = hintParts.length > 0 ? hintParts.join(' • ') : 'ยังไม่มีประวัติย้อนหลังสำหรับอ้างอิง';

  const recentLines = recentItems.map((i, idx) => {
    const date = i.createdAt ? new Date(i.createdAt).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' }) : '-';
    const amt = typeof i.amount === 'number' && i.amount > 0 ? ` ยอด ฿${i.amount.toLocaleString()}` : '';
    const detail = (i.details || i.symptoms || i.title || '').replace(/\s+/g, ' ').trim().slice(0, 90);
    return `${idx + 1}. [${date}] ${i.type === 'invoice' ? 'บิล' : 'เคส'} ${i.bikeModel || ''}${amt}${detail ? ` — ${detail}` : ''}`;
  });

  const referenceText =
    `ประวัติย่อ ${displayName}${latest.licensePlate ? ` (ทะเบียน ${latest.licensePlate})` : ''}:\n` +
    `- เข้าร้านทั้งหมด ${matched.length} ครั้ง (เคสซ่อม ${cases.length} / บิล ${invoices.length}) ยอดสะสม ฿${totalSpent.toLocaleString()}\n` +
    (frequentSymptoms.length ? `- อาการที่เจอบ่อย: ${frequentSymptoms.join(', ')}\n` : '') +
    (commonBikeModels.length ? `- รถ: ${commonBikeModels.join(', ')}\n` : '') +
    `รายการล่าสุด:\n${recentLines.join('\n')}`;

  return {
    customerKey: plateKey || nameKey || phoneKey,
    displayName,
    totalCases: cases.length,
    totalInvoices: invoices.length,
    totalSpent,
    lastVisit,
    lastBikeModel: latest.bikeModel,
    lastLicensePlate: latest.licensePlate,
    frequentSymptoms,
    commonBikeModels,
    recentItems,
    billingHint,
    referenceText,
  };
}
