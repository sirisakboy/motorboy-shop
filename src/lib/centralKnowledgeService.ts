/**
 * MotorBoy Pro - Neutral Central Motorcycle Knowledge Base (ข้อมูลกลาง ไม่เจาะจงร้านใด)
 *
 * จัดระเบียบความรู้มาตรฐานกลาง + สกัดรูปแบบอาการเสีย/อะไหล่/ช่วงราคาประเมินเบื้องต้นจากบันทึกซ่อม
 * โดยตัดข้อมูลส่วนบุคคลลูกค้าและชื่อร้านค้าออกทั้งหมด; ใบแจ้งหนี้เป็นข้อมูลบัญชีส่วนตัวและไม่ใช้เป็นแหล่งความรู้ร่วม
 */

import type { PendingSyncItem } from '../types/job';
import type { CentralKnowledgeRecord } from './db';

export const CENTRAL_KNOWLEDGE_STORAGE_KEY = 'motorboy:central_knowledge_v1';

export const BASELINE_CENTRAL_KNOWLEDGE: CentralKnowledgeRecord[] = [
  {
    id: 'ck-wave110-valve',
    bikeModel: 'Honda Wave 110i / Super Cub',
    system: 'engine-top',
    symptomPattern: 'เสียงดังแต๊กๆ บริเวณฝาสูบ เครื่องเดินเบาไม่นิ่ง เร่งอืด',
    recommendedParts: ['ประเก็นฝาครอบวาล์ว', 'ซีลก้านวาล์ว', 'หัวเทียน CPR6EA-9'],
    estimatedPartsMin: 60,
    estimatedPartsMax: 220,
    estimatedLaborMin: 100,
    estimatedLaborMax: 180,
    frequency: 12,
    source: 'baseline',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'ck-cvt-scooter',
    bikeModel: 'Honda PCX 160 / Click / Scoopy / Yamaha NMAX / Filano',
    system: 'belt-drive',
    symptomPattern: 'ออกตัวสั่น กระตุก เสียงหอนในแคร้งสายพาน เร่งปลายตก',
    recommendedParts: ['สายพานขับแท้', 'เม็ดตุ้มถ่วงน้ำหนัก', 'ชุดตัวสไลด์ชาม', 'ชุดผ้าคลัตช์หลัง'],
    estimatedPartsMin: 380,
    estimatedPartsMax: 1150,
    estimatedLaborMin: 120,
    estimatedLaborMax: 200,
    frequency: 15,
    source: 'baseline',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'ck-brake-wear',
    bikeModel: 'รถจักรยานยนต์ทั่วไป (ดิสก์/ดรัม)',
    system: 'brake',
    symptomPattern: 'เบรกเสียงดังเอี๊ยด เบรกจม สู้มือ จานเบรกเป็นรอย',
    recommendedParts: ['ผ้าเบรกหน้า/หลัง', 'น้ำมันเบรก DOT 4', 'ชุดซ่อมปั๊มเบรก'],
    estimatedPartsMin: 45,
    estimatedPartsMax: 320,
    estimatedLaborMin: 30,
    estimatedLaborMax: 150,
    frequency: 18,
    source: 'baseline',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'ck-pgmfi-fuelpump',
    bikeModel: 'รถหัวฉีด PGM-FI / YEC-FI',
    system: 'fuel',
    symptomPattern: 'สตาร์ทติดยาก วูบดับตอนร้อน ปั๊มติ๊กเสียงเบาหรือเงียบ ไฟ FI กระพริบ',
    recommendedParts: ['ไส้กรองปั๊มติ๊ก', 'มอเตอร์ปั๊มติ๊ก', 'หัวเทียน', 'น้ำยาล้างลิ้นเร่ง'],
    estimatedPartsMin: 180,
    estimatedPartsMax: 950,
    estimatedLaborMin: 80,
    estimatedLaborMax: 200,
    frequency: 10,
    source: 'baseline',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'ck-chain-sprocket',
    bikeModel: 'รถเกียร์โซ่ (Wave / Dream / Finn / Sonic)',
    system: 'chain-drive',
    symptomPattern: 'โซ่หย่อนมีเสียงดังแกร๊กๆ ฟันสเตอร์แหลม กินโซ่',
    recommendedParts: ['ชุดโซ่สเตอร์ 428 มาตรฐาน', 'ยางดุมล้อหลัง'],
    estimatedPartsMin: 350,
    estimatedPartsMax: 620,
    estimatedLaborMin: 30,
    estimatedLaborMax: 80,
    frequency: 14,
    source: 'baseline',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'ck-electrical-charging',
    bikeModel: 'รถจักรยานยนต์ทั่วไป 12V',
    system: 'electrical',
    symptomPattern: 'แบตหมดบ่อย สตาร์ทมือไม่ติด ไฟหน้าหรี่ วัดไฟชาร์จต่ำกว่า 13.5V',
    recommendedParts: ['แบตเตอรี่ 12V 5Ah', 'แผ่นชาร์จ/เรกูเลเตอร์', 'รีเลย์สตาร์ท'],
    estimatedPartsMin: 220,
    estimatedPartsMax: 680,
    estimatedLaborMin: 30,
    estimatedLaborMax: 120,
    frequency: 9,
    source: 'baseline',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  // ---------- จักรยานไฟฟ้า / รถไฟฟ้า (E-Bike) รุ่นทั่วไป 350W ----------
  // ความรู้กลางชุดนี้คนละโลกกับเครื่องยนต์สันดาป: ไม่มีวาล์ว/หัวเทียน/น้ำมันเครื่อง
  {
    id: 'ck-ev-no-drive',
    bikeModel: 'จักรยานไฟฟ้า 350W 48V (รุ่นทั่วไป)',
    system: 'electrical',
    symptomPattern: 'ไฟหน้าปัดติดแต่บิดคันเร่งแล้วรถไม่วิ่ง หรือวิ่งสะดุดตัดไฟเป็นช่วง',
    recommendedParts: ['สวิตช์ตัดไฟเบรก (brake cut-off)', 'มือเร่งฮอลล์ 3 สาย', 'ชุดฮอลล์เซนเซอร์มอเตอร์', 'คอนเนกเตอร์กันน้ำ XT60', 'กล่องคอนโทรลเลอร์ 48V 350W'],
    estimatedPartsMin: 40,
    estimatedPartsMax: 800,
    estimatedLaborMin: 100,
    estimatedLaborMax: 250,
    frequency: 16,
    source: 'baseline',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'ck-ev-battery-range',
    bikeModel: 'จักรยานไฟฟ้า 350W 48V (แบตลิเธียม/ตะกั่วกรด)',
    system: 'battery',
    symptomPattern: 'แรงตก วิ่งได้ระยะสั้นลงมาก ขึ้นเนินไม่ไหว ชาร์จไม่เข้าหรือไฟที่ชาร์จเขียวเร็วผิดปกติ',
    recommendedParts: ['แบตเตอรี่ลิเธียม 48V 12Ah', 'แบตเตอรี่ตะกั่ว 48V (4 ก้อน)', 'BMS 48V 13S', 'ที่ชาร์จ 54.6V 2A', 'พอร์ตชาร์จ'],
    estimatedPartsMin: 200,
    estimatedPartsMax: 3500,
    estimatedLaborMin: 100,
    estimatedLaborMax: 300,
    frequency: 20,
    source: 'baseline',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'ck-ev-hub-motor',
    bikeModel: 'จักรยานไฟฟ้า/สกู๊ตเตอร์ไฟฟ้า มอเตอร์ดุมล้อ (Hub Motor BLDC)',
    system: 'motor',
    symptomPattern: 'มอเตอร์มีเสียงดัง สั่น ร้อนผิดปกติ หรือล้อหมุนฝืด มีเสียงครืดตามรอบล้อ',
    recommendedParts: ['ลูกปืนดุมมอเตอร์ 6200/6201', 'แหวนกันหมุนแกนมอเตอร์', 'ชุดสายเฟส+สายฮอลล์', 'มอเตอร์ฮับ 350W'],
    estimatedPartsMin: 60,
    estimatedPartsMax: 1800,
    estimatedLaborMin: 150,
    estimatedLaborMax: 400,
    frequency: 11,
    source: 'baseline',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'ck-ev-safety-throttle',
    bikeModel: 'จักรยานไฟฟ้าทุกรุ่น (เคสอันตราย)',
    system: 'electrical',
    symptomPattern: 'มือเร่งค้าง รถพุ่งเองโดยไม่ได้บิด หรือบิดแล้วคันเร่งไม่คืนตัว',
    recommendedParts: ['มือเร่งไฟฟ้า 3 สาย', 'ชุดสายไฟช่วงแฮนด์', 'กล่องคอนโทรลเลอร์ (กรณี MOSFET ค้าง)'],
    estimatedPartsMin: 180,
    estimatedPartsMax: 800,
    estimatedLaborMin: 100,
    estimatedLaborMax: 250,
    frequency: 6,
    source: 'baseline',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

/**
 * ล้างข้อมูลส่วนตัว (ชื่อลูกค้า, เบอร์โทร, ทะเบียนรถ, ชื่อร้าน) เพื่อทำเป็นข้อมูลกลาง
 */
export function anonymizeRepairText(raw: string): string {
  if (!raw || typeof raw !== 'string') return '';
  return raw
    .replace(/\b0[689]\d[\s-]?\d{3}[\s-]?\d{4}\b/g, '[เบอร์โทร]')
    .replace(/\b0\d{8,9}\b/g, '[เบอร์โทร]')
    .replace(/(?:ทะเบียน|ป้าย)\s*[^\s,\n]+(?:\s+[0-9ก-ฮ]{1,4})?/gi, 'ทะเบียน [ปกปิด]')
    .replace(/(?:คุณ|ลูกค้า)\s*[^\s,\n]+/gi, 'ลูกค้า')
    .replace(/(?:ร้าน\s*)?บอย\s*อะไหล่ยนต์|หนองตาไก้|ช่างบอย|sirisakkhacha@gmail\.com/gi, '[ร้านอ้างอิงกลาง]')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function inferSystemFromText(text: string): {
  system: string;
  parts: string[];
  partsMin: number;
  partsMax: number;
  laborMin: number;
  laborMax: number;
} {
  const t = text.toLowerCase();
  if (/(สายพาน|เม็ด|ชาม|cvt|ออกตัวสั่น)/.test(t)) {
    return { system: 'belt-drive', parts: ['สายพานขับ', 'เม็ดตุ้มถ่วง', 'ชุดสไลด์ชาม'], partsMin: 380, partsMax: 1150, laborMin: 120, laborMax: 200 };
  }
  if (/(เบรก|ดิสก์|ผ้าเบรก|จานเบรก)/.test(t)) {
    return { system: 'brake', parts: ['ผ้าเบรก', 'น้ำมันเบรก DOT 4'], partsMin: 45, partsMax: 350, laborMin: 30, laborMax: 150 };
  }
  if (/(โซ่|สเตอร์)/.test(t)) {
    return { system: 'chain-drive', parts: ['ชุดโซ่สเตอร์ 428'], partsMin: 350, partsMax: 600, laborMin: 30, laborMax: 60 };
  }
  if (/(วาล์ว|ฝาสูบ|ควันขาว|ลูกสูบ|แหวน|แคม|โซ่ราวลิ้น)/.test(t)) {
    return { system: 'engine-top', parts: ['ประเก็นชุดบน', 'ซีลก้านวาล์ว', 'แหวน-ลูกสูบ (ถ้าหลวม)'], partsMin: 120, partsMax: 950, laborMin: 100, laborMax: 500 };
  }
  if (/(ปั๊มติ๊ก|หัวฉีด|คาบู|เบาดับ|วูบ)/.test(t)) {
    return { system: 'fuel', parts: ['กรองปั๊มติ๊ก', 'หัวเทียน', 'น้ำยาล้างลิ้นเร่ง'], partsMin: 150, partsMax: 900, laborMin: 80, laborMax: 180 };
  }
  if (/(แบต|ไฟ|สตาร์ท|แผ่นชาร์จ|หัวเทียน|ฟิวส์)/.test(t)) {
    return { system: 'electrical', parts: ['แบตเตอรี่ 12V', 'หัวเทียน NGK', 'แผ่นชาร์จ'], partsMin: 90, partsMax: 650, laborMin: 30, laborMax: 120 };
  }
  if (/(โช้ค|ซีลโช้ค|ลูกปืนคอ)/.test(t)) {
    return { system: 'suspension', parts: ['ซีลโช้คหน้า + น้ำมันโช้ค', 'ลูกปืนคอ'], partsMin: 120, partsMax: 450, laborMin: 100, laborMax: 180 };
  }
  if (/(ยาง|รั่ว|ปะยาง|ซี่ลวด|ลูกปืนล้อ)/.test(t)) {
    return { system: 'tire-wheel', parts: ['ยางนอก/ยางใน', 'ลูกปืนล้อ'], partsMin: 80, partsMax: 480, laborMin: 30, laborMax: 100 };
  }
  return { system: 'general', parts: ['น้ำมันเครื่อง 4T', 'กรองอากาศ', 'หัวเทียน'], partsMin: 120, partsMax: 350, laborMin: 30, laborMax: 150 };
}

export const WEEKLY_ANALYSIS_STORAGE_KEY = 'motorboy:weekly_hygiene_analysis_v1';

export interface WeeklyOldDataAnalysis {
  ranAt: string;
  nextScheduledAt: string;
  totalAnalyzed: number;
  staleArchivedCount: number;
  activeKeptCount: number;
  centralKnowledgeCount: number;
  topBikeModels: Array<{ name: string; count: number }>;
  topSystems: Array<{ system: string; label: string; count: number }>;
  summaryNote: string;
}

const SYSTEM_LABELS_TH: Record<string, string> = {
  'belt-drive': 'สายพาน & CVT',
  brake: 'ระบบเบรก',
  'chain-drive': 'โซ่สเตอร์',
  'engine-top': 'วาล์ว & ฝาสูบ',
  fuel: 'หัวฉีด & ปั๊มติ๊ก',
  electrical: 'ระบบไฟ & แบตเตอรี่',
  suspension: 'โช้ค & ช่วงล่าง',
  'tire-wheel': 'ยาง & ลูกปืนล้อ',
  general: 'ตรวจเช็คทั่วไป',
};

/**
 * สกัดองค์ความรู้กลางที่ไม่ระบุร้านจากบันทึกซ่อม/เคสอาการ (รวมข้อมูลเก่าที่จัดเก็บแล้ว); ไม่อ่านใบแจ้งหนี้
 */
export function extractNeutralKnowledge(
  pendingItems: PendingSyncItem[],
  symptomCases: Array<{ bikeModel?: string; symptomTitle?: string; realCause?: string; practicalSolution?: string; partName?: string; updatedAt?: string }> = [],
  existingCentral: CentralKnowledgeRecord[] = []
): CentralKnowledgeRecord[] {
  const map = new Map<string, CentralKnowledgeRecord>();

  for (const base of BASELINE_CENTRAL_KNOWLEDGE) {
    map.set(base.id, { ...base });
  }

  for (const prev of existingCentral) {
    if (!prev?.id || prev.source === 'baseline') continue;
    map.set(prev.id, { ...prev });
  }

  const now = new Date().toISOString();

  for (const item of pendingItems) {
    // Invoice fields, payment amounts, deductions, and customer data stay local; inventory demand
    // analysis is their only consumer and is never part of the shared neutral knowledge payload.
    if (!item || item.type === 'invoice') continue;
    const rawModel = (item.bikeModel || '').trim();
    const bikeModel = rawModel && rawModel.length >= 3 ? anonymizeRepairText(rawModel) : 'รถจักรยานยนต์ทั่วไป';
    const rawSymptom = anonymizeRepairText(item.symptoms || item.details || item.title || '');
    if (!rawSymptom || rawSymptom.length < 6) continue;

    const inferred = inferSystemFromText(`${bikeModel} ${rawSymptom}`);
    const key = `dist-${bikeModel.toLowerCase().replace(/[^a-z0-9ก-๙]+/gi, '-')}-${inferred.system}`;
    const existing = map.get(key);
    const snippet = rawSymptom.slice(0, 140);
    const amount = Number(item.amount) || 0;

    if (existing) {
      existing.frequency += 1;
      if (!existing.symptomPattern.includes(snippet.slice(0, 24))) {
        existing.symptomPattern = `${existing.symptomPattern} | ${snippet}`.slice(0, 260);
      }
      if (amount > 100) {
        const estMin = Math.max(40, Math.round(amount * 0.5));
        const estMax = Math.round(amount * 0.85);
        existing.estimatedPartsMin = Math.min(existing.estimatedPartsMin || estMin, estMin);
        existing.estimatedPartsMax = Math.max(existing.estimatedPartsMax || estMax, estMax);
      }
      existing.updatedAt = now;
    } else {
      map.set(key, {
        id: key,
        bikeModel,
        system: inferred.system,
        symptomPattern: snippet,
        recommendedParts: inferred.parts,
        estimatedPartsMin: amount > 100 ? Math.max(50, Math.round(amount * 0.5)) : inferred.partsMin,
        estimatedPartsMax: amount > 100 ? Math.round(amount * 0.85) : inferred.partsMax,
        estimatedLaborMin: inferred.laborMin,
        estimatedLaborMax: inferred.laborMax,
        frequency: 1,
        source: 'weekly_distilled',
        updatedAt: now,
      });
    }
  }

  for (const sc of symptomCases) {
    const bikeModel = anonymizeRepairText((sc.bikeModel || 'รถจักรยานยนต์ทั่วไป').trim()) || 'รถจักรยานยนต์ทั่วไป';
    const symptom = anonymizeRepairText(`${sc.symptomTitle || ''} ${sc.realCause || ''}`.trim());
    if (!symptom) continue;
    const inferred = inferSystemFromText(`${bikeModel} ${symptom}`);
    const key = `dist-${bikeModel.toLowerCase().replace(/[^a-z0-9ก-๙]+/gi, '-')}-${inferred.system}`;
    const existing = map.get(key);
    if (existing) {
      existing.frequency += 1;
      if (sc.partName && !existing.recommendedParts.includes(sc.partName)) {
        existing.recommendedParts = [...existing.recommendedParts, sc.partName].slice(0, 6);
      }
      existing.updatedAt = sc.updatedAt || now;
    } else {
      map.set(key, {
        id: key,
        bikeModel,
        system: inferred.system,
        symptomPattern: symptom.slice(0, 160),
        recommendedParts: sc.partName ? [sc.partName, ...inferred.parts].slice(0, 5) : inferred.parts,
        estimatedPartsMin: inferred.partsMin,
        estimatedPartsMax: inferred.partsMax,
        estimatedLaborMin: inferred.laborMin,
        estimatedLaborMax: inferred.laborMax,
        frequency: 1,
        source: 'weekly_distilled',
        updatedAt: sc.updatedAt || now,
      });
    }
  }

  return Array.from(map.values())
    .sort((a, b) => b.frequency - a.frequency)
    .slice(0, 120);
}

export function buildWeeklyOldDataAnalysis(params: {
  ranAt: string;
  totalAnalyzed: number;
  staleArchivedCount: number;
  activeKeptCount: number;
  centralEntries: CentralKnowledgeRecord[];
}): WeeklyOldDataAnalysis {
  const bikeCounts = new Map<string, number>();
  const systemCounts = new Map<string, number>();

  for (const entry of params.centralEntries) {
    const model = entry.bikeModel || 'รถจักรยานยนต์ทั่วไป';
    bikeCounts.set(model, (bikeCounts.get(model) || 0) + (entry.frequency || 1));
    const sys = entry.system || 'general';
    systemCounts.set(sys, (systemCounts.get(sys) || 0) + (entry.frequency || 1));
  }

  const topBikeModels = Array.from(bikeCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([name, count]) => ({ name, count }));

  const topSystems = Array.from(systemCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([system, count]) => ({
      system,
      label: SYSTEM_LABELS_TH[system] || system,
      count,
    }));

  const nextMs = new Date(params.ranAt).getTime() + 7 * 24 * 60 * 60 * 1000;
  const nextScheduledAt = new Date(nextMs).toISOString();

  return {
    ranAt: params.ranAt,
    nextScheduledAt,
    totalAnalyzed: params.totalAnalyzed,
    staleArchivedCount: params.staleArchivedCount,
    activeKeptCount: params.activeKeptCount,
    centralKnowledgeCount: params.centralEntries.length,
    topBikeModels,
    topSystems,
    summaryNote: `วิเคราะห์ ${params.totalAnalyzed} รายการ · เก็บข้อมูลเก่า (>7 วัน) ${params.staleArchivedCount} รายการ · จัดระเบียบความรู้กลาง ${params.centralEntries.length} รูปแบบ`,
  };
}

export function loadWeeklyAnalysis(): WeeklyOldDataAnalysis | null {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(WEEKLY_ANALYSIS_STORAGE_KEY);
      if (raw) return JSON.parse(raw) as WeeklyOldDataAnalysis;
    }
  } catch {
    // ignore
  }
  return null;
}

export function saveWeeklyAnalysis(analysis: WeeklyOldDataAnalysis): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(WEEKLY_ANALYSIS_STORAGE_KEY, JSON.stringify(analysis));
    }
  } catch {
    // ignore
  }
}

export function loadLocalCentralKnowledge(): CentralKnowledgeRecord[] {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(CENTRAL_KNOWLEDGE_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    }
  } catch {
    // ignore
  }
  return BASELINE_CENTRAL_KNOWLEDGE;
}

export function saveLocalCentralKnowledge(entries: CentralKnowledgeRecord[]): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(CENTRAL_KNOWLEDGE_STORAGE_KEY, JSON.stringify(entries.slice(0, 120)));
    }
  } catch {
    // ignore
  }
}
