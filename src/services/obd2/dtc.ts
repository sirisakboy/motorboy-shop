import type {
  ObdDtcReadResult,
  ObdDtcRecord,
  ObdDtcState,
  ObdDtcSystem,
} from '../../types/obd';

interface DtcDefinition {
  title: string;
  description: string;
  system: ObdDtcSystem;
  severity: ObdDtcRecord['severity'];
  nextChecks: string[];
}

/**
 * Small, deliberately conservative generic SAE OBD-II dictionary.
 * It is not a motorcycle/manufacturer service manual and never recommends replacing a part by code alone.
 */
export const GENERIC_DTC_DEFINITIONS: Record<string, DtcDefinition> = {
  P0100: { title: 'วงจรเซนเซอร์วัดอากาศ (MAF)', description: 'ECU พบความผิดปกติในวงจร/สัญญาณวัดปริมาณอากาศ', system: 'powertrain', severity: 'warning', nextChecks: ['ตรวจปลั๊กและสายไฟเซนเซอร์', 'ตรวจท่อไอดีรั่ว/หลวม', 'ยืนยันค่าจากข้อมูลสดหรือคู่มือรุ่นรถ'] },
  P0101: { title: 'ช่วงค่าหรือสมรรถนะ MAF', description: 'สัญญาณวัดอากาศอยู่นอกช่วงที่ ECU คาดไว้; อาจเกิดจากหลายสาเหตุ', system: 'powertrain', severity: 'warning', nextChecks: ['ตรวจกรองอากาศและทางไอดี', 'ตรวจปลั๊ก/สาย/ไฟเลี้ยงเซนเซอร์', 'อย่าเปลี่ยนเซนเซอร์ก่อนวัดยืนยัน'] },
  P0110: { title: 'วงจรอุณหภูมิอากาศไอดี (IAT)', description: 'ECU ตรวจพบความผิดปกติของวงจรหรือสัญญาณอุณหภูมิอากาศไอดี', system: 'powertrain', severity: 'warning', nextChecks: ['ตรวจปลั๊กและสายไฟ', 'เทียบค่าเซนเซอร์ตอนเครื่องเย็นกับอุณหภูมิจริง', 'ตรวจผังสายตามรุ่นรถ'] },
  P0115: { title: 'วงจรอุณหภูมิน้ำหล่อเย็น (ECT)', description: 'ECU ตรวจพบความผิดปกติของวงจร/สัญญาณอุณหภูมิน้ำหล่อเย็น', system: 'powertrain', severity: 'urgent', nextChecks: ['ตรวจระดับน้ำหล่อเย็นและการรั่วก่อน', 'ตรวจปลั๊ก/สาย/ค่าความต้านทานตามคู่มือ', 'หากเครื่องร้อนผิดปกติให้หยุดใช้รถ'] },
  P0120: { title: 'วงจรตำแหน่งลิ้นเร่ง/คันเร่ง (TPS)', description: 'สัญญาณตำแหน่งลิ้นเร่งหรือคันเร่งผิดปกติ', system: 'powertrain', severity: 'warning', nextChecks: ['ตรวจปลั๊กและสายไฟ TPS', 'ตรวจการคืนตัวของลิ้นเร่ง/สายคันเร่ง', 'ตรวจแรงดันและช่วงสัญญาณตามคู่มือรุ่นรถ'] },
  P0130: { title: 'วงจรเซนเซอร์ออกซิเจน (O₂)', description: 'ECU ตรวจพบความผิดปกติในวงจรเซนเซอร์ออกซิเจน', system: 'powertrain', severity: 'warning', nextChecks: ['ตรวจปลั๊ก/สายใกล้ท่อไอเสีย', 'ตรวจไฟเลี้ยงและกราวด์', 'ตรวจท่อไอเสียรั่วก่อนสรุปว่าเซนเซอร์เสีย'] },
  P0133: { title: 'การตอบสนองเซนเซอร์ O₂ ช้า', description: 'สัญญาณเซนเซอร์ O₂ เปลี่ยนช้ากว่าที่ ECU กำหนด', system: 'powertrain', severity: 'warning', nextChecks: ['ตรวจรอยรั่วไอเสียและระบบเชื้อเพลิง', 'ตรวจสายและปลั๊กเซนเซอร์', 'ยืนยันด้วยข้อมูลสด/คู่มือก่อนเปลี่ยนอะไหล่'] },
  P0171: { title: 'ส่วนผสมบาง (Bank 1)', description: 'ECU ตรวจพบส่วนผสมเชื้อเพลิงบางกว่าค่าที่คาด; รหัสนี้ไม่ระบุชิ้นส่วนเสียโดยตรง', system: 'powertrain', severity: 'warning', nextChecks: ['ตรวจอากาศรั่วทางไอดี', 'ตรวจแรงดัน/การจ่ายเชื้อเพลิง', 'ดูค่าปรับเชื้อเพลิงและข้อมูลสดถ้ารถรองรับ'] },
  P0172: { title: 'ส่วนผสมหนา (Bank 1)', description: 'ECU ตรวจพบส่วนผสมเชื้อเพลิงหนากว่าค่าที่คาด; รหัสนี้ไม่ระบุชิ้นส่วนเสียโดยตรง', system: 'powertrain', severity: 'warning', nextChecks: ['ตรวจกรองอากาศและหัวฉีด', 'ตรวจแรงดันเชื้อเพลิง/เซนเซอร์ที่เกี่ยวข้อง', 'ยืนยันด้วยข้อมูลสดและคู่มือรุ่นรถ'] },
  P0300: { title: 'การจุดระเบิดสะดุดหลายสูบ/ไม่สม่ำเสมอ', description: 'ECU ตรวจพบการเผาไหม้สะดุด; หากเครื่องสั่นหรือไฟเตือนกะพริบให้หยุดใช้งานและตรวจทันที', system: 'powertrain', severity: 'urgent', nextChecks: ['ตรวจหัวเทียนและคอยล์ตามลำดับ', 'ตรวจเชื้อเพลิง/หัวฉีดและกำลังอัด', 'หลีกเลี่ยงการขี่ต่อเมื่อมีอาการสะดุดรุนแรง'] },
  P0335: { title: 'วงจรเซนเซอร์ตำแหน่งเพลาข้อเหวี่ยง (CKP)', description: 'ECU พบสัญญาณ CKP ผิดปกติ; อาจทำให้สตาร์ทไม่ติดหรือดับกลางทาง', system: 'powertrain', severity: 'urgent', nextChecks: ['ตรวจปลั๊กและสายเซนเซอร์ CKP', 'ตรวจช่องว่าง/จานพัลเซอร์ตามคู่มือ', 'วัดสัญญาณก่อนสรุปว่าเซนเซอร์เสีย'] },
  P0340: { title: 'วงจรเซนเซอร์ตำแหน่งเพลาลูกเบี้ยว (CMP)', description: 'ECU พบความผิดปกติในสัญญาณ CMP หรือวงจรที่เกี่ยวข้อง', system: 'powertrain', severity: 'warning', nextChecks: ['ตรวจปลั๊ก/สายและไฟเลี้ยง', 'ตรวจจังหวะมาร์คและสัญญาณเซนเซอร์ตามคู่มือ', 'สังเกตอาการสตาร์ท/กำลังเครื่องร่วมด้วย'] },
  P0505: { title: 'ระบบควบคุมรอบเดินเบา', description: 'รอบเดินเบาไม่เป็นไปตามที่ ECU ควบคุม', system: 'powertrain', severity: 'warning', nextChecks: ['ตรวจลิ้นเร่ง/ทางเดินอากาศและการรั่ว', 'ตรวจระบบควบคุมรอบเดินเบาตามชนิดรถ', 'อย่าปรับสกรูหรือรีเซ็ต ECU โดยไม่มีขั้นตอนรุ่นรถ'] },
  P0562: { title: 'แรงดันระบบต่ำ', description: 'ECU ตรวจพบแรงดันไฟเลี้ยงต่ำกว่าค่ากำหนด', system: 'powertrain', severity: 'warning', nextChecks: ['วัดแรงดันแบตขณะดับและขณะทำงาน', 'ตรวจขั้วแบต กราวด์ ฟิวส์ และระบบชาร์จ', 'แก้ปัญหาไฟเลี้ยงก่อนวิเคราะห์รหัสอื่น'] },
  P0606: { title: 'ประสิทธิภาพภายใน ECU/PCM', description: 'ECU รายงานความผิดปกติภายใน; ต้องตรวจไฟเลี้ยง กราวด์ และสายสื่อสารก่อนสรุปว่ากล่องเสีย', system: 'powertrain', severity: 'urgent', nextChecks: ['ตรวจแบตเตอรี่ ไฟเลี้ยงและกราวด์ ECU', 'ตรวจปลั๊ก/สายสื่อสารและรหัสอื่นร่วม', 'ห้ามเปลี่ยนกล่องก่อนยืนยันตามคู่มือผู้ผลิต'] },
  U0100: { title: 'ขาดการสื่อสารกับ ECU/PCM', description: 'มีโมดูลรายงานว่าสื่อสารกับกล่องเครื่องยนต์ไม่ได้', system: 'network', severity: 'warning', nextChecks: ['ตรวจแบตเตอรี่และฟิวส์', 'ตรวจสาย CAN/ปลั๊ก/กราวด์ตามผังรุ่นรถ', 'ยืนยันว่ารหัสอ่านได้จากโมดูลใด'] },
};

const RESPONSE_SERVICE: Record<number, number> = { 0x03: 0x43, 0x07: 0x47, 0x0a: 0x4a };
const SYSTEM_LETTER: ObdDtcSystem[] = ['powertrain', 'body', 'chassis', 'network'];
const SYSTEM_CODE_LETTER = ['P', 'B', 'C', 'U'] as const;

function bytesFromElmResponse(raw: string): number[] {
  const bytes: number[] = [];
  for (const originalLine of String(raw || '').toUpperCase().split(/[\r\n]+/)) {
    let line = originalLine.replace(/>/g, ' ').trim();
    if (!line) continue;
    if (/^(SEARCHING|BUS INIT|NO DATA|UNABLE TO CONNECT|CAN ERROR|BUS ERROR|STOPPED|ERROR|OK\b|ELM\b|ATI\b|\?)/.test(line)) continue;
    // ELM headers: CAN id (7E8/18DAF110), ISO-TP row index (0:, 1:), then payload.
    line = line.replace(/^\d+\s*:\s*/, '');
    line = line.replace(/^(?:[0-9A-F]{3,8})\s*:\s*/, '');
    line = line.replace(/^(?:[0-9A-F]{3,8})\s+/, '');
    line = line.replace(/\s+/g, '');
    if (!/^[0-9A-F]+$/.test(line)) continue;
    if (line.length % 2 !== 0) line = line.slice(0, -1);
    for (let i = 0; i + 1 < line.length; i += 2) bytes.push(Number.parseInt(line.slice(i, i + 2), 16));
  }
  return bytes;
}

export function decodeDtcCode(code: string, state: ObdDtcState): ObdDtcRecord | null {
  const normalized = String(code || '').trim().toUpperCase();
  if (!/^[PBCU][0-3][0-9A-F]{3}$/.test(normalized)) return null;
  const systemIndex = SYSTEM_CODE_LETTER.indexOf(normalized[0] as (typeof SYSTEM_CODE_LETTER)[number]);
  const system = SYSTEM_LETTER[systemIndex] || 'powertrain';
  const known = GENERIC_DTC_DEFINITIONS[normalized];
  if (known) return { code: normalized, state, ...known, genericDefinition: true };

  return {
    code: normalized,
    state,
    system,
    severity: 'warning',
    title: `รหัส ${normalized} (ยังไม่มีคำแปลเฉพาะรุ่น)`,
    description: 'รหัสนี้ยังไม่มีคำอธิบายที่ยืนยันได้ในฐานข้อมูลกลาง; ความหมายอาจขึ้นกับยี่ห้อ/รุ่น/กล่อง ECU',
    nextChecks: ['บันทึกรหัสและอาการก่อนลบ', 'ค้นคู่มือซ่อม/รหัส FI ของยี่ห้อและรุ่นนี้', 'ตรวจวงจรและข้อมูลจริงก่อนสั่งอะไหล่'],
    genericDefinition: false,
  };
}

/** Parse an ELM327 response to Mode 03/07/0A; does not treat an unknown response as "no faults". */
export function parseDtcResponse(raw: string, service: 0x03 | 0x07 | 0x0a, state: ObdDtcState): ObdDtcReadResult {
  const text = String(raw || '').toUpperCase();
  if (/UNABLE TO CONNECT|BUS ERROR|CAN ERROR|BUS INIT: ERROR|STOPPED/.test(text)) {
    return { status: 'error', codes: [], message: text.trim().slice(0, 140) || 'อะแดปเตอร์/ECU ตอบกลับผิดพลาด' };
  }
  if (/NO DATA|NODATA/.test(text)) {
    return { status: 'no_data', codes: [], message: 'ECU ไม่ส่งข้อมูลในโหมดนี้ (อาจไม่มีรหัส หรือรถ/ECU ไม่รองรับโหมดนี้)' };
  }
  if (/(^|\s)\?(\s|$)/.test(text)) {
    return { status: 'unsupported', codes: [], message: 'อะแดปเตอร์ปฏิเสธคำสั่งนี้หรือไม่รองรับโหมดดังกล่าว' };
  }

  const bytes = bytesFromElmResponse(text);
  const positiveService = RESPONSE_SERVICE[service];
  const negativeResponseIndex = bytes.findIndex((value, index) => value === 0x7f && bytes[index + 1] === service);
  if (negativeResponseIndex >= 0) {
    return { status: 'unsupported', codes: [], message: 'ECU ระบุว่าไม่รองรับคำสั่งอ่านรหัสกลุ่มนี้' };
  }
  const responseIndex = bytes.findIndex((value) => value === positiveService);
  if (responseIndex < 0) {
    return { status: 'unsupported', codes: [], message: 'ไม่พบคำตอบ OBD-II ที่ยืนยันได้จาก ECU' };
  }

  const codes: ObdDtcRecord[] = [];
  const seen = new Set<string>();
  for (let i = responseIndex + 1; i + 1 < bytes.length; i += 2) {
    const first = bytes[i];
    const second = bytes[i + 1];
    if ((first === 0 && second === 0) || (first === 0xff && second === 0xff)) continue;
    const letter = SYSTEM_CODE_LETTER[(first >> 6) & 0x03];
    const digit1 = (first >> 4) & 0x03;
    const digit2 = first & 0x0f;
    const digit3 = (second >> 4) & 0x0f;
    const digit4 = second & 0x0f;
    const code = `${letter}${digit1}${digit2.toString(16)}${digit3.toString(16)}${digit4.toString(16)}`.toUpperCase();
    if (seen.has(code)) continue;
    const decoded = decodeDtcCode(code, state);
    if (!decoded) continue;
    seen.add(code);
    codes.push(decoded);
  }
  return {
    status: 'ok',
    codes,
    message: codes.length ? undefined : 'ไม่พบรหัสในกลุ่มนี้',
  };
}
