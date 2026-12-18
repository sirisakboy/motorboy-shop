import { decodeDtcCode } from '../services/obd2/dtc';
import { offlineIsanProbe, OFFLINE_AI_MODEL } from './offlineIsanAi';
import type { OfflineCtx } from './offlineIsanAi';

const TAG = `[AI ออฟไลน์ร้าน · ภาษาอีสาน · ${OFFLINE_AI_MODEL}]`;
const DTC_PATTERN = /\b[PBCU][0-3][0-9A-F]{3}\b/gi;

/**
 * Preserve grounded shop/parts/EV answers first, then add offline OBD-II interpretation from the app's
 * conservative local DTC dictionary before falling through to Local-0.1 repair guidance. Unknown codes stay unknown.
 */
export function answerOfflineGarage(
  message: string,
  ctx?: OfflineCtx,
  knowledgeText?: string | null,
): string {
  const localProbe = offlineIsanProbe(message, ctx, knowledgeText);
  // Do not let a coincidental DTC-looking string override grounded shop data, known EV guidance, or a parts answer.
  if (localProbe.grounded) return localProbe.text;

  const codes = [...new Set((String(message || '').match(DTC_PATTERN) || []).map((code) => code.toUpperCase()))].slice(0, 4);
  if (codes.length) {
    const records = codes.map((code) => decodeDtcCode(code, 'stored')).filter(Boolean);
    if (records.length) {
      const lines = records.flatMap((record) => [
        `• ${record!.code} — ${record!.title}`,
        `  ความหมาย: ${record!.description}`,
        ...record!.nextChecks.slice(0, 4).map((check, index) => `  ${index + 1}) ${check}`),
      ]);
      const manufacturerSpecific = records.some((record) => !record!.genericDefinition);
      const mediaNote = ctx?.mediaAttached
        ? '\n⚠️ น้องอ่านรหัสจากข้อความเท่านั้น บ่ได้วิเคราะห์รูป/เฟรมที่แนบมาเด้อ — ตรวจภาพหน้างานประกอบเอง'
        : '';
      return `${TAG}${mediaNote}\nแนวอ่านรหัส OBD-II ในเครื่องร้านเด้อ (รหัสเป็นเบาะแส ไม่ใช่คำสั่งเปลี่ยนอะไหล่):\n${lines.join('\n')}\n\n${manufacturerSpecific ? 'มีรหัสที่ยังไม่มีคำแปลทั่วไปยืนยันได้ ความหมายอาจขึ้นกับยี่ห้อ/รุ่น/ECU — อย่าเดาจากตัวเลขอย่างเดียว' : 'รหัสบอกวงจรหรือเงื่อนไขที่ ECU ตรวจพบ ไม่ได้ยืนยันว่าชิ้นส่วนใดเสีย'}\nบันทึก freeze-frame/อาการและรุ่นรถไว้ก่อนลบรหัส แล้วตรวจผังไฟกับคู่มือซ่อมเฉพาะรุ่น; อย่าสั่งอะไหล่จาก DTC อย่างเดียวเด้อ`;
    }
  }
  return localProbe.text;
}
