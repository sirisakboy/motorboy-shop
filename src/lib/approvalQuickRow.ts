/**
 * แถว "คำถามด่วน" + ปุ่มอนุมัติ — ต้นแบบ UI/UX มือถือของร้าน (มติลูกพี่ 2026-11-29)
 *
 * ปัญหาที่แก้: ฟีเจอร์เยอะแต่จอเล็ก นิ้วช่างเปียก/เลอะน้ำมัน ปุ่มเบียดกัน กดพลาด และหาปุ่มยาก
 * แนวทางที่ตกลงกัน: เวลา AI จะ "ลงมือทำอะไรต่อ" ต้องมีปุ่ม ยืนยัน / ยกเลิก ให้กดอนุมัติก่อนเสมอ
 * โดยปุ่มจริงจะไป**กินช่องคำถามด่วนเท่าจำนวนปุ่มที่มีจริงตอนนั้น** — คำถามด่วนที่เหลือคงไว้เหมือนเดิม
 * และพอกดปุ่มไปแล้ว แถวต้อง**คืนสถานะเป็นคำถามด่วนชุดเดิม**เหมือนก่อนกด (ไม่หาย ไม่ค้าง ไม่สลับมั่ว)
 *
 * กฎ 4 ข้อ (ล็อกด้วย npm run test:ux):
 *  1. ไม่มีเรื่องรออนุมัติ  → แถว = คำถามด่วนชุดเดิมเป๊ะ (ลำดับเดิม เนื้อความเดิม)
 *  2. มีเรื่องรออนุมัติ      → ปุ่มจริง N ปุ่ม กิน N ช่องแรก · คำถามด่วนที่เหลือคงไว้ตามเดิม
 *  3. คำถามด่วนมีน้อยกว่าปุ่ม → แสดงเฉพาะปุ่ม (ห้ามแต่งคำถามด่วนปลอมมาเติมให้เต็มแถว)
 *  4. กดปุ่มปุ่มใดก็ตาม     → ล้างเรื่องรออนุมัติ → คำถามด่วนชุดเดิมกลับคืนครบทุกข้อ
 *
 * เสริม: ห้ามทิ้งปุ่มอนุมัติเด็ดขาด (ถ้าปุ่มเยอะกว่าเพดานแถว แสดงปุ่มให้ครบแล้วตัดคำถามด่วนออก)
 * เพราะการอนุมัติคือการกัน AI ไปแก้ข้อมูลร้านเองโดยไม่ได้รับอนุญาต
 */
import type { GarageAction } from '../types/chat';

/** โทนของปุ่มอนุมัติ — กำหนดสี/ไอคอนฝั่งคอมโพเนนต์ (ไม่พึ่งสีอย่างเดียว มีข้อความกำกับเสมอ) */
export type ApprovalTone = 'confirm' | 'confirm_invoice' | 'cancel';

export interface ApprovalButton {
  id: string;
  label: string;
  tone: ApprovalTone;
}

/** เรื่องที่รอการอนุมัติ 1 เรื่อง = หัวข้อสั้น + ปุ่มจริงที่ต้องกด */
export interface ApprovalPrompt {
  /** id ของเรื่องรออนุมัติ (ใช้จับคู่กับ action ของ AI) */
  id: string;
  /** บอกตรง ๆ ว่ากำลังจะอนุมัติอะไร — เอาจากข้อมูลจริง ห้ามแต่งเอง */
  title: string;
  buttons: ApprovalButton[];
}

export type QuickRowItem =
  | { kind: 'question'; key: string; label: string }
  | { kind: 'approval'; key: string; label: string; tone: ApprovalTone; buttonId: string };

/** id ปุ่มมาตรฐาน — ฝั่ง App ใช้เทียบเพื่อรู้ว่าต้องทำอะไรต่อ */
export const APPROVAL_CONFIRM_ID = 'confirm';
export const APPROVAL_CONFIRM_INVOICE_ID = 'confirm_invoice';
export const APPROVAL_CANCEL_ID = 'cancel';

/** เพดานจำนวนรายการในแถวคำถามด่วนของกล่องข้อความมาสคอต (จอแคบ) */
export const MAX_QUICK_ITEMS = 3;

/**
 * สร้างแถวคำถามด่วนตามกฎ: ปุ่มอนุมัติกินช่องเท่าจำนวนปุ่มจริง · คำถามที่เหลือคงเดิม
 * @param questions คำถามด่วนชุดปัจจุบัน (ตามที่ AI/ข้อมูลร้านให้มา — ห้ามเพิ่มเองในฟังก์ชันนี้)
 * @param approval  เรื่องรออนุมัติ หรือ null ถ้าไม่มี
 * @param maxItems  เพดานรายการของแถว (ปุ่มอนุมัติไม่ถูกตัดออกเสมอ)
 */
export function buildQuickRow(
  questions: readonly string[] | null | undefined,
  approval: ApprovalPrompt | null | undefined,
  maxItems: number = MAX_QUICK_ITEMS,
): QuickRowItem[] {
  const list = (Array.isArray(questions) ? questions : [])
    .filter((q) => typeof q === 'string' && q.trim().length > 0)
    .map((q) => q.trim());
  const buttons = approval && Array.isArray(approval.buttons) ? approval.buttons : [];
  const cap = Number.isFinite(maxItems) && maxItems > 0 ? Math.floor(maxItems) : MAX_QUICK_ITEMS;

  // กฎ 1: ไม่มีเรื่องรออนุมัติ → คำถามด่วนชุดเดิมเป๊ะ (ยังคงเพดานเดิมของแถวนั้น)
  if (buttons.length === 0) {
    return list.slice(0, cap).map((label, i) => ({ kind: 'question' as const, key: `q:${i}:${label}`, label }));
  }

  // กฎ 2: ปุ่มจริง N ปุ่มกิน N ช่องแรก — ห้ามทิ้งปุ่มอนุมัติแม้เกินเพดานแถว
  const row: QuickRowItem[] = buttons.map((b, i) => ({
    kind: 'approval' as const,
    key: `a:${approval!.id}:${i}:${b.id}`,
    label: b.label,
    tone: b.tone,
    buttonId: b.id,
  }));

  // คำถามด่วนที่เหลือ (ข้าม N ข้อแรกที่ถูกปุ่มกินไป) คงลำดับและเนื้อความเดิม
  const room = Math.max(0, cap - row.length);
  const rest = list.slice(buttons.length, buttons.length + room);
  rest.forEach((label, i) => {
    // key ผูกตำแหน่งจริงในแถว (buttons.length + i) — คำถามด่วนซ้ำกันก็ต้องไม่ชน key
    row.push({ kind: 'question' as const, key: `q:${buttons.length + i}:${label}`, label });
  });
  return row;
}

/** แยกรายการในแถวเป็นปุ่มอนุมัติ / คำถามด่วน (ฝั่งเรนเดอร์ใช้จัดเลย์เอาต์) */
export function splitQuickRow(row: readonly QuickRowItem[]): {
  approvals: Array<{ key: string; label: string; tone: ApprovalTone; buttonId: string }>;
  questions: Array<{ key: string; label: string }>;
} {
  const approvals: Array<{ key: string; label: string; tone: ApprovalTone; buttonId: string }> = [];
  const questions: Array<{ key: string; label: string }> = [];
  for (const item of row) {
    if (item.kind === 'approval') approvals.push({ key: item.key, label: item.label, tone: item.tone, buttonId: item.buttonId });
    else questions.push({ key: item.key, label: item.label });
  }
  return { approvals, questions };
}

/**
 * แปลง action ที่ AI เสนอ (status = pending_confirmation) → เรื่องรออนุมัติ + ปุ่มจริง
 * จำนวนปุ่มขึ้นกับชนิดงานจริง ณ ตอนนั้น:
 *  - งานทั่วไป            → 2 ปุ่ม (ยืนยัน / ยกเลิก)
 *  - ออกบิล หรือปิดงานซ่อม → 3 ปุ่ม (ยืนยัน / ยืนยัน + เปิดบิล / ยกเลิก) ตรงกับการ์ดในแชทเต็ม
 * ไม่ใช่ pending_confirmation → null (ไม่เดาว่าต้องอนุมัติ และไม่เคยอนุมัติแทนช่าง)
 */
export function approvalPromptForAction(
  action: GarageAction | null | undefined,
  opts: { supportsInvoice?: boolean } = {},
): ApprovalPrompt | null {
  if (!action || action.status !== 'pending_confirmation') return null;
  const data = (action.data || {}) as { status?: string };
  const invoiceReady = action.type === 'create_invoice' || (action.type === 'update_job_status' && data.status === 'completed');
  const supportsInvoice = opts.supportsInvoice !== false;

  const buttons: ApprovalButton[] = [{ id: APPROVAL_CONFIRM_ID, label: 'ยืนยัน', tone: 'confirm' }];
  if (invoiceReady && supportsInvoice) {
    buttons.push({ id: APPROVAL_CONFIRM_INVOICE_ID, label: 'ยืนยัน + เปิดบิล', tone: 'confirm_invoice' });
  }
  buttons.push({ id: APPROVAL_CANCEL_ID, label: 'ยกเลิก', tone: 'cancel' });

  return {
    id: action.id,
    title: String(action.title || 'รายการที่ AI เสนอ').slice(0, 140),
    buttons,
  };
}

/** สถานะของแถวคำถามด่วน (เก็บคำถามชุดเดิมไว้เสมอ เพื่อคืนสภาพหลังกดปุ่ม) */
export interface QuickRowState {
  questions: string[];
  approval: ApprovalPrompt | null;
}

export function quickRowState(questions: readonly string[] | null | undefined, approval: ApprovalPrompt | null = null): QuickRowState {
  return {
    questions: (Array.isArray(questions) ? questions : []).filter((q) => typeof q === 'string' && q.trim().length > 0).map((q) => q.trim()),
    approval,
  };
}

/**
 * กดปุ่มในแถว → คืน { สถานะใหม่, ปุ่มที่กด }
 * กฎ 4: สถานะใหม่ไม่มีเรื่องรออนุมัติ และคำถามด่วนชุดเดิมกลับคืนครบทุกข้อ (เหมือนก่อนกด)
 * กด id ที่ไม่มีอยู่จริง → ไม่เกิดอะไรขึ้น (กันกดพลาด/กดซ้ำสองครั้ง) และไม่ทำเหมือนกดสำเร็จ
 */
export function pressQuickRowApproval(
  state: QuickRowState,
  buttonId: string,
): { state: QuickRowState; pressed: ApprovalButton | null } {
  const approval = state.approval;
  if (!approval) return { state, pressed: null };
  const pressed = approval.buttons.find((b) => b.id === buttonId) || null;
  if (!pressed) return { state, pressed: null };
  return { state: { questions: [...state.questions], approval: null }, pressed };
}
