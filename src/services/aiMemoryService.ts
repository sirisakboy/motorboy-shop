import {
  MEMORY_STORAGE_ADAPTERS,
  MEMORY_LOCAL_STORAGE_KEY,
  MEMORY_WEBHOOK_URL_KEY,
  MEMORY_ACTIVE_CLOUD_KEY,
  localDexieMemoryAdapter,
  type CloudStorageProviderId,
  type MemoryExportBundle,
  type AdapterSyncResult,
  type AdapterDescriptor,
} from './memoryAdapters';
import { redactFieldSymptomPersonalData } from './fieldSymptomService';

export type MemoryCategory =
  | 'shop_rule'
  | 'repair_style'
  | 'learned_solution'
  | 'customer_bike'
  | 'part_pricing'
  | 'technician_tip';

export const VALID_MEMORY_CATEGORIES: readonly MemoryCategory[] = [
  'shop_rule',
  'repair_style',
  'learned_solution',
  'customer_bike',
  'part_pricing',
  'technician_tip',
];

export interface AIMemoryItem {
  id: string;
  category: MemoryCategory;
  title: string;
  content: string;
  bikeModel?: string;
  customerName?: string;
  partNo?: string;
  realCause?: string;
  imageUrl?: string;
  isFieldManual?: boolean;
  tags?: string[];
  styleSignature?: string;
  triggerKeywords?: string[];
  usageCount?: number;
  lastUsedAt?: string;
  source: 'auto_learned' | 'owner_taught' | 'repair_case';
  createdAt: string;
  updatedAt?: string;
  confidence: number;
  syncedToGoogleDrive: boolean;
}

const FIELD_MANUAL_TITLE_PREFIX = '📸 คู่มือปฏิบัติจริง:';

/** Defense-in-depth for legacy field-manual memories before local storage or any adapter sync. */
export function sanitizeFieldManualAIMemory(memory: AIMemoryItem): AIMemoryItem {
  const legacy = memory as AIMemoryItem & { phone?: string; licensePlate?: string; imageDataUrl?: string };
  const isFieldManual = memory.isFieldManual === true
    || (memory.category === 'learned_solution' && typeof memory.title === 'string' && memory.title.startsWith(FIELD_MANUAL_TITLE_PREFIX));
  if (!isFieldManual) return memory;

  const identity = {
    customerName: memory.customerName,
    phone: legacy.phone,
    licensePlate: legacy.licensePlate,
  };
  const redact = (value?: string) => {
    if (typeof value !== 'string') return value;
    return redactFieldSymptomPersonalData(value, identity)
      .replace(/data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=]+/gi, '[ภาพถูกตัดออก]');
  };
  const redactList = (values?: string[]) => values?.map((value) => redact(value) || '').filter(Boolean);
  const {
    customerName: _customerName,
    phone: _phone,
    licensePlate: _licensePlate,
    imageUrl: _imageUrl,
    imageDataUrl: _imageDataUrl,
    ...technicalMemory
  } = legacy;

  return {
    ...technicalMemory,
    title: redact(memory.title) || '',
    content: redact(memory.content) || '',
    bikeModel: redact(memory.bikeModel),
    partNo: redact(memory.partNo),
    realCause: redact(memory.realCause),
    tags: redactList(memory.tags),
    styleSignature: redact(memory.styleSignature),
    triggerKeywords: redactList(memory.triggerKeywords),
    isFieldManual: true,
  };
}

const STORAGE_KEY = MEMORY_LOCAL_STORAGE_KEY;
const GOOGLE_DRIVE_OWNER_ACCOUNT = 'sirisakkhacha@gmail.com';

type LegacyMemorySample = Pick<AIMemoryItem, 'id' | 'category' | 'title' | 'content' | 'source'> &
  Partial<Pick<AIMemoryItem, 'bikeModel' | 'customerName' | 'tags' | 'styleSignature'>>;

// The old app seeded these fabricated shop/customer memories into real user storage.
// Remove only untouched copies: if a shop edited any identifying field, preserve it for review.
const LEGACY_MEMORY_SAMPLE_FIELDS = [
  'id', 'category', 'title', 'content', 'source', 'bikeModel', 'customerName',
  'partNo', 'realCause', 'imageUrl', 'isFieldManual', 'tags', 'styleSignature', 'triggerKeywords',
] as const;
const LEGACY_MEMORY_SAMPLES: LegacyMemorySample[] = [
  {
    id: 'mem-1', category: 'shop_rule', title: 'นโยบายน้ำมันเครื่องร้านบอย อะไหล่ยนต์',
    content: 'น้ำมันเครื่อง 4 จังหวะของร้าน แนะนำเกรด 10W-30 หรือ 10W-40 กึ่งสังเคราะห์/สังเคราะห์แท้ บริการเปลี่ยนถ่ายฟรีค่าแรงเมื่อซื้อน้ำมันที่ร้าน',
    tags: ['น้ำมันเครื่อง', '4T', 'ฟรีค่าแรง'], source: 'owner_taught',
  },
  {
    id: 'mem-style-1', category: 'repair_style', title: 'สไตล์การซ่อมและให้คำแนะนำประจำร้านบอย',
    content: 'เน้นซ่อมให้จบจริง ไม่ยัดเยียดเปลี่ยนมั่ว: แจ้งจุดเสียจริงหน้างานให้ลูกค้าเห็นก่อนเสนอเปลี่ยน ใช้ของแท้ศูนย์หรือเทียบเกรดคุณภาพ ประกอบน็อตสำคัญตามค่าแรงขันปอนด์ และแจ้งช่วงราคาเบื้องต้นอย่างโปร่งใสเสมอ',
    tags: ['สไตล์ร้านบอย', 'งานคุณภาพ', 'โปร่งใส'],
    styleSignature: 'แก้จบตรงจุด • อะไหล่แท้/เทียบคุณภาพ • แจ้งหน้างานก่อนเปลี่ยน', source: 'owner_taught',
  },
  {
    id: 'mem-2', category: 'learned_solution', title: 'Wave 110i สตาร์ทติดยากตอนเช้า เบาดับ',
    content: 'Wave 110i (ปี 2012-2019) อาการสตาร์ทติดยากตอนเช้า เบาดับ ให้ตรวจเช็ควาล์วยันเป็นอันดับแรก ตั้งระยะวาล์วไอดี 0.10mm และไอเสีย 0.10mm อาการจะหายขาด',
    bikeModel: 'Honda Wave 110i', tags: ['Wave 110i', 'วาล์วยัน', 'เบาดับ'], source: 'repair_case',
  },
  {
    id: 'mem-3', category: 'part_pricing', title: 'อัตราค่าแรงช่างกลางประจำร้าน',
    content: 'เปลี่ยนชุดโซ่สเตอร์ Wave/Dream คิด 30 บาท, รถออโตเมติกเปลี่ยนสายพาน+เม็ดชาม คิด 120 บาท, ล้างลิ้นเร่งรีเซ็ตกล่อง ECU คิด 150 บาท',
    tags: ['ค่าแรง', 'โซ่สเตอร์', 'สายพาน', 'ลิ้นเร่ง'], source: 'owner_taught',
  },
  {
    id: 'mem-4', category: 'customer_bike', title: 'สเปกรถคุณสมเกียรติ (Wave 125i ปลาวาฬ)',
    content: 'คุณสมเกียรติ Wave 125i สีขาว เครื่องโมดิฟายลูกสูบ 53mm แคมแต่ง ห้ามใช้น้ำมันเครื่องเกรดแร่ ให้ใช้สังเคราะห์แท้ 10W-40 เท่านั้น',
    bikeModel: 'Honda Wave 125i ปลาวาฬ', customerName: 'คุณสมเกียรติ',
    tags: ['Wave 125i', 'สังเคราะห์แท้'], source: 'owner_taught',
  },
  {
    id: 'mem-5', category: 'technician_tip', title: 'ข้อควรระวังชามหน้า PCX 160 / Click 160',
    content: 'น็อตยึดชามหน้าเบอร์ 22 ขันปอนด์ 108 N·m ให้หยอดน้ำยากันคลายสีน้ำเงิน (Medium Strength) เสมอ ห้ามยิงบล็อกลมเกินรอบ',
    bikeModel: 'Honda PCX 160', tags: ['PCX 160', 'Click 160', 'ชามหน้า', '108Nm'], source: 'repair_case',
  },
  {
    id: 'mem-6', category: 'shop_rule', title: 'เงื่อนไขลูกค้านำอะไหล่มาเอง',
    content: 'หากลูกค้านำอะไหล่มาเอง งานยางและงานโซ่สเตอร์คิดค่าแรง 60 บาท (สูตรค่าแรงร้านคูณ 2 รวมค่าเครื่องมือสึกหรอแล้ว) งานอื่นคิดค่าแรงเพิ่ม 20% จากราคาปกติ และแจ้งลูกค้าว่าร้านไม่รับประกันตัวอะไหล่ รับประกันเฉพาะงานติดตั้ง',
    tags: ['อะไหล่มาเอง', 'ค่าแรงคูณ2', 'ประกันงาน'], source: 'owner_taught',
  },
];

export function isLegacyAIMemorySample(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  const expected = LEGACY_MEMORY_SAMPLES.find((sample) => sample.id === record.id);
  if (!expected) return false;
  return LEGACY_MEMORY_SAMPLE_FIELDS.every((key) => JSON.stringify(record[key]) === JSON.stringify((expected as Record<string, unknown>)[key]));
}

export function removeLegacyAIMemorySamples<T>(values: T[]): { values: T[]; removed: number } {
  const cleaned = values.filter((value) => !isLegacyAIMemorySample(value));
  return { values: cleaned, removed: values.length - cleaned.length };
}

const KNOWN_BIKE_REGEX = /\b(wave\s*110i?|wave\s*125i?|click\s*125i?|click\s*160|pcx\s*150|pcx\s*160|adv\s*160|lead\s*125|giorno|scoopy\s*i?|dream|super\s*cub|fino|mio|aerox|nmax|xmax|grand\s*filano|fazzio|finn|msx|cbr|r15|mt15|exciter)\b/i;

function normalizeCategory(raw: unknown): MemoryCategory {
  if (typeof raw === 'string' && (VALID_MEMORY_CATEGORIES as readonly string[]).includes(raw)) {
    return raw as MemoryCategory;
  }
  return 'learned_solution';
}

function extractAutoTags(text: string, extra: Array<string | undefined> = []): string[] {
  const tags = new Set<string>();
  for (const e of extra) {
    if (e && e.trim().length >= 2) tags.add(e.trim().slice(0, 28));
  }
  const keywordList = [
    'วาล์ว', 'สายพาน', 'เม็ดตุ้ม', 'ชามหน้า', 'คลัตช์', 'โซ่สเตอร์', 'ผ้าเบรก',
    'น้ำมันเครื่อง', 'หัวเทียน', 'ปั๊มติ๊ก', 'หัวฉีด', 'ลิ้นเร่ง', 'แบตเตอรี่',
    'แผ่นชาร์จ', 'ลูกปืน', 'ซีลโช้ค', 'ค่าแรง', 'อะไหล่แท้', 'อะไหล่เทียบ', 'ขันปอนด์',
  ];
  const lower = text.toLowerCase();
  for (const kw of keywordList) {
    if (lower.includes(kw.toLowerCase())) tags.add(kw);
  }
  const bikeMatch = text.match(KNOWN_BIKE_REGEX);
  if (bikeMatch?.[1]) tags.add(bikeMatch[1].trim());
  return Array.from(tags).slice(0, 6);
}

type Listener = (memories: AIMemoryItem[]) => void;

export class AIMemoryService {
  private memories: AIMemoryItem[] = [];
  private listeners: Set<Listener> = new Set();
  private lastSyncedAt: string | null = null;
  private backgroundSyncTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.loadFromStorage();
  }

  private scheduleBackgroundMemorySync() {
    if (this.backgroundSyncTimer) {
      clearTimeout(this.backgroundSyncTimer);
    }
    this.backgroundSyncTimer = setTimeout(() => {
      this.backgroundSyncTimer = null;
      this.syncWithAdapters().catch(() => {});
    }, 10_000);
  }

  private loadFromStorage() {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (!stored) {
        // No localStorage copy is not permission to overwrite a possible IndexedDB-only backup.
        this.memories = [];
        return;
      }
      const parsed: unknown = JSON.parse(stored);
      const prior = Array.isArray(parsed) ? parsed : [];
      const withoutLegacySamples = removeLegacyAIMemorySamples(prior);
      this.memories = withoutLegacySamples.values
        .filter((memory) => memory && typeof memory === 'object')
        .map((memory) => sanitizeFieldManualAIMemory(memory as AIMemoryItem));

      // Empty storage stays empty: never invent customer, repair, pricing, or shop-policy records.
      const sanitizedStored = JSON.stringify(this.memories);
      if (withoutLegacySamples.removed > 0 || sanitizedStored !== stored) {
        localStorage.setItem(STORAGE_KEY, sanitizedStored);
      }
      // Mirror existing localStorage records; if migration removed the last fake sample, this clears its IndexedDB mirror too.
      if (prior.length > 0 || withoutLegacySamples.removed > 0) {
        localDexieMemoryAdapter.pushBundle(this.buildBundle()).catch(() => {});
      }
    } catch {
      // Blocked/corrupt storage must not make the app invent or display sample memories.
      this.memories = [];
    }
  }

  private saveToStorage() {
    this.memories = this.memories.map(sanitizeFieldManualAIMemory);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.memories));
    } catch (e) {
      console.warn('Failed to save AI memories to localStorage', e);
    }
    localDexieMemoryAdapter.pushBundle(this.buildBundle()).catch(() => {});
    this.notify();
  }

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify() {
    this.listeners.forEach((fn) => {
      try {
        fn(this.memories);
      } catch (err) {
        console.error(err);
      }
    });
  }

  public getMemories(): AIMemoryItem[] {
    return this.memories.map(sanitizeFieldManualAIMemory);
  }

  public getLastSyncedAt(): string | null {
    return this.lastSyncedAt || localStorage.getItem('motorboy:ai_memory_last_sync');
  }

  public getCategoryCounts(): Record<MemoryCategory, number> {
    const counts: Record<MemoryCategory, number> = {
      shop_rule: 0,
      repair_style: 0,
      learned_solution: 0,
      customer_bike: 0,
      part_pricing: 0,
      technician_tip: 0,
    };
    for (const m of this.memories) {
      const cat = normalizeCategory(m.category);
      counts[cat] = (counts[cat] || 0) + 1;
    }
    return counts;
  }

  public getLearningLevel(): { level: number; label: string; progress: number } {
    const count = this.memories.length;
    if (count >= 30) return { level: 5, label: 'ปรมาจารย์ช่าง AI (Master Brain)', progress: 100 };
    if (count >= 15) return { level: 4, label: 'ช่างใหญ่ผู้เชี่ยวชาญ (Expert Brain)', progress: Math.min(100, Math.round((count / 30) * 100)) };
    if (count >= 8) return { level: 3, label: 'ช่างผู้ชำนาญการ (Advanced Brain)', progress: Math.min(100, Math.round((count / 15) * 100)) };
    if (count >= 4) return { level: 2, label: 'ช่างผู้ช่วยฝึกหัด (Intermediate Brain)', progress: Math.min(100, Math.round((count / 8) * 100)) };
    return { level: 1, label: 'ช่างฝึกใหม่ (Novice Brain)', progress: Math.min(100, Math.round((count / 4) * 100)) };
  }

  public addMemory(data: {
    category: MemoryCategory;
    title: string;
    content: string;
    bikeModel?: string;
    customerName?: string;
    partNo?: string;
    realCause?: string;
    imageUrl?: string;
    isFieldManual?: boolean;
    tags?: string[];
    styleSignature?: string;
    triggerKeywords?: string[];
    source?: 'auto_learned' | 'owner_taught' | 'repair_case';
  }): AIMemoryItem {
    const autoTags = data.tags && data.tags.length > 0
      ? data.tags.slice(0, 6)
      : extractAutoTags(`${data.title} ${data.content}`, [data.bikeModel, data.partNo]);

    const newItem = sanitizeFieldManualAIMemory({
      id: `mem-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      category: normalizeCategory(data.category),
      title: data.title.trim(),
      content: data.content.trim(),
      bikeModel: data.bikeModel?.trim() || undefined,
      customerName: data.customerName?.trim() || undefined,
      partNo: data.partNo?.trim() || undefined,
      realCause: data.realCause?.trim() || undefined,
      imageUrl: data.imageUrl,
      isFieldManual: data.isFieldManual ?? false,
      tags: autoTags,
      styleSignature: data.styleSignature?.trim() || undefined,
      triggerKeywords: data.triggerKeywords,
      usageCount: 0,
      source: data.source || 'owner_taught',
      createdAt: new Date().toISOString(),
      confidence: 1.0,
      syncedToGoogleDrive: false,
    });

    this.memories.unshift(newItem);
    this.saveToStorage();

    // Debounced sync (10s) to avoid repeated adapter requests after rapid edits
    this.scheduleBackgroundMemorySync();

    return newItem;
  }

  /**
   * Smart Upsert / Merge: ถ้ามีความจำในหมวดเดียวกัน + รุ่นรถ/หัวข้อตรงกันอยู่แล้ว ให้อัปเดตแทนการสร้างซ้ำ
   */
  public upsertOrMergeMemory(data: {
    category: MemoryCategory;
    title: string;
    content: string;
    bikeModel?: string;
    customerName?: string;
    partNo?: string;
    realCause?: string;
    tags?: string[];
    styleSignature?: string;
    source?: 'auto_learned' | 'owner_taught' | 'repair_case';
  }): { item: AIMemoryItem; isUpdated: boolean } {
    const normCategory = normalizeCategory(data.category);
    const normTitle = data.title.trim().toLowerCase();
    const normBike = (data.bikeModel || '').trim().toLowerCase();
    const normContent = data.content.trim().toLowerCase();

    const existing = this.memories.find((m) => {
      if (m.category !== normCategory) return false;
      const mTitle = m.title.toLowerCase();
      const mBike = (m.bikeModel || '').toLowerCase();
      if (m.content.trim().toLowerCase() === normContent) return true;
      if (mTitle === normTitle && (!normBike || mBike === normBike)) return true;
      if (normBike && mBike === normBike && (mTitle.includes(normTitle.slice(0, 12)) || normTitle.includes(mTitle.slice(0, 12)))) {
        return true;
      }
      return false;
    });

    if (existing) {
      const mergedTags = Array.from(
        new Set([
          ...(existing.tags || []),
          ...(data.tags || []),
          ...extractAutoTags(`${data.title} ${data.content}`, [data.bikeModel]),
        ])
      ).slice(0, 6);

      const mergedContent =
        existing.content.includes(data.content.trim())
          ? existing.content
          : data.content.trim().length >= existing.content.length
          ? data.content.trim()
          : `${existing.content} | อัปเดต: ${data.content.trim()}`;

      this.updateMemory(existing.id, {
        title: data.title.trim() || existing.title,
        content: mergedContent,
        bikeModel: data.bikeModel?.trim() || existing.bikeModel,
        customerName: data.customerName?.trim() || existing.customerName,
        partNo: data.partNo?.trim() || existing.partNo,
        realCause: data.realCause?.trim() || existing.realCause,
        styleSignature: data.styleSignature?.trim() || existing.styleSignature,
        tags: mergedTags,
        confidence: Math.min(1, Number((existing.confidence + 0.02).toFixed(2))),
      });
      const updated = this.memories.find((m) => m.id === existing.id) || existing;
      return { item: updated, isUpdated: true };
    }

    const created = this.addMemory(data);
    return { item: created, isUpdated: false };
  }

  public deleteMemory(id: string): boolean {
    const initialLen = this.memories.length;
    this.memories = this.memories.filter((m) => m.id !== id);
    if (this.memories.length !== initialLen) {
      this.saveToStorage();
      this.scheduleBackgroundMemorySync();
      return true;
    }
    return false;
  }

  public updateMemory(id: string, updates: Partial<AIMemoryItem>): boolean {
    const idx = this.memories.findIndex((m) => m.id === id);
    if (idx !== -1) {
      this.memories[idx] = sanitizeFieldManualAIMemory({
        ...this.memories[idx],
        ...updates,
        category: updates.category ? normalizeCategory(updates.category) : this.memories[idx].category,
        updatedAt: new Date().toISOString(),
        syncedToGoogleDrive: false,
      });
      this.saveToStorage();
      this.scheduleBackgroundMemorySync();
      return true;
    }
    return false;
  }

  public buildBundle(): MemoryExportBundle {
    return {
      schemaVersion: '2.0',
      app: 'MotorBoy Smart Mechanic Garage',
      fileType: 'ai_memory_mapping_db',
      shopName: 'บอย อะไหล่ยนต์',
      ownerAccount: GOOGLE_DRIVE_OWNER_ACCOUNT,
      exportedAt: new Date().toISOString(),
      totalMemories: this.memories.length,
      categoryCounts: this.getCategoryCounts(),
      memories: this.memories.map((memory) => {
        const m = sanitizeFieldManualAIMemory(memory);
        return {
          id: m.id,
          category: m.category,
          title: m.title,
          content: m.content,
          bikeModel: m.bikeModel,
          ...(m.isFieldManual ? {} : { customerName: m.customerName }),
          partNo: m.partNo,
          realCause: m.realCause,
          tags: m.tags,
          styleSignature: m.styleSignature,
          source: m.source,
          createdAt: m.createdAt,
          updatedAt: m.updatedAt,
          usageCount: m.usageCount,
          syncedToGoogleDrive: m.syncedToGoogleDrive,
        };
      }),
    };
  }

  public exportBundleJson(): string {
    return JSON.stringify(this.buildBundle(), null, 2);
  }

  public importBundleJson(rawJson: string): { added: number; updated: number; total: number } {
    const parsed = JSON.parse(rawJson);
    const list: any[] = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.memories)
      ? parsed.memories
      : [];
    if (list.length === 0) {
      throw new Error('ไม่พบข้อมูลความจำในไฟล์ JSON นี้');
    }
    let added = 0;
    let updated = 0;
    for (const entry of list) {
      if (!entry || !entry.title || !entry.content) continue;
      const res = this.upsertOrMergeMemory({
        category: normalizeCategory(entry.category),
        title: String(entry.title),
        content: String(entry.content),
        bikeModel: entry.bikeModel ? String(entry.bikeModel) : undefined,
        customerName: entry.customerName ? String(entry.customerName) : undefined,
        partNo: entry.partNo ? String(entry.partNo) : undefined,
        realCause: entry.realCause ? String(entry.realCause) : undefined,
        tags: Array.isArray(entry.tags) ? entry.tags.map(String) : undefined,
        styleSignature: entry.styleSignature ? String(entry.styleSignature) : undefined,
        source: entry.source === 'repair_case' || entry.source === 'auto_learned' ? entry.source : 'owner_taught',
      });
      if (res.isUpdated) updated++;
      else added++;
    }
    return { added, updated, total: this.memories.length };
  }

  public getAdaptersStatus(): AdapterDescriptor[] {
    return Object.values(MEMORY_STORAGE_ADAPTERS).map((a) => a.descriptor);
  }

  public getActiveCloudProvider(): CloudStorageProviderId {
    const saved = localStorage.getItem(MEMORY_ACTIVE_CLOUD_KEY) as CloudStorageProviderId | null;
    const adapter = saved ? MEMORY_STORAGE_ADAPTERS[saved] : undefined;

    return adapter?.descriptor.supportsPush && adapter.descriptor.status !== 'planned_adapter'
      ? saved!
      : 'local_dexie';
  }

  public setActiveCloudProvider(providerId: CloudStorageProviderId): void {
    const adapter = MEMORY_STORAGE_ADAPTERS[providerId];
    if (!adapter?.descriptor.supportsPush || adapter.descriptor.status === 'planned_adapter') return;
    localStorage.setItem(MEMORY_ACTIVE_CLOUD_KEY, providerId);
  }

  public getCustomWebhookUrl(): string {
    return localStorage.getItem(MEMORY_WEBHOOK_URL_KEY) || '';
  }

  public setCustomWebhookUrl(url: string): void {
    localStorage.setItem(MEMORY_WEBHOOK_URL_KEY, url.trim());
  }

  /**
   * Save local memory and send a backup to the selected, available adapter.
   */
  public async syncWithAdapters(providers?: CloudStorageProviderId[]): Promise<{
    results: AdapterSyncResult[];
    syncedAt: string;
    totalCount: number;
  }> {
    const bundle = this.buildBundle();
    const requestedProviders: CloudStorageProviderId[] = providers && providers.length > 0
      ? providers
      : ['local_dexie', this.getActiveCloudProvider()];
    const targetList = Array.from(new Set(requestedProviders));

    const results: AdapterSyncResult[] = [];
    for (const pid of targetList) {
      const adapter = MEMORY_STORAGE_ADAPTERS[pid];
      if (!adapter) continue;
      results.push(await adapter.pushBundle(bundle));
    }

    const now = new Date().toISOString();
    this.lastSyncedAt = now;
    try {
      localStorage.setItem('motorboy:ai_memory_last_sync', now);
    } catch {
      // ignore
    }
    this.notify();

    return { results, syncedAt: now, totalCount: this.memories.length };
  }

  /**
   * AI Memory Mapping Engine:
   * 1) อ่านแท็ก <!--LEARN_MEMORY:...--> ที่ AI สร้างจากบทสนทนา (รองรับทั้ง object และ array)
   * 2) Fallback Heuristic Mapper เมื่อผู้ใช้สอนตรงๆ ในแชท (เช่น "จำไว้ว่า", "สไตล์ร้านเรา", "แก้จบแล้ว")
   */
  public detectAndLearnFromChat(
    userText: string,
    aiResponse: string,
    context?: { bikeModel?: string; customerName?: string }
  ): (AIMemoryItem & { isUpdated?: boolean }) | null {
    if (!userText && !aiResponse) return null;

    // 1. Check for embedded <!--LEARN_MEMORY:{...}--> (or array) in AI response
    const memoryTagRegex = /<!--LEARN_MEMORY:([\s\S]*?)-->/;
    const tagMatch = aiResponse?.match(memoryTagRegex);
    if (tagMatch) {
      try {
        const parsed = JSON.parse(tagMatch[1].trim());
        const candidates = Array.isArray(parsed) ? parsed : [parsed];
        let latestMapped: (AIMemoryItem & { isUpdated?: boolean }) | null = null;

        for (const data of candidates) {
          if (!data || !data.title || !data.content) continue;
          const mapped = this.upsertOrMergeMemory({
            category: normalizeCategory(data.category),
            title: String(data.title),
            content: String(data.content),
            bikeModel: data.bikeModel ? String(data.bikeModel) : context?.bikeModel || undefined,
            customerName: data.customerName ? String(data.customerName) : context?.customerName || undefined,
            partNo: data.partNo ? String(data.partNo) : undefined,
            realCause: data.realCause ? String(data.realCause) : undefined,
            tags: Array.isArray(data.tags) ? data.tags.map(String) : undefined,
            styleSignature: data.styleSignature ? String(data.styleSignature) : undefined,
            source: 'auto_learned',
          });
          latestMapped = { ...mapped.item, isUpdated: mapped.isUpdated };
        }
        if (latestMapped) return latestMapped;
      } catch {
        // ignore invalid JSON tag and fallback to explicit teaching parser
      }
    }

    // 2. Explicit Thai teaching / repair-style / confirmed-fix triggers (works even offline!)
    const lowerUser = (userText || '').toLowerCase().trim();
    const teachPrefixes = [
      'จำไว้ว่า',
      'จำด้วยว่า',
      'สอนว่า',
      'บันทึกว่า',
      'ต่อไปนี้ให้',
      'ร้านเราคิด',
      'ร้านเราใช้',
      'สไตล์ร้าน',
      'ปกติร้านบอย',
      'ปกติร้านเรา',
      'ทำแบบนี้หาย',
      'แก้จบแล้ว',
    ];
    const matchedPrefix = teachPrefixes.find((p) => lowerUser.includes(p));
    if (!matchedPrefix) return null;

    const idx = userText.indexOf(matchedPrefix);
    const content = idx !== -1 ? userText.slice(idx).trim() : userText.trim();
    if (content.length < 10) return null;

    const bikeMatch = userText.match(KNOWN_BIKE_REGEX);
    const detectedBike = bikeMatch?.[1]?.trim() || context?.bikeModel || undefined;

    let category: MemoryCategory = 'shop_rule';
    let titlePrefix = 'นโยบายร้าน';

    if (/(ค่าแรง|ราคา|บาท|คิดเพิ่ม|เหมา)/.test(lowerUser)) {
      category = 'part_pricing';
      titlePrefix = 'สูตรค่าแรง/ราคา';
    } else if (/(สไตล์|ปกติร้าน|เน้นแท้|เน้นคุณภาพ|มาตรฐานร้าน|แนวทางร้าน)/.test(lowerUser)) {
      category = 'repair_style';
      titlePrefix = 'สไตล์งานช่างบอย';
    } else if (/(ลูกค้าประจำ|รถคุณ|ของคุณ|ทะเบียน)/.test(lowerUser)) {
      category = 'customer_bike';
      titlePrefix = 'สเปกรถลูกค้า';
    } else if (/(ข้อควรระวัง|ห้าม|อย่า|เทคนิค|ทริค|ขันปอนด์)/.test(lowerUser)) {
      category = 'technician_tip';
      titlePrefix = 'ทริคช่างหน้างาน';
    } else if (/(ซ่อม|อาการ|แก้อาการ|ทำแบบนี้หาย|แก้จบ|ตั้งวาล์ว|เปลี่ยน.*หาย)/.test(lowerUser)) {
      category = 'learned_solution';
      titlePrefix = 'วิธีซ่อมที่แก้จบ';
    }

    const cleanSnippet = content
      .replace(matchedPrefix, '')
      .replace(/^[:\s-]+/, '')
      .slice(0, 42)
      .trim();
    const title = detectedBike
      ? `${titlePrefix} (${detectedBike})`
      : cleanSnippet
      ? `${titlePrefix}: ${cleanSnippet}`
      : `${titlePrefix}จากแชท`;

    const mapped = this.upsertOrMergeMemory({
      category,
      title,
      content,
      bikeModel: detectedBike,
      customerName: context?.customerName,
      tags: extractAutoTags(userText, [detectedBike]),
      source: 'owner_taught',
    });
    return { ...mapped.item, isUpdated: mapped.isUpdated };
  }

  /**
   * Relevance-scored retrieval:
   * - ยึดกฎร้าน + สไตล์ร้านบอยเป็นฐานหลักเสมอ
   * - ดึงวิธีซ่อม สเปกรถลูกค้า และราคาที่ตรงกับคำถามหรือรุ่นรถที่เปิดอยู่ขึ้นมาก่อน
   * - ผู้เรียกสามารถปิดความจำเฉพาะลูกค้าก่อนส่ง prompt ไปยังบริการออนไลน์ได้
   */
  public getMemoriesForPrompt(
    currentQuery?: string,
    bikeModelHint?: string,
    options: { includeCustomerSpecific?: boolean } = {},
  ): string {
    const memories = options.includeCustomerSpecific === false
      ? this.memories.filter((memory) => memory.category !== 'customer_bike' && !memory.customerName)
      : this.memories;
    if (memories.length === 0) return '';

    const q = `${currentQuery || ''} ${bikeModelHint || ''}`.toLowerCase().trim();
    const tokens = q
      .split(/[\s,./()\-]+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 2);

    const scored = memories.map((m) => {
      let score = 0;
      if (m.category === 'repair_style') score += 18;
      if (m.category === 'shop_rule') score += 14;
      if (m.isFieldManual) score += 15;

      const hay = [
        m.title,
        m.content,
        m.bikeModel || '',
        m.customerName || '',
        m.partNo || '',
        m.realCause || '',
        m.styleSignature || '',
        ...(m.tags || []),
        ...(m.triggerKeywords || []),
      ]
        .join(' ')
        .toLowerCase();

      if (m.bikeModel && q.includes(m.bikeModel.toLowerCase())) score += 35;
      if (m.partNo && q.includes(m.partNo.toLowerCase())) score += 40;
      if (m.customerName && q.includes(m.customerName.toLowerCase())) score += 30;
      for (const tok of tokens) {
        if (hay.includes(tok)) score += 8;
      }
      return { m, score };
    });

    scored.sort((a, b) => b.score - a.score);
    const selectedMemories = scored.slice(0, 12).map((x) => x.m);

    return selectedMemories
      .map(
        (m, idx) =>
          `${idx + 1}. [${m.isFieldManual ? 'คู่มือหน้างานจริง' : m.category.toUpperCase()}] ${m.title}: ${m.content}${
            m.styleSignature ? ` | สไตล์ร้าน: ${m.styleSignature}` : ''
          }${m.realCause ? ` | สาเหตุจริง: ${m.realCause}` : ''}${
            m.partNo ? ` (พาร์ท: ${m.partNo})` : ''
          }${m.bikeModel ? ` (รุ่น: ${m.bikeModel})` : ''}${
            m.customerName ? ` (ลูกค้า: ${m.customerName})` : ''
          }`
      )
      .join('\n');
  }
}

export const aiMemoryService = new AIMemoryService();
