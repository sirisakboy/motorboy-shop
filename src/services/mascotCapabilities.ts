/**
 * RCMB capability registry.
 *
 * This is the assistant's broad system map. It describes verified product areas,
 * while the current screen context narrows what is presented to the technician.
 * Entries are guidance metadata only; they do not execute UI actions.
 */
import type { MascotScreenId } from './mascotContext';

export type MascotCapabilityGroup = 'งานหลัก' | 'เครื่องมือช่วย' | 'ข้อมูลและการตั้งค่า';
export type MascotCapabilitySafety = 'read' | 'write' | 'confirm';

export interface MascotCapability {
  id: string;
  label: string;
  purpose: string;
  group: MascotCapabilityGroup;
  safety: MascotCapabilitySafety;
}

const capability = (
  id: string,
  label: string,
  purpose: string,
  group: MascotCapabilityGroup = 'งานหลัก',
  safety: MascotCapabilitySafety = 'read',
): MascotCapability => ({ id, label, purpose, group, safety });

/** รายการนี้อ้างอิงจากหน้าจอและ service ที่มีอยู่จริง ไม่ใช่รายการฟีเจอร์ที่คาดเดา */
export const MASCOT_CAPABILITIES: Record<MascotScreenId, MascotCapability[]> = {
  dashboard: [
    capability('today-overview', 'ภาพรวมงานวันนี้', 'ดูงาน บิล ยอดขาย และสถานะร้าน'),
    capability('open-repair-case', 'เปิดเคสรับรถ', 'เริ่มบันทึกรถ ลูกค้า และอาการ', 'งานหลัก', 'write'),
    capability('open-invoice', 'เปิดบิลของเคส', 'ตรวจรายการอะไหล่ ค่าแรง และยอดรวม', 'งานหลัก', 'write'),
    capability('open-inventory', 'ไปคลังอะไหล่', 'ค้นหาและจัดการสต็อก', 'เครื่องมือช่วย'),
  ],
  inventory: [
    capability('search-inventory', 'ค้นหาอะไหล่', 'ค้นหาจากชื่อ รหัส หรือรุ่นรถ'),
    capability('stock-status', 'ตรวจสต็อก', 'ดูของพร้อมขาย ใกล้หมด และหมดสต็อก'),
    capability('edit-inventory', 'เพิ่มหรือแก้ไขสินค้า', 'จัดการข้อมูลสินค้าและราคา', 'งานหลัก', 'write'),
    capability('adjust-stock', 'ปรับจำนวนคงเหลือ', 'รับเข้าและปรับยอดสต็อก', 'งานหลัก', 'write'),
    capability('cloud-inventory', 'ซิงค์คลังออนไลน์', 'ตรวจรายการคลาวด์และแก้ความขัดแย้ง', 'เครื่องมือช่วย', 'confirm'),
  ],
  invoice: [
    capability('invoice-lines', 'จัดรายการอะไหล่และค่าแรง', 'ตรวจ เพิ่ม หรือลบรายการในบิล', 'งานหลัก', 'write'),
    capability('invoice-totals', 'ตรวจยอดบิล', 'คำนวณยอดรวมและส่วนลด'),
    capability('invoice-customer', 'ผูกข้อมูลลูกค้า', 'ตรวจชื่อ เบอร์โทร และข้อมูลรถ'),
    capability('invoice-save', 'บันทึกบิล', 'บันทึกบิลและรายการที่เกี่ยวข้อง', 'งานหลัก', 'confirm'),
  ],
  new_case: [
    capability('case-vehicle', 'เลือกรุ่นรถ', 'ระบุรถที่เข้ารับบริการ', 'งานหลัก', 'write'),
    capability('case-customer', 'เลือกลูกค้าหรือเพิ่มลูกค้า', 'ผูกข้อมูลลูกค้ากับเคส', 'งานหลัก', 'write'),
    capability('case-symptoms', 'บันทึกอาการ', 'เก็บอาการที่ลูกค้าแจ้งและข้อมูลตรวจเช็ก', 'งานหลัก', 'write'),
    capability('case-start', 'เริ่มงานซ่อม', 'สร้างเคสจากข้อมูลที่ตรวจแล้ว', 'งานหลัก', 'confirm'),
  ],
  customers: [
    capability('customer-search', 'ค้นหาลูกค้า', 'ค้นหาจากข้อมูลลูกค้าที่บันทึกไว้'),
    capability('customer-record', 'จัดการข้อมูลลูกค้า', 'เพิ่ม แก้ไข หรือลบข้อมูลลูกค้า', 'งานหลัก', 'write'),
    capability('customer-actions', 'เปิดเคส ออกบิล หรือดูประวัติ', 'ใช้ข้อมูลลูกค้าต่อกับงานร้าน', 'เครื่องมือช่วย', 'write'),
  ],
  contacts: [
    capability('contacts-import', 'นำเข้ารายชื่อ', 'จับคู่ Google Contacts กับฐานลูกค้า', 'งานหลัก', 'write'),
  ],
  history: [
    capability('history-search', 'ค้นหาประวัติงาน', 'กรองประวัติตามลูกค้าหรือรายการ'),
    capability('history-invoice', 'เปิดหรือแก้ไขบิลเดิม', 'ตรวจรายการและข้อมูลบิลย้อนหลัง', 'งานหลัก', 'write'),
    capability('history-continue', 'ทำงานต่อจากเคสเดิม', 'นำข้อมูลเดิมกลับมาเป็นบริบทงานซ่อม', 'เครื่องมือช่วย', 'write'),
  ],
  parts_library: [
    capability('parts-diagram', 'ดูผังอะไหล่', 'ค้นหาชิ้นส่วนและเบอร์อะไหล่จากผัง'),
    capability('parts-invoice', 'ส่งอะไหล่เข้าบิล', 'นำรายการอะไหล่ที่เลือกไปสร้างรายการบิล', 'งานหลัก', 'write'),
  ],
  valve: [capability('valve-reference', 'ค้นหาสเปกระยะวาล์ว', 'ดูระยะไอดี ไอเสีย และข้อมูลตั้งวาล์ว')],
  wiring: [capability('wiring-reference', 'ค้นหาวงจรไฟ', 'ดูสีสายไฟและแนวทางตรวจวงจร')],
  sound: [capability('sound-analysis', 'บันทึกเสียงเครื่อง', 'บันทึกไว้ฟังเอง แล้วเลือกอาการตัวอย่างหรือพิมพ์คำบรรยายให้แชทช่วยแนะนำ (ระบบไม่วิเคราะห์ไฟล์เสียง)', 'งานหลัก', 'write')],
  inspector: [capability('part-inspection', 'ตรวจสภาพอะไหล่จากภาพ', 'ส่งภาพชิ้นส่วนเพื่อช่วยประเมินสภาพ', 'งานหลัก', 'write')],
  maintenance: [capability('maintenance-reference', 'ดูตารางเช็กระยะ', 'ค้นหารายการบำรุงรักษาตามระยะ')],
  tool_maintenance: [capability('tool-care', 'ดูแลเครื่องมือช่าง', 'ตรวจแนวทางดูแลและบำรุงเครื่องมือ')],
  notebook: [capability('voice-notes', 'จดบันทึกงาน', 'บันทึกโน้ตด้วยข้อความหรือเสียง', 'งานหลัก', 'write')],
  calendar: [capability('repair-calendar', 'จัดการคิวนัดหมาย', 'ดูและจัดการนัดหมายลูกค้า', 'งานหลัก', 'write')],
  ev_manual: [capability('ev-repair-guide', 'คู่มือรถไฟฟ้า', 'ดูสเปก ขั้นตอนวินิจฉัย วงจร และข้อควรระวัง')],
  sync: [
    capability('sync-status', 'ตรวจสถานะซิงค์', 'ดูออนไลน์ ออฟไลน์ และรายการค้าง'),
    capability('sync-run', 'ซิงค์ข้อมูล', 'ส่งข้อมูลร้านขึ้นคลาวด์', 'งานหลัก', 'confirm'),
    capability('backup-restore', 'สำรองหรือกู้คืนข้อมูล', 'ตรวจและจัดการชุดสำรองข้อมูล', 'เครื่องมือช่วย', 'confirm'),
  ],
  drive: [capability('drive-backup', 'สำรองข้อมูล Drive', 'จัดการการสำรองและกู้คืนข้อมูลร้าน', 'งานหลัก', 'confirm')],
  memory: [capability('ai-memory', 'ตรวจความจำ AI', 'ดูและจัดการข้อมูลบริบทที่ AI ใช้', 'ข้อมูลและการตั้งค่า', 'write')],
  auth: [capability('access-control', 'บัญชีและสิทธิ์เข้าถึง', 'ตรวจบริบทบัญชีและการเข้าถึงระบบ', 'ข้อมูลและการตั้งค่า', 'confirm')],
  settings: [
    capability('ai-settings', 'ตั้งค่า AI', 'เลือกผู้ให้บริการและการตั้งค่าที่เกี่ยวข้อง', 'ข้อมูลและการตั้งค่า', 'write'),
    capability('voice-settings', 'ตั้งค่าเสียง', 'จัดการการอ่านออกเสียงและการใช้งานเสียง', 'ข้อมูลและการตั้งค่า', 'write'),
  ],
};

export interface MascotWorkspaceArea {
  title: string;
  screens: MascotScreenId[];
}

export const MASCOT_WORKSPACE_AREAS: MascotWorkspaceArea[] = [
  { title: 'งานหน้าร้าน', screens: ['dashboard', 'new_case', 'invoice', 'customers', 'history', 'calendar'] },
  { title: 'อะไหล่และข้อมูลช่าง', screens: ['inventory', 'parts_library', 'valve', 'wiring', 'sound', 'inspector', 'maintenance', 'tool_maintenance', 'ev_manual'] },
  { title: 'บันทึกและการเชื่อมต่อ', screens: ['notebook', 'sync', 'drive', 'contacts'] },
  { title: 'AI และระบบ', screens: ['memory', 'auth', 'settings'] },
];

/** ส่งภาพรวมระบบแบบสั้นให้ AI รู้ว่ามีพื้นที่งานอื่นอยู่ โดยไม่ดึงผู้ใช้หลุดจากหน้าปัจจุบัน */
export function buildMascotWorkspaceMap(currentScreen: MascotScreenId): string {
  const areas = MASCOT_WORKSPACE_AREAS.map((area) => {
    const labels = area.screens.map((id) => {
      const entries = MASCOT_CAPABILITIES[id];
      return `${id}: ${entries.map((entry) => entry.label).join(', ')}`;
    });
    return `${area.title} — ${labels.join(' | ')}`;
  });
  return [
    'แผนที่ความสามารถ MotorBoy (สำหรับ RCMB เท่านั้น):',
    ...areas,
    `ขอบเขตผู้ใช้ปัจจุบัน: ${currentScreen} — แสดงเฉพาะความสามารถของหน้านี้ เว้นแต่ผู้ใช้ขอข้ามหน้า`,
    'ทะเบียนนี้ใช้เพื่อแนะนำและนำทางเท่านั้น ห้ามอ้างว่ากดปุ่มหรือเปลี่ยนข้อมูลแทนผู้ใช้ได้ หากไม่มี action handler ที่เชื่อมจริง',
  ].join('\n');
}

export function getMascotScreenCapabilities(screen: MascotScreenId): MascotCapability[] {
  return MASCOT_CAPABILITIES[screen] || [];
}
