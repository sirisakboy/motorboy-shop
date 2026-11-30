/**
 * จัด "ตัวเลือกอะไหล่" ในแชทให้เป็นกลุ่ม: 1 รายการอะไหล่ = ไม่เกิน 4 ร้าน/ตัวเลือก
 *
 * ปัญหาเดิม (ลูกพี่แจ้ง 2026-11-30): ทุกครั้งที่ช่างถามราคาอะไหล่หรือถ่ายรูปลงแชท
 * ระบบเทการ์ดอะไหล่ทุกใบที่เจอต่อท้ายข้อความแชททีเดียวเป็นตั้ง ๆ → ประวัติแชทยาวมาก
 * ย้อนดูทีหลังแทบไม่ได้ และไม่รู้จะกดใบไหนเข้าบิล
 *
 * หลักที่ไฟล์นี้บังคับใช้ (ล็อกไว้ด้วย npm run test:biggo):
 *   1) 1 รายการอะไหล่ แสดงตัวเลือกไม่เกิน MAX_OFFERS_PER_ITEM (4) — เรียง คลังร้าน → มีของ → ถูกสุด
 *   2) อะไหล่หลายรายการ → แยงเป็นหลายกลุ่ม แล้วฝั่ง UI (PartOfferPicker) เปิดทีละกลุ่ม
 *      กลุ่มถัดไปจะโผล่ก็ต่อเมื่อช่าง "กดเลือก" หรือ "กดข้าม" กลุ่มก่อนหน้าแล้วเท่านั้น
 *   3) ไม่แต่งราคา/ร้านเองเด็ดขาด — ตัวที่ไม่มีราคาจริงจะถูกดันไปท้ายสุด และ UI จะปิดปุ่ม "ดึงลงบิล"
 *   4) ตัดรายการซ้ำ (ร้านเดิม+ราคาเดิม) ออก เพื่อไม่ให้ 4 ช่องกลายเป็นของชิ้นเดียวกัน 4 ใบ
 *
 * ไฟล์นี้เป็น pure function ล้วน (ไม่แตะ DOM/fetch) → เทสต์ได้ทุกที่ ทั้งฝั่งเบราว์เซอร์และ CI
 */

import type {
  BigGoPart,
  BigGoPartOfferGroup,
  OfferGroupSource,
  PartDecision,
  PartDecisions,
} from '../types/chat';

// ประกาศ type ไว้ใน src/types/chat.ts (ทิศเดียว: lib → types) แล้วส่งต่อที่นี่
// เพื่อให้ทั้ง UI และเทสต์ import จากที่เดียวได้
export type { BigGoPartOfferGroup, OfferGroupSource, PartDecision, PartDecisionStatus, PartDecisions } from '../types/chat';

/** จำนวนตัวเลือก (ร้าน/รายการ) ที่แสดงต่ออะไหล่ 1 รายการ — ตามที่ลูกพี่ขอ "สัก 4 ร้านต่อ 1 รายการ" */
export const MAX_OFFERS_PER_ITEM = 4;

/** เก็บสำรองไว้อีกชุดสำหรับปุ่ม "ดูร้านเพิ่ม" ในกลุ่มเดิม (ยังเป็นเรื่องของอะไหล่รายการเดิม ไม่ยืดแชท) */
export const MAX_EXTRA_OFFERS_PER_ITEM = 4;

/** เพดานจำนวนรายการอะไหล่ต่อ 1 คำตอบแชท (กัน AI แนะนำมาเป็นสิบรายการจนช่างเลือกไม่ไหว) */
export const MAX_ITEMS_PER_MESSAGE = 6;

/** ลำดับความสำคัญของแหล่งข้อมูล: ของมีในร้านตัวเองก่อน (ราคาจริง เบิกได้เลย) แล้วค่อยราคาตลาด */
function sourceRank(part: BigGoPart): number {
  const id = String(part.id || '');
  const merchant = String(part.merchant || '').toLowerCase();
  if (id.startsWith('inv-') || merchant.includes('คลังร้าน')) return 0;
  // การ์ดลิงก์ค้นหา (ไม่มีราคา) เก็บไว้ท้ายสุดเสมอ — เป็นทางออกสุดท้าย ไม่ใช่ตัวเลือก
  if (id.startsWith('bg-dyn') || part.price == null || Number(part.price) <= 0) return 2;
  return 1;
}

function priceOf(part: BigGoPart): number {
  const n = Number(part.price);
  return Number.isFinite(n) && n > 0 ? n : Number.POSITIVE_INFINITY;
}

/** คีย์กันซ้ำ: ร้านเดียวกัน+ราคาเดียวกัน+เบอร์เดียวกัน = ตัวเลือกเดียวกัน (อย่ากินช่องเปล่า) */
export function offerKey(part: BigGoPart): string {
  const merchant = String(part.merchant || '').trim().toLowerCase();
  const price = Number(part.price) > 0 ? Number(part.price) : 0;
  const partNo = String(part.partNo || '').trim().toLowerCase();
  const name = String(part.name || '').trim().toLowerCase().slice(0, 60);
  return `${merchant}|${price}|${partNo || name}`;
}

/**
 * เรียงตัวเลือกตามที่ช่างอยากเห็น: ของในร้าน → ของมีพร้อมส่ง → ราคาถูกสุด
 * (ตัวที่ไม่มีราคาจริงไปกองท้ายสุดเสมอ เพราะดึงลงบิลไม่ได้)
 */
export function sortOffers(parts: BigGoPart[]): BigGoPart[] {
  return [...(Array.isArray(parts) ? parts : [])].sort((a, b) => {
    const sa = sourceRank(a);
    const sb = sourceRank(b);
    if (sa !== sb) return sa - sb;
    const stockA = a.inStock === false ? 1 : 0;
    const stockB = b.inStock === false ? 1 : 0;
    if (stockA !== stockB) return stockA - stockB;
    const pa = priceOf(a);
    const pb = priceOf(b);
    if (pa !== pb) return pa - pb;
    const ra = Number(a.rating) || 0;
    const rb = Number(b.rating) || 0;
    return rb - ra;
  });
}

/** ตัดตัวซ้ำออก (รักษาลำดับเดิมไว้) */
export function dedupeOffers(parts: BigGoPart[]): BigGoPart[] {
  const seen = new Set<string>();
  const out: BigGoPart[] = [];
  for (const p of Array.isArray(parts) ? parts : []) {
    if (!p) continue;
    const k = offerKey(p);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(p);
  }
  return out;
}

/** สรุปแหล่งที่มาของกลุ่มเพื่อขึ้นป้ายให้ช่างรู้ (คลังร้าน / รูปถ่าย / แคตตาล็อก / ผสมกัน) */
export function detectGroupSource(parts: BigGoPart[], query: string): OfferGroupSource {
  const list = Array.isArray(parts) ? parts : [];
  if (list.length === 0) return 'catalog';
  const ranks = list.map(sourceRank);
  if (ranks.every((r) => r === 0)) return 'inventory';
  if (String(query).startsWith('image:')) return 'market-image';
  const hasImage = list.some((p) => Boolean(p.imageUrl));
  const hasShopStock = ranks.some((r) => r === 0);
  if (hasImage && hasShopStock) return 'mixed';
  if (hasImage) return 'market-image';
  return 'catalog';
}

export const OFFER_SOURCE_LABEL: Record<OfferGroupSource, string> = {
  inventory: 'คลังร้าน (มีของเบิกได้เลย)',
  'market-image': 'ราคาตลาดจากรูปถ่าย (BigGo)',
  catalog: 'แคตตาล็อกอะไหล่ยอดนิยม',
  mixed: 'คลังร้าน + ราคาตลาด (BigGo)',
};

/**
 * สร้าง 1 กลุ่มจากตัวเลือกของอะไหล่ 1 รายการ
 * คืน null เมื่อไม่มีตัวเลือกจริงเลย (จะได้ไม่ขึ้นกลุ่มว่างในแชท)
 */
export function buildOfferGroup(input: {
  id?: string;
  label?: string;
  query: string;
  parts: BigGoPart[];
  maxOffers?: number;
  maxExtra?: number;
}): BigGoPartOfferGroup | null {
  const query = String(input.query || '').trim();
  const all = dedupeOffers(sortOffers(input.parts));
  if (all.length === 0) return null;
  const maxOffers = input.maxOffers ?? MAX_OFFERS_PER_ITEM;
  const maxExtra = input.maxExtra ?? MAX_EXTRA_OFFERS_PER_ITEM;
  const offers = all.slice(0, maxOffers);
  const moreOffers = all.slice(maxOffers, maxOffers + maxExtra);
  const label = String(input.label || '').trim() || offers[0]?.name || query;
  return {
    id: input.id || `grp-${query.slice(0, 24).replace(/\s+/g, '-')}-${offers[0]?.id || offers.length}`,
    label,
    query,
    source: detectGroupSource(all, query),
    offers,
    moreOffers: moreOffers.length > 0 ? moreOffers : undefined,
    totalFound: all.length,
  };
}

/**
 * แปลงผลค้นหลายรายการ (เช่น AI แนะนำอะไหล่ 3 ชื่อ) → กลุ่มทีละรายการ
 * รายการที่ค้นไม่เจอจะถูกลบทิ้ง (ไม่ขึ้นการ์ดว่าง) และจำนวนกลุ่มไม่เกิน MAX_ITEMS_PER_MESSAGE
 */
export function buildOfferGroups(
  inputs: Array<{ label?: string; query: string; parts: BigGoPart[] }>,
  opts: { maxItems?: number; maxOffers?: number } = {},
): BigGoPartOfferGroup[] {
  const maxItems = opts.maxItems ?? MAX_ITEMS_PER_MESSAGE;
  const out: BigGoPartOfferGroup[] = [];
  const usedIds = new Set<string>();
  for (const input of Array.isArray(inputs) ? inputs : []) {
    if (!input) continue;
    const group = buildOfferGroup({ ...input, maxOffers: opts.maxOffers });
    if (!group) continue;
    let id = group.id;
    let n = 2;
    while (usedIds.has(id)) id = `${group.id}-${n++}`;
    usedIds.add(id);
    out.push({ ...group, id });
    if (out.length >= maxItems) break;
  }
  return out;
}

/**
 * รวมกลุ่มจากรูปถ่าย (BigGo image search) เข้ากับกลุ่มจากคำค้น
 * กลุ่มจากรูปมาก่อนเสมอ เพราะช่างถ่ายของจริงมาให้ดู — ตรงกว่าคำพูด
 * และถ้ารายการซ้ำกัน (label เดียวกัน) จะรวมตัวเลือกเข้าด้วยกันแทนที่จะขึ้นสองกลุ่ม
 */
export function mergeOfferGroups(
  primary: BigGoPartOfferGroup[],
  secondary: BigGoPartOfferGroup[],
  opts: { maxItems?: number } = {},
): BigGoPartOfferGroup[] {
  const maxItems = opts.maxItems ?? MAX_ITEMS_PER_MESSAGE;
  const merged: BigGoPartOfferGroup[] = [];
  const byLabel = new Map<string, BigGoPartOfferGroup>();
  for (const group of [...(primary || []), ...(secondary || [])]) {
    if (!group) continue;
    const key = String(group.label || group.query).trim().toLowerCase().slice(0, 40);
    const hit = byLabel.get(key);
    if (hit) {
      // รายการเดียวกันแต่คนละแหล่ง → รวมตัวเลือกแล้วจัดลำดับใหม่ (ตัดซ้ำใน buildOfferGroup)
      const rebuilt = buildOfferGroup({
        id: hit.id,
        label: hit.label,
        query: hit.query,
        parts: [...hit.offers, ...(hit.moreOffers || []), ...group.offers, ...(group.moreOffers || [])],
      });
      if (rebuilt) {
        byLabel.set(key, rebuilt);
        const idx = merged.findIndex((m) => m.id === rebuilt.id);
        if (idx >= 0) merged[idx] = rebuilt;
      }
      continue;
    }
    byLabel.set(key, group);
    merged.push(group);
  }
  return merged.slice(0, maxItems);
}

/** หากลุ่มถัดไปที่ช่างยังไม่ได้ตัดสินใจ — ตัวนี้เป็นหัวใจของ "เปิดทีละรายการ" */
export function nextPendingGroupIndex(groups: BigGoPartOfferGroup[], decisions: PartDecisions = {}): number {
  const list = Array.isArray(groups) ? groups : [];
  for (let i = 0; i < list.length; i += 1) {
    const g = list[i];
    if (!g) continue;
    const d = decisions?.[g.id];
    if (!d || (d.status !== 'chosen' && d.status !== 'skipped')) return i;
  }
  return -1;
}

/** นับสถานะรวม (ไว้ขึ้นแถบความคืบหน้า "เลือกแล้ว 2/3") */
export function decisionCounts(groups: BigGoPartOfferGroup[], decisions: PartDecisions = {}) {
  const list = Array.isArray(groups) ? groups : [];
  let chosen = 0;
  let skipped = 0;
  for (const g of list) {
    const d = decisions?.[g?.id];
    if (d?.status === 'chosen') chosen += 1;
    else if (d?.status === 'skipped') skipped += 1;
  }
  return { total: list.length, chosen, skipped, pending: list.length - chosen - skipped };
}

/**
 * สรุปการตัดสินใจเป็นข้อความบรรทัดเดียว — นี่คือที่ทำให้ประวัติแชทสั้นลงจริง:
 * กลุ่มที่ตัดสินใจแล้วจะยุบเหลือบรรทัดนี้บรรทัดเดียว (แทนการ์ด 4 ใบ)
 */
export function summarizeDecision(group: BigGoPartOfferGroup, decision?: PartDecision): string {
  if (!decision || (decision.status !== 'chosen' && decision.status !== 'skipped')) return '';
  const label = String(group?.label || 'อะไหล่').trim();
  if (decision.status === 'skipped') return `ข้ามรายการ "${label}" (ยังไม่เลือกเข้าบิล)`;
  const offer = String(decision.offerName || '').trim();
  const merchant = String(decision.merchant || '').trim();
  const price = Number(decision.price) > 0 ? ` ฿${Number(decision.price).toLocaleString('th-TH')}` : ' (ไม่มีราคาในระบบ — ระบุราคาตอนออกบิล)';
  const where = merchant ? ` · ${merchant}` : '';
  return `เลือก "${offer || label}"${where}${price} → เข้าบิลแล้ว`;
}

/** สร้างการตัดสินใจตอนช่างกดเลือกตัวเลือกหนึ่ง (UI เรียกใช้ — ห้ามแต่งราคา) */
export function chosenDecision(offer: BigGoPart, now = Date.now()): PartDecision {
  return {
    status: 'chosen',
    offerId: String(offer?.id || ''),
    offerName: String(offer?.name || ''),
    merchant: String(offer?.merchant || ''),
    price: Number(offer?.price) > 0 ? Number(offer.price) : undefined,
    at: now,
  };
}

/** สร้างการตัดสินใจตอนช่างกดข้าม (เพื่อเปิดรายการถัดไป) */
export function skippedDecision(now = Date.now()): PartDecision {
  return { status: 'skipped', at: now };
}

/** อ่าน data URL ของรูปที่แนบในแชท → base64 เปล่า ๆ + mime (ส่งให้ /api/parts/biggo/search) */
export function dataUrlToBase64(dataUrl: string): { base64: string; mime: string } | null {
  const s = String(dataUrl || '');
  const m = s.match(/^data:([^;,]+)?(;base64)?,([\s\S]*)$/);
  if (!m) return null;
  const base64 = String(m[3] || '').replace(/\s+/g, '');
  if (base64.length < 64) return null; // รูปเล็กเกินกว่าจะเป็นรูปถ่ายอะไหล่จริง
  return { base64, mime: String(m[1] || 'image/jpeg') };
}
