/**
 * ภาพอะไหล่ในคลังร้าน (Part Images) — ย่อรูป · ตรวจเพดาน · งบพื้นที่เก็บ · แยกออกก่อนขึ้นคลาวด์
 *
 * ทำไมต้องมีไฟล์นี้ (มติลูกพี่ 2026-12-02: "เพิ่มการใส่ภาพอะไหล่ในเมนูแก้ไขของอะไหละนั้น ๆ
 * และหน้าอะไหล่ เพิ่มปุ่มดูภาพ และการ์ดแสดงภาพอะไหล่"):
 *   ภาพอะไหล่เก็บใน localStorage ของเครื่องร้าน ซึ่งมีเพดานจริงราว 5 MB และของเดิม
 *   `useLocalStorage` กลืน error ตอนพื้นที่เต็ม (console.warn เฉย ๆ) → ถ้าใส่รูปดิบ ๆ เข้าไป
 *   ทั้งคลังจะบันทึกพลาดแบบ "เงียบ" ซึ่งผิดกติกาของร้าน (ห้ามล้มเหลวเงียบ)
 *   ไฟล์นี้จึงบังคับ: ย่อรูปก่อนเก็บ · มีเพดานต่อรูป · มีงบรวม · และรายงานตรง ๆ เมื่อเกิน
 *
 * กติกาเรื่องซิงค์: ภาพอะไหล่เป็นเรื่องของ "เครื่องนั้น" (ถ่ายที่ร้าน) → ไม่เข้า snapshot และไม่ขึ้นคลาวด์
 * เพราะ payload ที่มี base64 หลายร้อย KB ต่อชิ้นจะทำให้ซิงค์/D1 พังได้ทั้งระบบ
 * (รอบหน้าถ้าอยากซิงค์ภาพข้ามเครื่อง ต้องใช้ object storage เช่น R2 แล้วเก็บแค่ URL — จดไว้ในเอกสารแล้ว)
 *
 * โมดูลนี้ pure: ไม่ import อะไร และแตะ DOM เฉพาะในฟังก์ชันย่อรูป → เทสต์ออฟไลน์ได้ใน Node/CI
 */

/** ข้างยาวสุดของรูปหลังย่อ (px) — พอสำหรับดูบนมือถือและในการ์ด ไม่ต้องใหญ่เท่ารูปดิบ */
export const PART_IMAGE_MAX_DIM = 640;

/** คุณภาพ JPEG หลังย่อ (0-1) — ถ่วงน้ำหนักให้ไฟล์เล็กแต่ยังดูออกว่าเป็นชิ้นไหน */
export const PART_IMAGE_QUALITY = 0.72;

/** เพดานขนาดต่อรูป (นับเป็นจำนวนตัวอักษร base64) ≈ ไฟล์จริง 150 KB */
export const PART_IMAGE_MAX_BASE64_CHARS = 200_000;

/**
 * งบพื้นที่ของคลังอะไหล่ใน localStorage (นับเป็นจำนวนตัวอักษร JSON)
 * เพดานจริงของเบราว์เซอร์ราว 5 MB → ตั้งงบ 4 MB เผื่อที่ให้อะไหล่อย่างอื่นและข้อมูลร้านส่วนอื่น
 */
export const INVENTORY_STORAGE_BUDGET_CHARS = 4_000_000;

export interface PartImageResult {
  /** data URL พร้อมใช้ใน <img src> (มีคำนำหน้า data:image/jpeg;base64, แล้ว) */
  dataUrl?: string;
  /** จำนวนตัวอักษร base64 (ใช้คิดพื้นที่/เพดาน) */
  chars?: number;
  /** เหตุผลแบบตรงไปตรงมาเมื่อไม่สำเร็จ — ห้ามเงียบ ห้ามเดา */
  error?: string;
}

/** แปลงค่าที่เก็บไว้ (data URL หรือ base64 เปลือย) → data URL ที่ใช้ได้จริง · ไม่มีภาพคืนค่าว่าง */
export function partImageDataUrl(value?: string | null): string {
  const v = String(value || '').trim();
  if (!v) return '';
  if (v.startsWith('data:')) return v;
  if (/^[A-Za-z0-9+/=\s]+$/.test(v)) return `data:image/jpeg;base64,${v.replace(/\s+/g, '')}`;
  return '';
}

/** นับพื้นที่ที่ภาพอะไหล่กินอยู่จริง (ตัวอักษร base64) */
export function estimateInventoryImageChars(items: Array<{ imageDataUrl?: string } | null | undefined>): number {
  let total = 0;
  for (const it of Array.isArray(items) ? items : []) {
    const url = partImageDataUrl(it?.imageDataUrl);
    if (url) total += url.length;
  }
  return total;
}

export interface InventoryStorageReport {
  /** จำนวนรายการอะไหล่ทั้งหมด */
  items: number;
  /** จำนวนรายการที่มีภาพ */
  withImage: number;
  /** ตัวอักษรที่ภาพกินอยู่ */
  imageChars: number;
  /** งบที่ตั้งไว้ (ตัวอักษร) */
  budget: number;
  /** เกินงบหรือไม่ (เกิน = ต้องเตือนตรง ๆ เพราะบันทึกอาจพลาด) */
  overBudget: boolean;
  /** ข้อความเตือนสำหรับโชว์ช่าง (ว่างเมื่อไม่เกินงบ) */
  warning: string;
}

/** สรุปร่างพื้นที่เก็บภาพของคลัง — เอาไปโชว์เตือนในหน้าคลังอะไหล่ได้ทันที */
export function inventoryStorageReport(
  items: Array<{ imageDataUrl?: string } | null | undefined>,
  budget: number = INVENTORY_STORAGE_BUDGET_CHARS,
): InventoryStorageReport {
  const list = Array.isArray(items) ? items.filter(Boolean) : [];
  const imageChars = estimateInventoryImageChars(list);
  const withImage = list.filter((x) => !!partImageDataUrl(x?.imageDataUrl)).length;
  const overBudget = imageChars > budget;
  const mb = (n: number) => `${(n / 1_000_000).toFixed(2)} MB`;
  return {
    items: list.length,
    withImage,
    imageChars,
    budget,
    overBudget,
    warning: overBudget
      ? `ภาพอะไหล่กินพื้นที่ ${mb(imageChars)} เกินงบ ${mb(budget)} ของเครื่องนี้ — ลบภาพบางรายการออกก่อน ไม่งั้นการบันทึกคลังจะพลาด (พื้นที่เก็บในเบราว์เซอร์เต็ม)`
      : '',
  };
}

/**
 * แยกภาพออกจากสำเนาที่จะเข้า snapshot / ขึ้นคลาวด์ (ข้อมูลอื่นคงเดิมทุกฟิลด์)
 * คืนจำนวนรายการที่ถูกแยกภาพออกด้วย เพื่อ log/รายงานตรง ๆ ไม่ให้คิดว่าภาพซิงค์ไปแล้ว
 */
export function stripImagesForSync<T extends { imageDataUrl?: string }>(
  items: T[],
): { items: Array<Omit<T, 'imageDataUrl'>>; stripped: number } {
  const list = Array.isArray(items) ? items : [];
  let stripped = 0;
  const out = list.map((it) => {
    if (!it || typeof it !== 'object') return it as Omit<T, 'imageDataUrl'>;
    const { imageDataUrl: _drop, ...rest } = it;
    if (partImageDataUrl(_drop)) stripped += 1;
    return rest as Omit<T, 'imageDataUrl'>;
  });
  return { items: out, stripped };
}

/**
 * ย่อรูปที่ช่างถ่าย/เลือก → data URL ที่เก็บในเครื่องได้จริง
 * ทุกทางที่ไม่สำเร็จต้องคืน `error` เป็นภาษาไทยที่บอกตรง ๆ ว่าเพราะอะไรและต้องทำอะไร
 */
export async function compressPartImage(
  file: File | Blob | null | undefined,
  opts: { maxDim?: number; quality?: number; maxChars?: number } = {},
): Promise<PartImageResult> {
  const maxDim = opts.maxDim ?? PART_IMAGE_MAX_DIM;
  const quality = opts.quality ?? PART_IMAGE_QUALITY;
  const maxChars = opts.maxChars ?? PART_IMAGE_MAX_BASE64_CHARS;

  if (!file) return { error: 'ยังไม่ได้เลือกรูป — กดถ่ายภาพหรือเลือกรูปจากเครื่องก่อน' };
  const type = String((file as File).type || '');
  if (type && !type.startsWith('image/')) {
    return { error: `ไฟล์ที่เลือกไม่ใช่รูปภาพ (${type || 'ไม่ทราบชนิด'}) — เลือกไฟล์ .jpg/.png/.webp` };
  }

  if (typeof createImageBitmap !== 'function') {
    return { error: 'เครื่องนี้ย่อรูปไม่ได้ (เบราว์เซอร์ไม่รองรับ createImageBitmap) — ลองเปิดใน Chrome บนมือถือ หรือใช้เครื่องอื่นถ่ายรูปนี้' };
  }

  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    bitmap = null;
  }
  if (!bitmap) return { error: 'อ่านไฟล์รูปไม่สำเร็จ (ไฟล์เสียหรือยังดาวน์โหลดไม่เสร็จ) — ถ่ายใหม่แล้วลองอีกครั้ง' };

  try {
    const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height || 1));
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round((bitmap.height || 1) * scale));
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
      return { error: 'ย่อรูปนอกเบราว์เซอร์ไม่ได้ — กรุณาใส่ภาพจากแอปในเครื่องร้าน' };
    }
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return { error: 'เบราว์เซอร์นี้สร้าง canvas ไม่ได้ จึงย่อรูปไม่ได้ — ลองเครื่องอื่นหรือถ่ายรูปด้วยกล้องในแอปแชทแทน' };
    ctx.drawImage(bitmap, 0, 0, w, h);
    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    const base64 = dataUrl.split(',')[1] || '';
    if (!base64) return { error: 'ย่อรูปแล้วได้ไฟล์ว่าง — ถ่ายใหม่ให้ชิ้นงานอยู่กลางภาพ' };
    if (base64.length > maxChars) {
      const kb = Math.round((maxChars * 0.75) / 1024);
      return {
        error: `ภาพยังใหญ่เกินเพดาน ${kb} KB หลังย่อแล้ว — ถ่ายให้ใกล้ชิ้นงานขึ้น ปิดแฟลช หรือลดความละเอียดกล้องแล้วลองใหม่`,
        chars: base64.length,
      };
    }
    return { dataUrl, chars: base64.length };
  } catch (err: any) {
    return { error: `ย่อรูปไม่สำเร็จ (${err?.message || 'ไม่ทราบสาเหตุ'}) — ลองถ่ายใหม่` };
  } finally {
    try {
      bitmap.close?.();
    } catch {
      /* ปิดไม่เป็นไร */
    }
  }
}
