import { BleClient, type BleService } from '@capacitor-community/bluetooth-le';
import { Capacitor } from '@capacitor/core';
import { Device } from '@capacitor/device';
import { parseDtcResponse } from './dtc';
import type { ObdDtcSnapshot, ObdReadStatus } from '../../types/obd';

export const OBD_BLE_OPTIONAL_SERVICES = [
  '6e400001-b5a3-f393-e0a9-e50e24dcca9e', // Nordic UART Service
  '0000ffe0-0000-1000-8000-00805f9b34fb', // common BLE serial bridge
  '0000fff0-0000-1000-8000-00805f9b34fb', // common BLE serial bridge
  '0000ff00-0000-1000-8000-00805f9b34fb', // vendor UART profile used by some ELM-compatible adapters
  '0000ffb0-0000-1000-8000-00805f9b34fb', // vendor UART profile used by some ELM-compatible adapters
];

const NUS_SERVICE = OBD_BLE_OPTIONAL_SERVICES[0];
const NUS_TX = '6e400002-b5a3-f393-e0a9-e50e24dcca9e';
const NUS_RX = '6e400003-b5a3-f393-e0a9-e50e24dcca9e';
const FFE0_SERVICE = OBD_BLE_OPTIONAL_SERVICES[1];
const FFE1_CHAR = '0000ffe1-0000-1000-8000-00805f9b34fb';
const FFF0_SERVICE = OBD_BLE_OPTIONAL_SERVICES[2];

export interface ElmGattProfile {
  service: string;
  writeCharacteristic: string;
  notifyCharacteristic: string;
  writeWithoutResponse: boolean;
}

function normalizedUuid(uuid: string): string {
  return String(uuid || '').toLowerCase();
}

/** Select a serial-style GATT characteristic pair; this does not claim support for proprietary profiles. */
export function selectElmGattProfile(services: BleService[]): ElmGattProfile | null {
  const ordered = [...services].sort((a, b) => {
    const rank = (uuid: string) => {
      const id = normalizedUuid(uuid);
      if (id === NUS_SERVICE) return 0;
      if (id === FFE0_SERVICE) return 1;
      if (id === FFF0_SERVICE) return 2;
      return 3;
    };
    return rank(a.uuid) - rank(b.uuid);
  });

  for (const service of ordered) {
    const chars = service.characteristics;
    const writeChars = chars.filter((char) => char.properties.write || char.properties.writeWithoutResponse);
    const notifyChars = chars.filter((char) => char.properties.notify || char.properties.indicate);
    if (!writeChars.length || !notifyChars.length) continue;

    const normalizedService = normalizedUuid(service.uuid);
    let preferredWrite = writeChars.find((char) => normalizedService === NUS_SERVICE && normalizedUuid(char.uuid) === NUS_TX)
      || writeChars.find((char) => normalizedService === FFE0_SERVICE && normalizedUuid(char.uuid) === FFE1_CHAR)
      || writeChars.find((char) => normalizedService === FFF0_SERVICE && /0000fff1-/.test(normalizedUuid(char.uuid)))
      || writeChars[0];
    let preferredNotify = notifyChars.find((char) => normalizedService === NUS_SERVICE && normalizedUuid(char.uuid) === NUS_RX)
      || notifyChars.find((char) => normalizedService === FFE0_SERVICE && normalizedUuid(char.uuid) === FFE1_CHAR)
      || notifyChars.find((char) => normalizedService === FFF0_SERVICE && /0000fff2-/.test(normalizedUuid(char.uuid)))
      || notifyChars[0];

    // Prefer a single bidirectional UART characteristic if a vendor profile exposes one.
    const bidirectional = chars.find((char) =>
      (char.properties.write || char.properties.writeWithoutResponse) &&
      (char.properties.notify || char.properties.indicate),
    );
    if (bidirectional && normalizedService !== NUS_SERVICE) {
      preferredWrite = bidirectional;
      preferredNotify = bidirectional;
    }

    return {
      service: service.uuid,
      writeCharacteristic: preferredWrite.uuid,
      notifyCharacteristic: preferredNotify.uuid,
      writeWithoutResponse: !preferredWrite.properties.write && preferredWrite.properties.writeWithoutResponse,
    };
  }
  return null;
}

export interface BleDeviceInfo {
  deviceId: string;
  name?: string;
}

export interface ObdTransportEvents {
  onData: (data: string) => void;
  onDisconnect: (reason?: string) => void;
}

export interface ObdTransport {
  connect(events: ObdTransportEvents): Promise<BleDeviceInfo>;
  write(text: string): Promise<void>;
  disconnect(): Promise<void>;
}

interface ShellObdEvent {
  type?: string;
  message?: string;
  data?: string;
  name?: string;
  address?: string;
}

function parseShellEvent(input: string): ShellObdEvent | null {
  try {
    const parsed = JSON.parse(input);
    return parsed && typeof parsed === 'object' ? parsed as ShellObdEvent : null;
  } catch {
    return null;
  }
}

class AndroidShellObdTransport implements ObdTransport {
  private events: ObdTransportEvents | null = null;
  private connected: ((device: BleDeviceInfo) => void) | null = null;
  private failed: ((error: Error) => void) | null = null;
  private connectTimer: ReturnType<typeof setTimeout> | null = null;
  private priorHandler: ((payload: string) => void) | undefined;
  private listener: ((payload: string) => void) | null = null;

  async connect(events: ObdTransportEvents): Promise<BleDeviceInfo> {
    const shell = typeof window === 'undefined' ? undefined : window.MotorBoyShell;
    if (!shell?.obdConnect) {
      throw new Error('Android shell รุ่นนี้ยังไม่มีสะพาน BLE OBD-II; ให้อัปเดตแอปหรือเปิด MotorBoy ใน Chrome ที่รองรับ BLE');
    }
    const eventBridge = window.MotorBoyShellBridge || (window.MotorBoyShellBridge = {});
    this.events = events;
    this.priorHandler = eventBridge.onObdEvent;
    this.listener = (payload: string) => {
      this.priorHandler?.(payload);
      const event = parseShellEvent(payload);
      if (!event) return;
      if (event.type === 'connected') {
        this.connected?.({ deviceId: event.address || 'android-shell-obd', name: event.name });
      } else if (event.type === 'data' && typeof event.data === 'string') {
        this.events?.onData(event.data);
      } else if (event.type === 'disconnected') {
        this.events?.onDisconnect(event.message || 'อะแดปเตอร์ตัดการเชื่อมต่อ');
      } else if (event.type === 'error') {
        this.failed?.(new Error(event.message || 'เชื่อมต่ออะแดปเตอร์ BLE ไม่สำเร็จ'));
      }
    };
    window.MotorBoyShellBridge.onObdEvent = this.listener;

    return new Promise<BleDeviceInfo>((resolve, reject) => {
      this.connected = resolve;
      this.failed = reject;
      this.connectTimer = setTimeout(() => reject(new Error('หมดเวลารอเลือก/เชื่อมต่ออะแดปเตอร์ BLE')), 45_000);
      try {
        const started = shell.obdConnect?.();
        if (started === false) reject(new Error('แอป Android ปฏิเสธการเริ่มสแกน BLE'));
      } catch (error) {
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    }).finally(() => {
      if (this.connectTimer) clearTimeout(this.connectTimer);
      this.connectTimer = null;
      this.connected = null;
      this.failed = null;
    });
  }

  async write(text: string): Promise<void> {
    const writer = typeof window === 'undefined' ? undefined : window.MotorBoyShell?.obdWrite;
    if (!writer || writer(text) === false) throw new Error('ส่งคำสั่งไปยังอะแดปเตอร์ไม่ได้');
  }

  async disconnect(): Promise<void> {
    try {
      window.MotorBoyShell?.obdDisconnect?.();
    } finally {
      if (this.connectTimer) clearTimeout(this.connectTimer);
      this.connectTimer = null;
      if (window.MotorBoyShellBridge && this.listener && window.MotorBoyShellBridge.onObdEvent === this.listener) {
        window.MotorBoyShellBridge.onObdEvent = this.priorHandler;
      }
      this.listener = null;
      this.events = null;
    }
  }
}

class BleClientObdTransport implements ObdTransport {
  private device: BleDeviceInfo | null = null;
  private profile: ElmGattProfile | null = null;
  private events: ObdTransportEvents | null = null;
  private notificationsStarted = false;

  async connect(events: ObdTransportEvents): Promise<BleDeviceInfo> {
    this.events = events;
    if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
      // The existing app intentionally does not request location. BLE scanning without location is
      // privacy-preserving on Android 12+; older Android requires a location permission to scan.
      const info = await Device.getInfo();
      if (!info.androidSDKVersion || info.androidSDKVersion < 31) {
        throw new Error('สแกน BLE โดยไม่ขอตำแหน่งได้ตั้งแต่ Android 12 (API 31) ขึ้นไป; แอปรุ่นนี้จะไม่ขอสิทธิ์ตำแหน่ง');
      }
    }

    await BleClient.initialize({ androidNeverForLocation: true });
    const device = await BleClient.requestDevice({ optionalServices: OBD_BLE_OPTIONAL_SERVICES });
    this.device = { deviceId: device.deviceId, name: device.name };

    try {
      await BleClient.connect(device.deviceId, () => this.events?.onDisconnect('อะแดปเตอร์ BLE ตัดการเชื่อมต่อ'));
      const discovered = await BleClient.getServices(device.deviceId);
      const profile = selectElmGattProfile(discovered);
      if (!profile) {
        throw new Error('พบอะแดปเตอร์ แต่ไม่พบ BLE UART characteristic ที่รองรับ (NUS/FFE0/FFF0 หรือ UART ที่มีทั้ง write และ notify)');
      }
      this.profile = profile;
      await BleClient.startNotifications(
        device.deviceId,
        profile.service,
        profile.notifyCharacteristic,
        (value) => {
          if (!value) return;
          this.events?.onData(new TextDecoder().decode(value));
        },
      );
      this.notificationsStarted = true;
      return this.device;
    } catch (error) {
      await this.disconnect().catch(() => {});
      throw error;
    }
  }

  async write(text: string): Promise<void> {
    if (!this.device || !this.profile) throw new Error('ยังไม่ได้เชื่อมต่ออะแดปเตอร์');
    const bytes = new TextEncoder().encode(text);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (this.profile.writeWithoutResponse) {
      await BleClient.writeWithoutResponse(this.device.deviceId, this.profile.service, this.profile.writeCharacteristic, view);
    } else {
      await BleClient.write(this.device.deviceId, this.profile.service, this.profile.writeCharacteristic, view);
    }
  }

  async disconnect(): Promise<void> {
    const device = this.device;
    const profile = this.profile;
    this.device = null;
    this.profile = null;
    this.events = null;
    if (!device) return;
    if (this.notificationsStarted && profile) {
      await BleClient.stopNotifications(device.deviceId, profile.service, profile.notifyCharacteristic).catch(() => {});
    }
    this.notificationsStarted = false;
    await BleClient.disconnect(device.deviceId).catch(() => {});
  }
}

interface PendingCommand {
  command: string;
  buffer: string;
  timer: ReturnType<typeof setTimeout>;
  resolve: (text: string) => void;
  reject: (error: Error) => void;
}

export interface ObdSessionConnection {
  adapterName: string;
  protocol: string;
}

export interface ObdReadProgress {
  mode: 'stored' | 'pending' | 'permanent';
  status: ObdReadStatus;
}

/** ELM327-style ASCII session over BLE UART; no vehicle command is sent until the user starts a scan. */
export class ObdBleSession {
  private readonly transport: ObdTransport;
  private pendingCommand: PendingCommand | null = null;
  private connected = false;
  private connecting = false;
  private lifecycleVersion = 0;
  private adapterName = 'BLE OBD adapter';
  private protocol = '';

  constructor(transport?: ObdTransport) {
    this.transport = transport || (typeof window !== 'undefined' && window.MotorBoyShell?.obdConnect
      ? new AndroidShellObdTransport()
      : new BleClientObdTransport());
  }

  async connect(): Promise<ObdSessionConnection> {
    if (this.connecting || this.connected) throw new Error('อะแดปเตอร์กำลังเชื่อมต่อหรือเชื่อมต่ออยู่แล้ว');
    this.connecting = true;
    const lifecycleVersion = ++this.lifecycleVersion;
    try {
      const device = await this.transport.connect({
        onData: (data) => this.receive(data),
        onDisconnect: (reason) => {
          this.connected = false;
          this.rejectPending(new Error(reason || 'อะแดปเตอร์ตัดการเชื่อมต่อ'));
        },
      });
      if (lifecycleVersion !== this.lifecycleVersion) {
        await this.transport.disconnect().catch(() => {});
        throw new Error('ยกเลิกการเชื่อมต่ออะแดปเตอร์แล้ว');
      }
      this.adapterName = device.name?.trim() || 'BLE OBD adapter';
      this.connected = true;

      // Standard ELM setup. Do not reset or clear the vehicle ECU here.
      await this.command('ATZ', 9_000);
      await this.command('ATE0');
      await this.command('ATL0');
      await this.command('ATH0');
      await this.command('ATSP0');
      const protocolResponse = await this.command('ATDPN', 4_000).catch(() => '');
      this.protocol = protocolResponse.replace(/[\r\n>\s]/g, '').slice(0, 12);
      return { adapterName: this.adapterName, protocol: this.protocol };
    } catch (error) {
      if (lifecycleVersion === this.lifecycleVersion) {
        this.connected = false;
        this.rejectPending(error instanceof Error ? error : new Error(String(error)));
        await this.transport.disconnect().catch(() => {});
      }
      throw error;
    } finally {
      if (lifecycleVersion === this.lifecycleVersion) this.connecting = false;
    }
  }

  async readDtcSnapshot(onProgress?: (progress: ObdReadProgress) => void): Promise<ObdDtcSnapshot> {
    this.assertConnected();
    const support = await this.command('0100', 15_000);
    if (!/41\s*00|4100/i.test(support)) {
      throw new Error('ECU ไม่ตอบ Mode 01 แบบ OBD-II มาตรฐาน; รถ/ECU อาจต้องใช้อะแดปเตอร์หรือโปรโตคอลเฉพาะรุ่น (ยังไม่บันทึกว่าไม่มีรหัส)');
    }

    const stored = await this.readMode('03', 0x03, 'stored', onProgress);
    const pending = await this.readMode('07', 0x07, 'pending', onProgress);
    const permanent = await this.readMode('0A', 0x0a, 'permanent', onProgress);
    return { stored, pending, permanent };
  }

  /** Mode 04 is guarded by the UI: call only after the pre-clear scan is saved and user confirms. */
  async clearDtcCodes(confirmation: { userConfirmed: boolean; preClearScanSaved: boolean }): Promise<{ success: boolean; message: string; after?: ObdDtcSnapshot }> {
    this.assertConnected();
    if (!confirmation.userConfirmed) throw new Error('ต้องยืนยันการลบรหัสก่อน');
    if (!confirmation.preClearScanSaved) throw new Error('ต้องบันทึกผลสแกนก่อนลบรหัส');
    const response = await this.command('04', 8_000);
    if (!/\b44\b/i.test(response.replace(/[\r\n>]/g, ' '))) {
      return { success: false, message: 'ECU ไม่ยืนยันคำสั่งลบรหัส; ไม่มีการยืนยันว่าลบสำเร็จ' };
    }
    try {
      const after = await this.readDtcSnapshot();
      return { success: true, message: 'ECU ตอบรับคำสั่งลบรหัสแล้ว; ตรวจผลหลังลบจาก DTC ที่อ่านซ้ำ', after };
    } catch (error) {
      return {
        success: true,
        message: `ECU ตอบรับคำสั่งลบรหัสแล้ว แต่สแกนยืนยันหลังลบไม่สำเร็จ: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
  }

  async disconnect(): Promise<void> {
    this.lifecycleVersion++;
    this.connecting = false;
    this.connected = false;
    this.rejectPending(new Error('ตัดการเชื่อมต่อแล้ว'));
    await this.transport.disconnect();
  }

  private async readMode(
    command: string,
    service: 0x03 | 0x07 | 0x0a,
    state: 'stored' | 'pending' | 'permanent',
    onProgress?: (progress: ObdReadProgress) => void,
  ) {
    const raw = await this.command(command, 10_000);
    const result = parseDtcResponse(raw, service, state);
    onProgress?.({ mode: state, status: result.status });
    return result;
  }

  private async command(command: string, timeoutMs = 5_000): Promise<string> {
    this.assertConnected();
    if (this.pendingCommand) throw new Error('มีคำสั่ง OBD ค้างอยู่ กรุณารอให้คำสั่งก่อนหน้าจบ');
    return new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pendingCommand?.command !== command) return;
        this.pendingCommand = null;
        reject(new Error(`อะแดปเตอร์ไม่ตอบคำสั่ง ${command} ภายในเวลาที่กำหนด`));
      }, timeoutMs);
      this.pendingCommand = { command, buffer: '', timer, resolve, reject };
      void this.transport.write(`${command}\r`).catch((error) => {
        if (this.pendingCommand?.command === command) {
          clearTimeout(timer);
          this.pendingCommand = null;
          reject(error instanceof Error ? error : new Error(String(error)));
        }
      });
    });
  }

  private receive(data: string): void {
    const pending = this.pendingCommand;
    if (!pending) return;
    pending.buffer += data;
    if (!pending.buffer.includes('>')) return;
    clearTimeout(pending.timer);
    this.pendingCommand = null;
    pending.resolve(pending.buffer);
  }

  private rejectPending(error: Error): void {
    const pending = this.pendingCommand;
    if (!pending) return;
    clearTimeout(pending.timer);
    this.pendingCommand = null;
    pending.reject(error);
  }

  private assertConnected(): void {
    if (!this.connected) throw new Error('ยังไม่ได้เชื่อมต่ออะแดปเตอร์ OBD-II');
  }
}

export function createObdBleSession(): ObdBleSession {
  return new ObdBleSession();
}
