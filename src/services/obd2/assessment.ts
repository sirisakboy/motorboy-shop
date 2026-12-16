import { LABOR_CATALOG } from '../laborCatalog';
import type { PendingSyncItem } from '../../types/job';
import type {
  ObdAssessment,
  ObdDtcRecord,
  ObdPriceHint,
  ObdScanRecord,
  ObdVehicleIdentity,
} from '../../types/obd';

export function normalizeVehicleKey(value?: string | null): string {
  return String(value || '').trim().toLocaleLowerCase('th-TH').replace(/[\s-]+/g, '');
}

function sameModel(a?: string, b?: string): boolean {
  const left = normalizeVehicleKey(a);
  const right = normalizeVehicleKey(b);
  return Boolean(left && right && left === right);
}

/** Exact plate wins; without a plate, require exact customer and model to avoid mixing vehicles. */
export function matchesObdVehicle(record: ObdScanRecord | PendingSyncItem, identity: ObdVehicleIdentity): boolean {
  const queryPlate = normalizeVehicleKey(identity.licensePlate);
  const recordPlate = normalizeVehicleKey(record.licensePlate);
  if (queryPlate) return Boolean(recordPlate && queryPlate === recordPlate);

  if (identity.customerId && 'customerId' in record && record.customerId) {
    return identity.customerId === record.customerId && sameModel(record.bikeModel, identity.bikeModel);
  }
  const queryName = normalizeVehicleKey(identity.customerName);
  const recordName = normalizeVehicleKey(record.customerName);
  return Boolean(queryName && recordName && queryName === recordName && sameModel(record.bikeModel, identity.bikeModel));
}

export function matchingRepairHistory(items: PendingSyncItem[], identity: ObdVehicleIdentity, limit = 5): PendingSyncItem[] {
  return items
    .filter((item) => (item.type === 'repair_note' || item.type === 'invoice') && matchesObdVehicle(item, identity))
    .sort((a, b) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || ''))
    .slice(0, Math.max(1, Math.min(10, limit)));
}

function mergeDtcRecords(scans: ObdScanRecord[]): ObdDtcRecord[] {
  const states = new Map<string, ObdDtcRecord>();
  const severityRank = { info: 0, warning: 1, urgent: 2 } as const;
  for (const scan of scans) {
    const results = [scan.snapshot.stored, scan.snapshot.pending, scan.snapshot.permanent];
    for (const result of results) {
      for (const code of result.codes || []) {
        const prior = states.get(code.code);
        if (!prior || severityRank[code.severity] > severityRank[prior.severity]) states.set(code.code, code);
      }
    }
  }
  return [...states.values()].sort((a, b) => a.code.localeCompare(b.code));
}

function priceHint(id: string, note: string): ObdPriceHint | null {
  const item = LABOR_CATALOG.find((labor) => labor.id === id);
  if (!item) return null;
  return { laborName: item.name, price: item.shopPrice, source: 'labor_catalog', note };
}

/** Local, explainable assessment: DTCs are leads for inspection, not a parts order or a repair diagnosis. */
export function assessObdScan(scan: ObdScanRecord, previousScans: ObdScanRecord[] = []): ObdAssessment {
  const currentCodes = mergeDtcRecords([scan]);
  const previousCodes = new Set(mergeDtcRecords(previousScans).map((code) => code.code));
  const repeatedCodes = currentCodes.filter((code) => previousCodes.has(code.code)).map((code) => code.code);
  const hasEngineCode = currentCodes.some((code) => code.system === 'powertrain');
  const hasElectricalNetworkCode = currentCodes.some((code) => code.system !== 'powertrain');
  const laborHints: ObdPriceHint[] = [];

  if (currentCodes.length > 0) {
    if (hasEngineCode) {
      const hint = priceHint('labor-check-engine', 'ราคาอ้างอิงจากตารางร้านสำหรับตรวจเช็คเครื่องยนต์; ยังไม่ใช่ราคาซ่อมหรืออะไหล่');
      if (hint) laborHints.push(hint);
    }
    if (hasElectricalNetworkCode || !hasEngineCode) {
      const hint = priceHint('labor-electrical', 'ราคาอ้างอิงจากตารางร้านสำหรับตรวจระบบไฟ; ยังไม่ใช่ราคาซ่อมหรืออะไหล่');
      if (hint && !laborHints.some((item) => item.laborName === hint.laborName)) laborHints.push(hint);
    }
  }

  const summary = currentCodes.length === 0
    ? 'ผลสแกนไม่พบ DTC ที่อ่านได้ในโหมดที่รองรับ แต่ไม่ได้ยืนยันว่ารถไม่มีปัญหา; หากยังมีอาการให้ตรวจอาการจริงและระบบที่เกี่ยวข้องต่อ'
    : `พบรหัส ${currentCodes.length} รายการ${repeatedCodes.length ? ` และพบซ้ำจากการสแกนก่อน ${repeatedCodes.join(', ')}` : ''}; ใช้เป็นแนวทางตรวจต่อ ไม่ใช่ข้อสรุปว่าอะไหล่ชิ้นใดเสีย`;

  return {
    codes: currentCodes,
    repeatedCodes,
    summary,
    laborHints,
    partsEstimate: null,
    safetyNote: 'รหัส DTC บอกวงจร/เงื่อนไขที่ ECU ตรวจพบ ไม่ได้ยืนยันว่าอะไหล่เสีย; อย่าสั่งหรือเปลี่ยนอะไหล่จากรหัสอย่างเดียว และตรวจคู่มือเฉพาะรุ่นก่อนซ่อม',
  };
}
