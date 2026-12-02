/**
 * ดัชนีค่าแรงอิงฝั่ง "รายได้" — มติร้าน 2026-11-12 (รอบบ่ายปรับฐาน):
 * "ตั้งราคาปรับอัตโนมัติตามรายได้เป็นหลัก ไม่ใช้รายจ่ายอย่างคนทั่ว ๆ ไปทำกัน แบบตามราคาน้ำมัน"
 * และ "เอาเงินเดือนของราชการตั้งเป็นหลักเลย ง่ายกว่า ให้รัฐบาลควบคุมได้ด้วย"
 *
 * - ฐานดัชนี = เงินเดือนข้าราชการพลเรือนสามัญแรกบรรจวุุฒิ ป.ตรี (รัฐบาลคุม/ประกาศทางราชกิจจาฯ)
 * - ดัชนี = ค่าแรงปัจจุบัน / ค่าแรงวันฐาน → คูณราคาค่าแรง "ตอนแนะนำ/ตอนเพิ่มใหม่" เท่านั้น
 *   บิลเก่าที่บันทึกแล้วห้ามย้อนแก้ (ประวัติลูกค้าต้องนิ่ง)
 * - ตัดเศษทศนิยมทิ้งเป็นบาทถ้วน (ห้ามปัดขึ้น) — มติ 2026-11-12 รอบเย็น:
 *   "ไม่ต้องปัดเศษทศนิยม เดียวไม่มีเงินไว้ทอนเขา" ⇒ ราคาหลังดัชนีเป็นจำนวนเต็มบาทเสมอ ไม่มีสตางค์
 * - ดัชนี < 1 คงราคาเดิม (ไม่หั่นราคาอัตโนมัติ)
 * - ไม่อิงราคาน้ำมัน/รายจ่ายใด ๆ ทั้งสิ้น — ฐานคือเงินเดือนราชการที่รัฐบาลคุมตามมติร้าน
 */

export interface GovSalaryRow {
  /** วันที่เริ่มมีผล (ISO) */
  effective: string;
  /** เงินเดือนแรกบรรจุ บาท/เดือน วุฒิ ป.ตรี (ข้าราชการพลเรือนสามัญ) */
  monthly: number;
  /** ที่มาทางกฎหมาย */
  source: string;
}

/** ตารางเงินเดือนราชการในเครื่อง — เพิ่มแถวใหม่เมื่อรัฐบาลประกาศ (append-only ห้ามแก้แถวเก่า) */
export const GOV_SALARY_TABLE: GovSalaryRow[] = [
  {
    effective: '2025-05-01',
    monthly: 18150,
    source: 'หนังสือสำนักงาน ก.พ. ที่ นร 1012.3/ว 9 (รอบ 2 มีผล 1 พ.ค. 2568) — ป.ตรีแรกบรรจุ 18,150 บาท/เดือน',
  },
];

export const GOV_SALARY_BASE = GOV_SALARY_TABLE[0];

export const LABOR_INDEX_SETTINGS_KEY = 'motorboy:laborindex:v1';

export interface LaborIndexSettings {
  /** เปิดปรับราคาค่าแรงตามดัชนีอัตโนมัติไหม (ค่าเริ่มต้น: เปิด ตามมติร้าน) */
  auto: boolean;
  /** ค่าแรงที่ลูกพี่ระบุเองล่วงหน้าตอนมีประกาศใหม่ (null = ใช้ตารางในเครื่อง) */
  overrideWage: number | null;
  overrideEffective: string | null;
}

const DEFAULTS: LaborIndexSettings = { auto: true, overrideWage: null, overrideEffective: null };

export function loadLaborIndexSettings(): LaborIndexSettings {
  if (typeof localStorage === 'undefined') return { ...DEFAULTS };
  try {
    const raw = localStorage.getItem(LABOR_INDEX_SETTINGS_KEY);
    if (!raw) return { ...DEFAULTS };
    const p = JSON.parse(raw) as Partial<LaborIndexSettings>;
    return {
      auto: p.auto !== false,
      overrideWage: typeof p.overrideWage === 'number' && p.overrideWage > 0 ? p.overrideWage : null,
      overrideEffective: typeof p.overrideEffective === 'string' ? p.overrideEffective : null,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveLaborIndexSettings(next: LaborIndexSettings): { ok: true } | { ok: false; reason: string } {
  if (next.overrideWage !== null) {
    const v = validateOverrideSalary(next.overrideWage);
    if (v.ok === false) return { ok: false, reason: v.reason };
  }
  if (typeof localStorage === 'undefined') {
    return { ok: false, reason: 'เครื่องนี้ไม่ให้บันทึกข้อมูล (localStorage ถูกปิด) ค่าจะใช้ชั่วคราวรอบนี้เท่านั้น' };
  }
  try {
    localStorage.setItem(LABOR_INDEX_SETTINGS_KEY, JSON.stringify(next));
    return { ok: true };
  } catch {
    return { ok: false, reason: 'บันทึกไม่ติดครับ พื้นที่เก็บข้อมูลในเครื่องอาจเต็ม — ลองลบรูปอะไหล่เก่าแล้วเซฟใหม่' };
  }
}

/** ตรวจค่าแรงที่ลูกพี่พิมพ์เอง (กันนิ้วเปียกพิมพ์เกิน/ขาดแล้วราคาเพี้ยนทั้งร้าน) */
export function validateOverrideSalary(n: number): { ok: true; value: number } | { ok: false; reason: string } {
  if (!Number.isFinite(n) || n <= 0) return { ok: false, reason: 'เงินเดือนต้องเป็นตัวเลขมากกว่าศูนย์ครับ' };
  if (n < 10000) return { ok: false, reason: 'ต่ำกว่า 10,000 บาท/เดือนไม่สมเหตุสมผลครับ (ฐานราชการปัจจุบัน 18,150)' };
  if (n > 50000) return { ok: false, reason: 'เกิน 50,000 บาท/เดือนน่าจะพิมพ์เกินครับ ตรวจอีกทีนะครับ' };
  return { ok: true, value: Math.round(n) };
}

/** แถวค่าแรงที่ใช้จริงวันนี้: override ของร้าน > แถวล่าสุดที่ถึงวันผลแล้ว > วันฐาน */
export function currentGovSalaryRow(
  s: LaborIndexSettings = loadLaborIndexSettings(),
  todayIso: string = new Date().toISOString().slice(0, 10),
): GovSalaryRow {
  if (s.overrideWage && s.overrideWage > 0) {
    return {
      effective: s.overrideEffective || todayIso,
      monthly: s.overrideWage,
      source: 'ลูกพี่ระบุเองล่วงหน้า (รออัปเดตตารางตามประกาศรัฐบาล)',
    };
  }
  const rows = GOV_SALARY_TABLE.filter((r) => r.effective <= todayIso);
  return rows.length ? rows[rows.length - 1] : GOV_SALARY_BASE;
}

/** ตัวคูณดัชนี: 1.0 = เท่าวันฐาน · >1 = ค่าแรงกฎหมายขึ้นแล้ว */
export function laborIndexFactor(
  s: LaborIndexSettings = loadLaborIndexSettings(),
  todayIso?: string,
): number {
  return currentGovSalaryRow(s, todayIso).monthly / GOV_SALARY_BASE.monthly;
}

/**
 * ราคาค่าแรงหลังดัชนี — ใช้ตอนแนะนำ/เพิ่มรายการใหม่เท่านั้น
 * auto ปิด → ราคาเดิม · ดัชนี < 1 → ราคาเดิม (ไม่หั่นราคาเอง)
 * ตัดเศษทศนิยมทิ้งเป็นบาทถ้วน (Math.floor) — ห้ามปัดขึ้น และห้ามเหลือสตางค์ให้ทอน
 */
export function indexedLaborPrice(
  base: number,
  s: LaborIndexSettings = loadLaborIndexSettings(),
  todayIso?: string,
): number {
  if (!Number.isFinite(base) || base <= 0) return base;
  if (!s.auto) return base;
  const f = laborIndexFactor(s, todayIso);
  if (f <= 1) return base;
  return Math.floor(base * f);
}
