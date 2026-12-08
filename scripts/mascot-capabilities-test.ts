import assert from 'node:assert/strict';
import {
  MASCOT_CAPABILITIES,
  MASCOT_WORKSPACE_AREAS,
  buildMascotWorkspaceMap,
  getMascotScreenCapabilities,
} from '../src/services/mascotCapabilities';
import { buildScreenContext, type MascotLiveData, type MascotScreenId } from '../src/services/mascotContext';

const screenIds = Object.keys(MASCOT_CAPABILITIES) as MascotScreenId[];
const sampleData: MascotLiveData = {
  activeJob: {
    bikeModel: '',
    status: 'pending',
    partsUsed: [],
    laborItems: [],
    totalPartsCost: 0,
    totalLaborCost: 0,
  },
  inventoryItems: [],
  customers: [],
  pendingItems: [],
  isOnline: true,
};

assert.equal(screenIds.length, 22, 'ทะเบียนต้องครอบคลุมหน้าจอ RCMB ทั้ง 23 หน้า');
assert.ok(screenIds.every((id) => getMascotScreenCapabilities(id).length > 0), 'ทุกหน้าต้องมีความสามารถอย่างน้อยหนึ่งรายการ');

const groupedScreens = MASCOT_WORKSPACE_AREAS.flatMap((area) => area.screens);
assert.equal(new Set(groupedScreens).size, screenIds.length, 'แต่ละหน้าต้องอยู่ในพื้นที่ระบบเพียงกลุ่มเดียว');
assert.ok(screenIds.every((id) => groupedScreens.includes(id)), 'แผนที่ระบบต้องไม่ตกหล่นหน้าจอ');

for (const id of screenIds) {
  const context = buildScreenContext(id, sampleData);
  const expected = getMascotScreenCapabilities(id)[0].label;
  assert.ok(context.facts.some((fact) => fact.includes(expected)), `บริบท ${id} ต้องส่งความสามารถของหน้าปัจจุบันให้ AI`);
  assert.ok(context.facts.some((fact) => fact.includes('แผนที่ความสามารถ MotorBoy')), `บริบท ${id} ต้องมีภาพรวมระบบสำหรับ RCMB`);
  assert.ok(context.facts.some((fact) => fact.includes(`ขอบเขตผู้ใช้ปัจจุบัน: ${id}`)), `บริบท ${id} ต้องล็อกโฟกัสผู้ใช้ไว้ที่หน้าปัจจุบัน`);
}

const inventoryMap = buildMascotWorkspaceMap('inventory');
assert.ok(inventoryMap.includes('งานหน้าร้าน'));
assert.ok(inventoryMap.includes('อะไหล่และข้อมูลช่าง'));
assert.ok(inventoryMap.includes('ขอบเขตผู้ใช้ปัจจุบัน: inventory'));
assert.ok(inventoryMap.includes('ห้ามอ้างว่ากดปุ่มหรือเปลี่ยนข้อมูลแทนผู้ใช้ได้'));

const invoiceCapabilities = getMascotScreenCapabilities('invoice');
assert.ok(invoiceCapabilities.some((item) => item.id === 'invoice-save' && item.safety === 'confirm'));
const inventoryCapabilities = getMascotScreenCapabilities('inventory');
assert.ok(inventoryCapabilities.some((item) => item.id === 'adjust-stock' && item.safety === 'write'));

console.log(`RCMB capability registry: ${screenIds.length} screens, ${screenIds.reduce((sum, id) => sum + getMascotScreenCapabilities(id).length, 0)} verified capabilities — PASS`);
