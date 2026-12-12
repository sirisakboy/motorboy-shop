export const MASCOT_WARDROBE_STORAGE_KEY = 'motorboy:mascot-wardrobe:v1';
export const MASCOT_WARDROBE_TIME_ZONE = 'Asia/Bangkok';

export type MascotWardrobeCategory = 'daily' | 'special';
export type MascotWardrobeReview = 'candidate' | 'needs-review';
export type MascotWardrobeVersion = 'v1' | 'v2';

export interface MascotWardrobeLook {
  id: string;
  label: string;
  category: MascotWardrobeCategory;
  mascotVersion: MascotWardrobeVersion;
  description: string;
  review: MascotWardrobeReview;
  reviewNote?: string;
}

/**
 * Static, bundled wardrobe catalog. Daily preview rotation stays within the selected mascotVersion.
 * Event looks 08–10 are manual preview candidates until a verified local calendar is approved.
 */
export const MASCOT_WARDROBE_CATALOG = [
  { id: '01-shorts-daywear', label: 'ขาสั้นวันสบาย', category: 'daily', mascotVersion: 'v1', description: 'เสื้อ RCMB แขนสั้น กางเกง cargo คลุมเข่า และรองเท้าหุ้มส้น', review: 'candidate' },
  { id: '02-racing-team-v2', label: 'RCMB Racing Team · v2', category: 'daily', mascotVersion: 'v2', description: 'เสื้อทีมช่างแขนสั้นดำแดง กางเกง cargo คลุมเข่า และรองเท้าหุ้มข้อ', review: 'candidate' },
  { id: '03-removable-ink-sleeve', label: 'ปลอกแขนลายพิมพ์', category: 'daily', mascotVersion: 'v1', description: 'เสื้อ RCMB สีดำ ยีนส์ และปลอกแขนลายแบบถอดได้', review: 'needs-review', reviewNote: 'ภาพที่สร้างออกมาดูลายบนผิวคล้ายรอยสักถาวร — ยังไม่อนุมัติใช้งาน' },
  { id: '04-tank-top-summer', label: 'เสื้อกล้ามวันอากาศร้อน', category: 'daily', mascotVersion: 'v1', description: 'เสื้อกล้ามสุภาพ cargo shorts และรองเท้าหุ้มส้น', review: 'candidate' },
  { id: '05-afterparty', label: 'โอเวอร์เชิ้ตหลังเลิกงาน', category: 'daily', mascotVersion: 'v1', description: 'เสื้อ plaid คลุมเสื้อ RCMB ยีนส์ดำ และรองเท้าสีเข้ม', review: 'candidate' },
  { id: '06-jigo-urban-biker', label: 'เออร์เบินไบเกอร์', category: 'daily', mascotVersion: 'v1', description: 'แจ็กเก็ตเข้ม กางเกงป้องกัน และหมวกนิรภัย', review: 'needs-review', reviewNote: 'พื้นหลังลายตารางติดอยู่ในภาพ — เป็นภาพร่าง ไม่ใช่ไฟล์โปร่งใส' },
  { id: '07-track-racer', label: 'นักแข่งสนาม', category: 'daily', mascotVersion: 'v1', description: 'ชุดแข่งปิดสนามพร้อมอุปกรณ์ป้องกันและหมวกเต็มใบ', review: 'candidate' },
  { id: '08-thai-traditional', label: 'ผ้าไทย / ชุดไทยประยุกต์', category: 'special', mascotVersion: 'v1', description: 'ชุดไทยสุภาพ — วันใช้งานยังไม่กำหนด', review: 'needs-review', reviewNote: 'มีสัญลักษณ์บนอกคล้ายมงกุฎ — ยังไม่อนุมัติ และห้ามผูกกับวันใดจนกว่าจะยืนยัน' },
  { id: '09-festival-important-day', label: 'เทศกาล / วันสำคัญ', category: 'special', mascotVersion: 'v1', description: 'เสื้อลายดอก RCMB โทนเทศกาล — ยังไม่ผูกกับปฏิทินจริง', review: 'candidate' },
  { id: '10-mourning', label: 'ไว้ทุกข์', category: 'special', mascotVersion: 'v1', description: 'ชุดดำสุภาพ ใช้เฉพาะช่วงที่ยืนยันแล้ว', review: 'candidate' },
] as const satisfies readonly MascotWardrobeLook[];

export type MascotWardrobeId = (typeof MASCOT_WARDROBE_CATALOG)[number]['id'];

export const DAILY_MASCOT_WARDROBE_IDS = MASCOT_WARDROBE_CATALOG
  .filter((look) => look.category === 'daily')
  .map((look) => look.id) as MascotWardrobeId[];

export const SPECIAL_MASCOT_WARDROBE_IDS = MASCOT_WARDROBE_CATALOG
  .filter((look) => look.category === 'special')
  .map((look) => look.id) as MascotWardrobeId[];

export interface WardrobeState {
  version: 1;
  selectedLookId: MascotWardrobeId;
  manualLookId: MascotWardrobeId | null;
  locked: boolean;
  dailyRotationEnabled: boolean;
  rotationDate: string | null;
  lastAutoLookId: MascotWardrobeId | null;
}

export interface WardrobeStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface WardrobeResult {
  state: WardrobeState;
  selectedLookId: MascotWardrobeId;
  storageAvailable: boolean;
  persisted: boolean;
  message?: string;
}

const FIRST_LOOK = DAILY_MASCOT_WARDROBE_IDS[0];

export function createDefaultWardrobeState(): WardrobeState {
  return {
    version: 1,
    selectedLookId: FIRST_LOOK,
    manualLookId: FIRST_LOOK,
    locked: true,
    dailyRotationEnabled: false,
    rotationDate: null,
    lastAutoLookId: null,
  };
}

export function getLocalWardrobeStorage(): WardrobeStorage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function getBangkokDateKey(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: MASCOT_WARDROBE_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export function formatBangkokDate(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('th-TH-u-ca-buddhist', {
    timeZone: MASCOT_WARDROBE_TIME_ZONE,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date);
}

function isWardrobeId(value: unknown): value is MascotWardrobeId {
  return typeof value === 'string' && MASCOT_WARDROBE_CATALOG.some((look) => look.id === value);
}

function normalizeWardrobeId(value: unknown): MascotWardrobeId | null {
  if (isWardrobeId(value)) return value;
  // The previously previewed slot 02 was renamed to the user-approved Racing Team v2 look.
  if (value === '02-long-sleeve-pro') return '02-racing-team-v2';
  return null;
}

function parseState(value: string | null): WardrobeState | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as Partial<WardrobeState>;
    const selectedLookId = normalizeWardrobeId(parsed.selectedLookId);
    const manualLookId = parsed.manualLookId === null ? null : normalizeWardrobeId(parsed.manualLookId);
    const lastAutoLookId = parsed.lastAutoLookId === null ? null : normalizeWardrobeId(parsed.lastAutoLookId);
    if (
      parsed.version !== 1 ||
      !selectedLookId ||
      (parsed.manualLookId !== null && !manualLookId) ||
      typeof parsed.locked !== 'boolean' ||
      typeof parsed.dailyRotationEnabled !== 'boolean' ||
      (parsed.rotationDate !== null && typeof parsed.rotationDate !== 'string') ||
      (parsed.lastAutoLookId !== null && !lastAutoLookId) ||
      (parsed.dailyRotationEnabled === true && (parsed.locked === true || parsed.manualLookId !== null))
    ) return null;
    const state: WardrobeState = {
      version: 1,
      selectedLookId,
      manualLookId,
      locked: parsed.locked,
      dailyRotationEnabled: parsed.dailyRotationEnabled,
      rotationDate: parsed.rotationDate ?? null,
      lastAutoLookId,
    };
    if (state.dailyRotationEnabled && getDailyPoolForVersion(getMascotVersionForLook(state.selectedLookId)).length < 2) {
      return { ...state, manualLookId: state.selectedLookId, locked: true, dailyRotationEnabled: false };
    }
    return state;
  } catch {
    return null;
  }
}

export function readWardrobeState(storage: WardrobeStorage | null): WardrobeResult {
  const fallback = createDefaultWardrobeState();
  if (!storage) {
    return { state: fallback, selectedLookId: fallback.selectedLookId, storageAvailable: false, persisted: false, message: 'เบราว์เซอร์ไม่อนุญาตให้ใช้ localStorage' };
  }
  try {
    const raw = storage.getItem(MASCOT_WARDROBE_STORAGE_KEY);
    if (raw === null) return { state: fallback, selectedLookId: fallback.selectedLookId, storageAvailable: true, persisted: false };
    const parsed = parseState(raw);
    if (!parsed) {
      return { state: fallback, selectedLookId: fallback.selectedLookId, storageAvailable: false, persisted: false, message: 'ข้อมูลชุดในเครื่องอ่านไม่ได้ — ปิดการหมุนอัตโนมัติเพื่อความปลอดภัย' };
    }
    if (raw !== JSON.stringify(parsed) && !saveState(storage, parsed)) {
      return { state: fallback, selectedLookId: fallback.selectedLookId, storageAvailable: false, persisted: false, message: 'ปรับข้อมูลชุดเดิมในเครื่องไม่สำเร็จ — ปิดการหมุนอัตโนมัติ' };
    }
    return { state: parsed, selectedLookId: parsed.selectedLookId, storageAvailable: true, persisted: true };
  } catch {
    return { state: fallback, selectedLookId: fallback.selectedLookId, storageAvailable: false, persisted: false, message: 'อ่านข้อมูลในเครื่องไม่สำเร็จ — ปิดการหมุนอัตโนมัติ' };
  }
}

function saveState(storage: WardrobeStorage | null, state: WardrobeState): boolean {
  if (!storage) return false;
  try {
    storage.setItem(MASCOT_WARDROBE_STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

function resultFor(state: WardrobeState, storageAvailable: boolean, persisted: boolean, message?: string): WardrobeResult {
  return { state, selectedLookId: state.selectedLookId, storageAvailable, persisted, ...(message ? { message } : {}) };
}

export function chooseManualWardrobeLook(storage: WardrobeStorage | null, lookId: MascotWardrobeId): WardrobeResult {
  const current = readWardrobeState(storage);
  const next: WardrobeState = {
    ...current.state,
    selectedLookId: lookId,
    manualLookId: lookId,
    locked: true,
    dailyRotationEnabled: false,
    rotationDate: null,
  };
  if (!current.storageAvailable) {
    return resultFor(next, false, false, current.message ?? 'บันทึกไม่ได้ — เลือกชุดนี้ไว้ชั่วคราวในหน้านี้เท่านั้น');
  }
  const saved = saveState(storage, next);
  return resultFor(next, saved, saved, saved ? undefined : 'บันทึกไม่ได้ — เลือกชุดนี้ไว้ชั่วคราวในหน้านี้เท่านั้น');
}

function getDailyPoolForVersion(version: MascotWardrobeVersion): MascotWardrobeId[] {
  return MASCOT_WARDROBE_CATALOG
    .filter((look) => look.category === 'daily' && look.mascotVersion === version)
    .map((look) => look.id) as MascotWardrobeId[];
}

function getMascotVersionForLook(lookId: MascotWardrobeId): MascotWardrobeVersion {
  return MASCOT_WARDROBE_CATALOG.find((look) => look.id === lookId)?.mascotVersion ?? 'v1';
}

function chooseNextDailyState(state: WardrobeState, dateKey: string, random: () => number): WardrobeState {
  const versionPool = getDailyPoolForVersion(getMascotVersionForLook(state.selectedLookId));
  const pool = versionPool.filter((id) => id !== state.lastAutoLookId);
  const safePool = pool.length ? pool : versionPool;
  const sample = random();
  const bounded = Number.isFinite(sample) ? Math.max(0, Math.min(0.999999999, sample)) : 0;
  const lookId = safePool[Math.floor(bounded * safePool.length)];
  return {
    ...state,
    selectedLookId: lookId,
    manualLookId: null,
    locked: false,
    dailyRotationEnabled: true,
    rotationDate: dateKey,
    lastAutoLookId: lookId,
  };
}

function freezeWardrobeState(state: WardrobeState): WardrobeState {
  return {
    ...state,
    manualLookId: state.selectedLookId,
    locked: true,
    dailyRotationEnabled: false,
  };
}

/** Resolve daily rotation on-device. A new look is exposed only after its local save succeeds. */
export function resolveDailyWardrobe(
  storage: WardrobeStorage | null,
  dateKey: string,
  random: () => number = Math.random,
): WardrobeResult {
  const current = readWardrobeState(storage);
  if (!current.storageAvailable || !current.state.dailyRotationEnabled || current.state.locked || current.state.manualLookId !== null) return current;
  const state = current.state;
  const selectedVersionPool = getDailyPoolForVersion(getMascotVersionForLook(state.selectedLookId));
  if (state.rotationDate === dateKey && selectedVersionPool.includes(state.selectedLookId)) return current;

  const next = chooseNextDailyState(state, dateKey, random);
  if (!saveState(storage, next)) {
    return resultFor(freezeWardrobeState(state), false, false, 'บันทึกผลการสุ่มไม่ได้ — คงชุดเดิมและล็อกไว้');
  }
  return resultFor(next, true, true);
}

export function setDailyWardrobeRotation(
  storage: WardrobeStorage | null,
  enabled: boolean,
  dateKey: string,
  random: () => number = Math.random,
): WardrobeResult {
  const current = readWardrobeState(storage);
  if (!current.storageAvailable) return current;

  if (enabled) {
    const versionPool = getDailyPoolForVersion(getMascotVersionForLook(current.state.selectedLookId));
    if (versionPool.length < 2) {
      return resultFor(current.state, true, current.persisted, 'ยังมีลุคใน mascot version นี้เพียงชุดเดียว — เพิ่ม candidate ที่ผ่าน review ก่อนเปิดการหมุน');
    }
    const armed: WardrobeState = {
      ...current.state,
      manualLookId: null,
      locked: false,
      dailyRotationEnabled: true,
    };
    const next = armed.rotationDate === dateKey && versionPool.includes(armed.selectedLookId)
      ? armed
      : chooseNextDailyState(armed, dateKey, random);
    if (!saveState(storage, next)) {
      return resultFor(freezeWardrobeState(current.state), false, false, 'บันทึกการตั้งค่าไม่ได้ — คงชุดเดิมและปิดการสุ่ม');
    }
    return resultFor(next, true, true);
  }

  const state = current.state;
  const effective = state.dailyRotationEnabled && !state.locked && state.manualLookId === null && state.rotationDate !== dateKey
    ? chooseNextDailyState(state, dateKey, random)
    : state;
  const frozen = freezeWardrobeState(effective);
  if (!saveState(storage, frozen)) {
    return resultFor(freezeWardrobeState(state), false, false, 'ล็อกชุดไม่ได้ — คงชุดเดิมและหยุดสุ่มในหน้านี้');
  }
  return resultFor(frozen, true, true);
}
