import assert from 'node:assert/strict';
import { parseDtcResponse, decodeDtcCode } from '../src/services/obd2/dtc';
import { assessObdScan, matchesObdVehicle, matchingRepairHistory } from '../src/services/obd2/assessment';
import type { ObdDtcSnapshot, ObdScanRecord } from '../src/types/obd';
import type { PendingSyncItem } from '../src/types/job';
import { deleteObdScan, getObdScan, getObdScanClearBlockReason, isObdScanClearable, listObdScans, saveObdScan } from '../src/services/obd2/scanStore';
import { listArchivedRepairHistory } from '../src/services/obd2/repairHistory';

function snapshot(stored: string[] = [], pending: string[] = [], permanent: string[] = []): ObdDtcSnapshot {
  const make = (codes: string[], state: 'stored' | 'pending' | 'permanent') => ({
    status: 'ok' as const,
    codes: codes.map((code) => decodeDtcCode(code, state)!).filter(Boolean),
  });
  return {
    stored: make(stored, 'stored'),
    pending: make(pending, 'pending'),
    permanent: make(permanent, 'permanent'),
  };
}

const stored = parseDtcResponse('43 01 33 00 00 00', 0x03, 'stored');
assert.equal(stored.status, 'ok');
assert.deepEqual(stored.codes.map((code) => code.code), ['P0133']);
assert.equal(stored.codes[0].title, 'การตอบสนองเซนเซอร์ O₂ ช้า');
assert.equal(stored.codes[0].genericDefinition, true);

const canHeader = parseDtcResponse('7E8 03 43 01 33 00 00\r\n>', 0x03, 'stored');
assert.deepEqual(canHeader.codes.map((code) => code.code), ['P0133']);

const multipleSystems = parseDtcResponse('43 03 00 C1 00 00 00', 0x03, 'stored');
assert.deepEqual(multipleSystems.codes.map((code) => code.code), ['P0300', 'U0100']);
assert.equal(multipleSystems.codes[0].severity, 'urgent');
assert.equal(multipleSystems.codes[1].system, 'network');

const pending = parseDtcResponse('47 01 33 00 00', 0x07, 'pending');
assert.equal(pending.codes[0].state, 'pending');
const permanent = parseDtcResponse('4A 01 33 00 00', 0x0a, 'permanent');
assert.equal(permanent.codes[0].state, 'permanent');
assert.equal(parseDtcResponse('NO DATA', 0x0a, 'permanent').status, 'no_data');
assert.equal(parseDtcResponse('7F 0A 11', 0x0a, 'permanent').status, 'unsupported');
assert.equal(parseDtcResponse('CAN ERROR', 0x03, 'stored').status, 'error');
assert.equal(parseDtcResponse('4100BE3FA813', 0x03, 'stored').status, 'unsupported');

const unknown = decodeDtcCode('P1234', 'stored');
assert.ok(unknown);
assert.equal(unknown.genericDefinition, false);
assert.match(unknown.description, /ขึ้นกับยี่ห้อ\/รุ่น/);
assert.equal(decodeDtcCode('P9999', 'stored'), null, 'invalid DTC digit range should be rejected');

const oldScan: ObdScanRecord = {
  id: 'scan-old',
  createdAt: '2026-10-01T10:00:00.000Z',
  customerId: 'c1',
  customerName: 'สมชาย',
  licensePlate: 'กข-1234',
  bikeModel: 'Honda Wave 110i',
  snapshot: snapshot(['P0133']),
};
const currentScan: ObdScanRecord = {
  id: 'scan-new',
  createdAt: '2026-11-01T10:00:00.000Z',
  customerId: 'c1',
  customerName: 'สมชาย',
  licensePlate: 'กข 1234',
  bikeModel: 'Honda Wave 110i',
  snapshot: snapshot([], ['P0133']),
};
const assessment = assessObdScan(currentScan, [oldScan]);
assert.deepEqual(assessment.repeatedCodes, ['P0133']);
assert.match(assessment.summary, /พบซ้ำ/);
assert.equal(assessment.partsEstimate, null, 'DTC must not turn directly into an invented parts quote');
assert.ok(assessment.laborHints.some((hint) => hint.price === 100));
assert.match(assessment.safetyNote, /อย่าสั่งหรือเปลี่ยนอะไหล่จากรหัสอย่างเดียว/);

assert.equal(matchesObdVehicle(oldScan, { licensePlate: 'กข 1234', bikeModel: 'Other' }), true,
  'an exact plate match wins even if the display model was edited');
assert.equal(matchesObdVehicle(oldScan, { licensePlate: 'กข 9999', customerName: 'สมชาย', bikeModel: 'Honda Wave 110i' }), false,
  'a different plate must not be mixed by customer name');
assert.equal(matchesObdVehicle(oldScan, { customerId: 'c1', customerName: 'สมชาย', bikeModel: 'Honda Wave 110i' }), true);
assert.equal(matchesObdVehicle(oldScan, { customerName: 'สมชาย', bikeModel: 'Honda Click 160' }), false,
  'without a plate, customer and exact model are both required');

const repairs: PendingSyncItem[] = [
  { id: 'wrong-plate', type: 'repair_note', title: 'old', customerId: 'c1', customerName: 'สมชาย', licensePlate: 'กข 9999', bikeModel: 'Honda Wave 110i', details: 'other bike', createdAt: '2026-11-02T00:00:00.000Z', status: 'synced' },
  { id: 'right-plate', type: 'repair_note', title: 'spark plug', customerName: 'someone else', licensePlate: 'กข 1234', bikeModel: 'Honda Wave 110i', details: 'เปลี่ยนหัวเทียน', createdAt: '2026-10-02T00:00:00.000Z', status: 'synced' },
  { id: 'invoice', type: 'invoice', title: 'invoice', customerName: 'สมชาย', licensePlate: 'กข1234', bikeModel: 'Honda Wave 110i', details: 'paid', createdAt: '2026-10-04T00:00:00.000Z', status: 'synced' },
];
assert.deepEqual(matchingRepairHistory(repairs, { licensePlate: 'กข-1234', customerName: 'สมชาย', bikeModel: 'Honda Wave 110i' }).map((item) => item.id), ['invoice', 'right-plate']);

const { ObdBleSession, selectElmGattProfile } = await import('../src/services/obd2/transport');
const profile = selectElmGattProfile([
  {
    uuid: '6e400001-b5a3-f393-e0a9-e50e24dcca9e',
    characteristics: [
      { uuid: '6e400002-b5a3-f393-e0a9-e50e24dcca9e', properties: { write: false, writeWithoutResponse: true, notify: false, indicate: false } },
      { uuid: '6e400003-b5a3-f393-e0a9-e50e24dcca9e', properties: { write: false, writeWithoutResponse: false, notify: true, indicate: false } },
    ],
  },
] as any);
assert.equal(profile?.writeCharacteristic, '6e400002-b5a3-f393-e0a9-e50e24dcca9e');
assert.equal(profile?.notifyCharacteristic, '6e400003-b5a3-f393-e0a9-e50e24dcca9e');
assert.equal(profile?.writeWithoutResponse, true);
assert.equal(selectElmGattProfile([{ uuid: 'no-uart', characteristics: [] }] as any), null);

class FakeObdTransport {
  writes: string[] = [];
  cleared = false;
  events: { onData: (data: string) => void; onDisconnect: (reason?: string) => void } | null = null;
  async connect(events: NonNullable<FakeObdTransport['events']>) {
    this.events = events;
    return { deviceId: 'fake-obd', name: 'Test BLE OBD' };
  }
  async write(text: string) {
    this.writes.push(text);
    const command = text.trim().toUpperCase();
    if (command === '04') this.cleared = true;
    const responses: Record<string, string> = {
      ATZ: 'ELM327 v1.5\\r>', ATE0: 'OK>', ATL0: 'OK>', ATH0: 'OK>', ATSP0: 'OK>', ATDPN: 'A6>',
      '0100': '41 00 BE 3F A8 13>',
      '03': this.cleared ? '43 00 00>' : '43 01 33 00 00>',
      '07': 'NO DATA>',
      '0A': this.cleared ? '4A 00 00>' : '4A 01 33>',
      '04': '44>',
    };
    queueMicrotask(() => this.events?.onData(responses[command] || '?\\r>'));
  }
  async disconnect() {}
}
const fakeTransport = new FakeObdTransport();
const session = new ObdBleSession(fakeTransport as any);
assert.deepEqual(await session.connect(), { adapterName: 'Test BLE OBD', protocol: 'A6' });
const progress: string[] = [];
const firstSnapshot = await session.readDtcSnapshot((step) => progress.push(`${step.mode}:${step.status}`));
assert.deepEqual(firstSnapshot.stored.codes.map((code) => code.code), ['P0133']);
assert.equal(firstSnapshot.pending.status, 'no_data');
assert.deepEqual(progress, ['stored:ok', 'pending:no_data', 'permanent:ok']);
await assert.rejects(session.clearDtcCodes({ userConfirmed: false, preClearScanSaved: true }), /ยืนยัน/);
await assert.rejects(session.clearDtcCodes({ userConfirmed: true, preClearScanSaved: false }), /บันทึกผลสแกน/);
assert.equal(fakeTransport.writes.filter((write) => write.trim() === '04').length, 0, 'clear command must not run until both guards pass');
const cleared = await session.clearDtcCodes({ userConfirmed: true, preClearScanSaved: true });
assert.equal(cleared.success, true);
assert.equal(cleared.after?.stored.codes.length, 0);
assert.equal(cleared.after?.permanent.codes.length, 0);
assert.equal(fakeTransport.writes.filter((write) => write.trim() === '04').length, 1);
await session.disconnect();

let releaseConnection: ((device: { deviceId: string; name: string }) => void) | null = null;
let cancelledTransportDisconnects = 0;
const cancelledTransport = {
  connect: () => new Promise<{ deviceId: string; name: string }>((resolve) => { releaseConnection = resolve; }),
  write: async () => { throw new Error('cancelled connection must not write'); },
  disconnect: async () => { cancelledTransportDisconnects++; },
};
const cancelledSession = new ObdBleSession(cancelledTransport as any);
const connectionAttempt = cancelledSession.connect();
await Promise.resolve();
await cancelledSession.disconnect();
releaseConnection?.({ deviceId: 'late-device', name: 'Late BLE device' });
await assert.rejects(connectionAttempt, /ยกเลิก/);
assert.equal(cancelledTransportDisconnects, 2, 'late BLE connection is closed even after the UI cancels');

const scanRecords = new Map<string, ObdScanRecord>();
const fakeScanDatabase = {
  obdScans: {
    toArray: async () => [...scanRecords.values()],
    get: async (id: string) => scanRecords.get(id),
    put: async (record: ObdScanRecord) => { scanRecords.set(record.id, record); return record.id; },
    delete: async (id: string) => { scanRecords.delete(id); },
  },
};
const olderScan: ObdScanRecord = {
  id: 'obd-local-older',
  createdAt: '2026-01-01T00:00:00.000Z',
  jobId: 'JOB-105',
  mileage: '48210',
  technicianName: 'ช่างบอย',
  snapshot: firstSnapshot,
};
const newerScan: ObdScanRecord = {
  id: 'obd-local-newer', createdAt: '2026-02-01T00:00:00.000Z', snapshot: firstSnapshot,
};
await saveObdScan(olderScan, fakeScanDatabase);
await saveObdScan(newerScan, fakeScanDatabase);
const loadedWorkshopScan = await getObdScan(olderScan.id, fakeScanDatabase);
assert.equal(loadedWorkshopScan?.id, olderScan.id);
assert.equal(loadedWorkshopScan?.jobId, 'JOB-105', 'repair-order context is retained in the local ECU report');
assert.equal(loadedWorkshopScan?.mileage, '48210', 'odometer reading is retained in the local ECU report');
assert.equal(loadedWorkshopScan?.technicianName, 'ช่างบอย', 'the assigned technician is retained in the local ECU report');
assert.deepEqual((await listObdScans(fakeScanDatabase)).map((record) => record.id), [newerScan.id, olderScan.id]);
assert.equal(await deleteObdScan(olderScan.id, fakeScanDatabase), true);
assert.equal(await deleteObdScan(olderScan.id, fakeScanDatabase), false);
const attemptedScan: ObdScanRecord = {
  ...newerScan,
  clearResult: {
    attemptedAt: '2026-02-01T00:05:00.000Z',
    success: false,
    message: 'ยังไม่มีผลยืนยัน; สแกนใหม่ก่อนส่งคำสั่งลบซ้ำ',
    reason: 'ตรวจและซ่อมสายเซนเซอร์แล้ว',
  },
};
await saveObdScan(attemptedScan, fakeScanDatabase);
const reloadedAfterClearAttempt = (await listObdScans(fakeScanDatabase)).find((record) => record.id === newerScan.id);
assert.ok(reloadedAfterClearAttempt, 'the saved clear-attempt marker survives loading reports again');
assert.equal(reloadedAfterClearAttempt.clearResult?.reason, 'ตรวจและซ่อมสายเซนเซอร์แล้ว', 'the technician repair reason is retained in the local clear log');
assert.equal(isObdScanClearable(reloadedAfterClearAttempt), false, 'a reloaded report with a prior clear attempt cannot be cleared again');
assert.match(getObdScanClearBlockReason(reloadedAfterClearAttempt) || '', /ประวัติการส่งคำสั่งลบ/);
assert.equal(isObdScanClearable({ ...newerScan, snapshot: snapshot() }), false, 'a no-DTC report cannot authorize Mode 04');
await assert.rejects(listObdScans(null), /ฐานข้อมูล OBD-II ในเครื่องไม่พร้อม/);
let archivedIndex = '';
let archivedTypes: Array<'repair_note' | 'invoice'> = [];
const archivedRepair = { id: 'archived-note', type: 'repair_note', title: 'older repair', customerName: 'สมชาย', bikeModel: 'Honda Wave 110i', details: 'inspection', createdAt: '2025-01-01T00:00:00.000Z', status: 'synced' } as PendingSyncItem;
const archivedHistoryDb = {
  isOpen: () => false,
  open: async () => undefined,
  archivedJobs: {
    where: (index: string) => {
      archivedIndex = index;
      return {
        anyOf: (types: Array<'repair_note' | 'invoice'>) => {
          archivedTypes = types;
          return { toArray: async () => [archivedRepair] };
        },
      };
    },
  },
};
assert.deepEqual(await listArchivedRepairHistory(archivedHistoryDb), [archivedRepair]);
assert.equal(archivedIndex, 'type');
assert.deepEqual(archivedTypes, ['repair_note', 'invoice']);

console.log('OBD-II parser, BLE profile, local report CRUD, archived repair-history lookup, clear-attempt reload guard, guarded ELM clear, connection cancellation, conservative pricing, and exact vehicle-history tests passed');
