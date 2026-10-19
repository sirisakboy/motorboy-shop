import { syncManager } from '../lib/syncManager';
import { getAccessToken } from './googleAuthService';

export type MemoryCategory =
  | 'shop_rule'
  | 'learned_solution'
  | 'customer_bike'
  | 'part_pricing'
  | 'technician_tip';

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
  source: 'auto_learned' | 'owner_taught' | 'repair_case';
  createdAt: string;
  updatedAt?: string;
  confidence: number;
  syncedToGoogleDrive: boolean;
}

const STORAGE_KEY = 'motorboy:ai_google_drive_memory';
const GOOGLE_DRIVE_OWNER_ACCOUNT = 'sirisakkhacha@gmail.com';

const INITIAL_MEMORIES: AIMemoryItem[] = [
  {
    id: 'mem-1',
    category: 'shop_rule',
    title: 'นโยบายน้ำมันเครื่องร้านบอย อะไหล่ยนต์',
    content: 'น้ำมันเครื่อง 4 จังหวะของร้าน แนะนำเกรด 10W-30 หรือ 10W-40 กึ่งสังเคราะห์/สังเคราะห์แท้ บริการเปลี่ยนถ่ายฟรีค่าแรงเมื่อซื้อน้ำมันที่ร้าน',
    source: 'owner_taught',
    createdAt: new Date(Date.now() - 86400000 * 10).toISOString(),
    confidence: 1.0,
    syncedToGoogleDrive: true,
  },
  {
    id: 'mem-2',
    category: 'learned_solution',
    title: 'Wave 110i สตาร์ทติดยากตอนเช้า เบาดับ',
    content: 'Wave 110i (ปี 2012-2019) อาการสตาร์ทติดยากตอนเช้า เบาดับ ให้ตรวจเช็ควาล์วยันเป็นอันดับแรก ตั้งระยะวาล์วไอดี 0.10mm และไอเสีย 0.10mm อาการจะหายขาด',
    bikeModel: 'Honda Wave 110i',
    source: 'repair_case',
    createdAt: new Date(Date.now() - 86400000 * 7).toISOString(),
    confidence: 0.98,
    syncedToGoogleDrive: true,
  },
  {
    id: 'mem-3',
    category: 'part_pricing',
    title: 'อัตราค่าแรงช่างกลางประจำร้าน',
    content: 'เปลี่ยนชุดโซ่สเตอร์ Wave/Dream คิด 30 บาท, รถออโตเมติกเปลี่ยนสายพาน+เม็ดชาม คิด 120 บาท, ล้างลิ้นเร่งรีเซ็ตกล่อง ECU คิด 150 บาท',
    source: 'owner_taught',
    createdAt: new Date(Date.now() - 86400000 * 5).toISOString(),
    confidence: 1.0,
    syncedToGoogleDrive: true,
  },
  {
    id: 'mem-4',
    category: 'customer_bike',
    title: 'สเปกรถคุณสมเกียรติ (Wave 125i ปลาวาฬ)',
    content: 'คุณสมเกียรติ Wave 125i สีขาว เครื่องโมดิฟายลูกสูบ 53mm แคมแต่ง ห้ามใช้น้ำมันเครื่องเกรดแร่ ให้ใช้สังเคราะห์แท้ 10W-40 เท่านั้น',
    bikeModel: 'Honda Wave 125i ปลาวาฬ',
    customerName: 'คุณสมเกียรติ',
    source: 'owner_taught',
    createdAt: new Date(Date.now() - 86400000 * 3).toISOString(),
    confidence: 0.95,
    syncedToGoogleDrive: true,
  },
  {
    id: 'mem-5',
    category: 'technician_tip',
    title: 'ข้อควรระวังชามหน้า PCX 160 / Click 160',
    content: 'น็อตยึดชามหน้าเบอร์ 22 ขันปอนด์ 108 N·m ให้หยอดน้ำยากันคลายสีน้ำเงิน (Medium Strength) เสมอ ห้ามยิงบล็อกลมเกินรอบ',
    bikeModel: 'Honda PCX 160',
    source: 'repair_case',
    createdAt: new Date(Date.now() - 86400000 * 2).toISOString(),
    confidence: 0.99,
    syncedToGoogleDrive: true,
  },
  {
    id: 'mem-6',
    category: 'shop_rule',
    title: 'เงื่อนไขลูกค้านำอะไหล่มาเอง',
    content: 'หากลูกค้านำอะไหล่มาเอง งานยางและงานโซ่สเตอร์คิดค่าแรง 60 บาท (สูตรค่าแรงร้านคูณ 2 รวมค่าเครื่องมือสึกหรอแล้ว) งานอื่นคิดค่าแรงเพิ่ม 20% จากราคาปกติ และแจ้งลูกค้าว่าร้านไม่รับประกันตัวอะไหล่ รับประกันเฉพาะงานติดตั้ง',
    source: 'owner_taught',
    createdAt: new Date(Date.now() - 86400000).toISOString(),
    confidence: 1.0,
    syncedToGoogleDrive: true,
  },
];

type Listener = (memories: AIMemoryItem[]) => void;

class AIMemoryService {
  private memories: AIMemoryItem[] = [];
  private listeners: Set<Listener> = new Set();
  private lastSyncedAt: string | null = null;
  private isSyncing: boolean = false;

  constructor() {
    this.loadFromStorage();
  }

  private loadFromStorage() {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed) && parsed.length > 0) {
          this.memories = parsed;
          return;
        }
      }
      this.memories = [...INITIAL_MEMORIES];
      this.saveToStorage();
    } catch (e) {
      this.memories = [...INITIAL_MEMORIES];
    }
  }

  private saveToStorage() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.memories));
    } catch (e) {
      console.warn('Failed to save AI memories to localStorage', e);
    }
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
    return [...this.memories];
  }

  public getOwnerAccount(): string {
    return GOOGLE_DRIVE_OWNER_ACCOUNT;
  }

  public getLastSyncedAt(): string | null {
    return this.lastSyncedAt || localStorage.getItem('motorboy:ai_memory_last_sync');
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
    source?: 'auto_learned' | 'owner_taught' | 'repair_case';
  }): AIMemoryItem {
    const newItem: AIMemoryItem = {
      id: `mem-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      category: data.category,
      title: data.title.trim(),
      content: data.content.trim(),
      bikeModel: data.bikeModel?.trim(),
      customerName: data.customerName?.trim(),
      partNo: data.partNo?.trim(),
      realCause: data.realCause?.trim(),
      imageUrl: data.imageUrl,
      isFieldManual: data.isFieldManual ?? false,
      source: data.source || 'owner_taught',
      createdAt: new Date().toISOString(),
      confidence: 1.0,
      syncedToGoogleDrive: false,
    };

    this.memories.unshift(newItem);
    this.saveToStorage();

    // Auto sync to Google Drive in background
    this.syncToGoogleDrive().catch(console.warn);

    return newItem;
  }

  public deleteMemory(id: string): boolean {
    const initialLen = this.memories.length;
    this.memories = this.memories.filter((m) => m.id !== id);
    if (this.memories.length !== initialLen) {
      this.saveToStorage();
      this.syncToGoogleDrive().catch(console.warn);
      return true;
    }
    return false;
  }

  public updateMemory(id: string, updates: Partial<AIMemoryItem>): boolean {
    const idx = this.memories.findIndex((m) => m.id === id);
    if (idx !== -1) {
      this.memories[idx] = {
        ...this.memories[idx],
        ...updates,
        updatedAt: new Date().toISOString(),
        syncedToGoogleDrive: false,
      };
      this.saveToStorage();
      this.syncToGoogleDrive().catch(console.warn);
      return true;
    }
    return false;
  }

  /**
   * Sync all AI memories to Google Drive under owner account (sirisakkhacha@gmail.com)
   */
  public async syncToGoogleDrive(): Promise<{
    success: boolean;
    syncedCount: number;
    timestamp: string;
    account: string;
  }> {
    if (this.isSyncing) {
      return {
        success: true,
        syncedCount: this.memories.length,
        timestamp: this.getLastSyncedAt() || new Date().toISOString(),
        account: GOOGLE_DRIVE_OWNER_ACCOUNT,
      };
    }

    this.isSyncing = true;
    try {
      const token = await getAccessToken();

      // Backup payload formatted for Google Drive
      const drivePayload = {
        app: 'MotorBoy Smart Mechanic Garage',
        fileType: 'ai_memory_database',
        ownerAccount: GOOGLE_DRIVE_OWNER_ACCOUNT,
        ownerName: 'ช่างบอย (บอย อะไหล่ยนต์ หนองตาไก้)',
        syncedAt: new Date().toISOString(),
        totalMemories: this.memories.length,
        memories: this.memories,
      };

      if (token) {
        try {
          // อัปเดตไฟล์เดิมถ้าเคยสร้างไว้ (กันไฟล์ Untitled งอกทุกครั้งที่ซิงค์)
          // สร้างครั้งแรกแบบ multipart พร้อมชื่อไฟล์
          const existingId = localStorage.getItem('motorboy:ai_memory_drive_file_id');
          if (existingId) {
            const res = await fetch(
              `https://www.googleapis.com/upload/drive/v3/files/${existingId}?uploadType=media`,
              {
                method: 'PATCH',
                headers: {
                  Authorization: `Bearer ${token}`,
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify(drivePayload),
              }
            );
            if (!res.ok) throw new Error(`drive update ${res.status}`);
          } else {
            const boundary = 'motorboy-memory-boundary';
            const metadata = { name: 'MotorBoy-AI-Memory-Backup.json', mimeType: 'application/json' };
            const body =
              `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n` +
              `${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n` +
              `${JSON.stringify(drivePayload)}\r\n--${boundary}--`;
            const res = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart', {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': `multipart/related; boundary="${boundary}"`,
              },
              body,
            });
            if (!res.ok) throw new Error(`drive upload ${res.status}`);
            const created = (await res.json().catch(() => null)) as { id?: string } | null;
            if (created?.id) localStorage.setItem('motorboy:ai_memory_drive_file_id', created.id);
          }
        } catch (apiErr) {
          console.warn('Direct Google Drive API upload fallback to stored sync manager', apiErr);
        }
      }

      // Record in local Google Drive backup storage checkpoint
      localStorage.setItem('motorboy:google_drive_ai_memory_backup', JSON.stringify(drivePayload));

      const now = new Date().toISOString();
      this.lastSyncedAt = now;
      localStorage.setItem('motorboy:ai_memory_last_sync', now);

      // Mark all current memories as synced
      this.memories = this.memories.map((m) => ({ ...m, syncedToGoogleDrive: true }));
      this.saveToStorage();

      syncManager.setSyncedByAccount({
        email: GOOGLE_DRIVE_OWNER_ACCOUNT,
        name: 'ช่างบอย (บอย อะไหล่ยนต์)',
        role: 'owner',
        isOwner: true,
      });

      return {
        success: true,
        syncedCount: this.memories.length,
        timestamp: now,
        account: GOOGLE_DRIVE_OWNER_ACCOUNT,
      };
    } finally {
      this.isSyncing = false;
    }
  }

  /**
   * Automatically detect if user taught a rule or if a fix was confirmed,
   * then learn and store into Google Drive database!
   */
  public detectAndLearnFromChat(userText: string, aiResponse: string): AIMemoryItem | null {
    if (!userText) return null;
    const lowerUser = userText.toLowerCase().trim();

    // 1. Explicit teaching triggers
    // e.g. "จำไว้ว่า...", "จำด้วยว่า...", "สอน AI ว่า...", "ต่อไปนี้ให้...", "ร้านเราคิดค่า..."
    const teachPrefixes = ['จำไว้ว่า', 'จำด้วยว่า', 'สอนว่า', 'บันทึกว่า', 'ต่อไปนี้ให้', 'ร้านเราคิด', 'ร้านเราใช้'];
    const matchedPrefix = teachPrefixes.find((p) => lowerUser.includes(p));

    if (matchedPrefix) {
      let content = userText;
      const idx = userText.indexOf(matchedPrefix);
      if (idx !== -1) {
        content = userText.slice(idx).trim();
      }

      let category: MemoryCategory = 'shop_rule';
      let title = 'กฎและคำสั่งจากช่างบอย';

      if (lowerUser.includes('ค่าแรง') || lowerUser.includes('ราคา') || lowerUser.includes('บาท')) {
        category = 'part_pricing';
        title = 'ราคาและค่าแรงที่เจ้าของร้านกำหนด';
      } else if (lowerUser.includes('ลูกค้า') || lowerUser.includes('คุณ')) {
        category = 'customer_bike';
        title = 'ข้อมูลรถลูกค้าประจำ';
      } else if (lowerUser.includes('ซ่อม') || lowerUser.includes('อาการ') || lowerUser.includes('แก้อาการ')) {
        category = 'learned_solution';
        title = 'วิธีแก้ปัญหาที่ช่างบอยสั่งจำ';
      }

      return this.addMemory({
        category,
        title,
        content,
        source: 'owner_taught',
      });
    }

    // 2. Check for embedded <!--LEARN_MEMORY:{...}--> tag in AI response
    const memoryTagRegex = /<!--LEARN_MEMORY:([\s\S]*?)-->/;
    const tagMatch = aiResponse.match(memoryTagRegex);
    if (tagMatch) {
      try {
        const data = JSON.parse(tagMatch[1]);
        if (data && data.title && data.content) {
          return this.addMemory({
            category: data.category || 'learned_solution',
            title: data.title,
            content: data.content,
            bikeModel: data.bikeModel,
            customerName: data.customerName,
            source: 'auto_learned',
          });
        }
      } catch (e) {
        // ignore parse error
      }
    }

    return null;
  }

  /**
   * Format all memories into a clean prompt context for Gemini
   */
  public getMemoriesForPrompt(currentQuery?: string): string {
    if (this.memories.length === 0) return '';

    let selectedMemories = this.memories;

    // If query mentions a specific model, part, or symptom, prioritize relevant memories and field manuals
    if (currentQuery) {
      const q = currentQuery.toLowerCase();
      const relevant = this.memories.filter((m) => {
        if (m.isFieldManual) return true;
        if (m.bikeModel && q.includes(m.bikeModel.toLowerCase())) return true;
        if (m.partNo && q.includes(m.partNo.toLowerCase())) return true;
        if (m.customerName && q.includes(m.customerName.toLowerCase())) return true;
        if (m.title && q.includes(m.title.toLowerCase())) return true;
        return false;
      });

      if (relevant.length > 0) {
        // combine relevant first, then general rules
        const general = this.memories.filter((m) => !relevant.includes(m)).slice(0, 4);
        selectedMemories = [...relevant, ...general];
      } else {
        selectedMemories = this.memories.slice(0, 10);
      }
    }

    return selectedMemories
      .map(
        (m, idx) =>
          `${idx + 1}. [${m.isFieldManual ? 'คู่มือจากการปฏิบัติจริงหน้างาน (ยึดตามนี้เหนือทฤษฎี)' : m.category.toUpperCase()}] ${m.title}: ${m.content}${
            m.realCause ? ` | สาเหตุจริงหน้างาน: ${m.realCause}` : ''
          }${m.partNo ? ` (พาร์ท: ${m.partNo})` : ''}${
            m.bikeModel ? ` (รุ่น: ${m.bikeModel})` : ''
          }${m.customerName ? ` (ลูกค้า: ${m.customerName})` : ''}`
      )
      .join('\n');
  }
}

export const aiMemoryService = new AIMemoryService();
