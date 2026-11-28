import { AIConfig, ChatMessage, BigGoPart, DialectMode, AISourceType } from '../types';
import { biggoService } from './biggoService';
import { speechService } from './speechService';
import { aiMemoryService, AIMemoryItem } from './aiMemoryService';
import { keyHeaders } from '../lib/apiKeyUtils';
import { getLocalGeminiKey } from '../lib/apiKeyStore';
import type { VoicePhoneticContext } from './voiceTranslationBridge';

export interface AIResponseMeta {
  source: AISourceType;
  model?: string;
  mediaAnalyzed?: boolean;
  reason?: string;
}

export interface SendMessageOptions {
  message: string;
  image?: string | null;
  audio?: string | null;
  videoFrames?: string[];
  videoClip?: string | null;
  preliminaryEstimate?: boolean;
  conciseVoiceMode?: boolean;
  history?: { role: string; content: string }[];
  partsCost?: string;
  laborFee?: string;
  config?: AIConfig;
  dialect?: DialectMode;
  storeContext?: any;
  syncContext?: any;
  centralKnowledge?: any[];
  /** หน้าจอ/ฟีเจอร์ที่ช่างเปิดอยู่ — ให้มาสคอตโฟกัสเรื่องนั้น (ไม่ล็อกหัวข้อ) */
  screenContext?: { id: string; title: string; focus: string; facts: string[] } | null;
  /** บริบทถอดเสียง/พินอินเบื้องหลัง (ไม่แสดงใน UI) */
  voicePhoneticContext?: VoicePhoneticContext | null;
  onMeta?: (meta: AIResponseMeta) => void;
  onChunk?: (chunk: string) => void;
}

/**
 * ตัดแท็กซ่อนทั้งหมดออกจากข้อความที่จะแสดง — รวมแท็กที่ยังสตรีมมาไม่จบ (<!--... ค้างท้ายข้อความ)
 * ไม่งั้นช่างจะเห็น "<!--SUGGESTIONS:[..." กระพริบกลางฟองแชทระหว่างสตรีม
 */
export function stripHiddenTags(text: string, streaming = false): string {
  let out = (text || '').replace(/<!--(?:SUGGESTIONS|RECOMMENDED_PARTS|LEARN_MEMORY):[\s\S]*?-->/g, '');
  if (streaming) {
    // แท็กที่ยังมาไม่ครบ (ค้างท้ายข้อความ) — ซ่อนไว้ก่อนจนกว่าจะปิด -->
    out = out.replace(/<!--(?![\s\S]*-->)[\s\S]*$/, '').replace(/<(?:!-?)?$/, '');
  }
  return out;
}

export const aiService = {
  /**
   * Send message to backend /api/chat with streaming response, Google Drive AI Memory, and Store Context
   */
  async sendMessage(options: SendMessageOptions): Promise<{
    fullText: string;
    parts: BigGoPart[];
    learnedMemory: (AIMemoryItem & { isUpdated?: boolean }) | null;
    /** ทางลัดคำถามถัดไปที่ AI คิดให้เอง (ไม่ตายตัว) */
    suggestions: string[];
    aiSource: AISourceType;
    aiModel?: string;
    mediaAnalyzed?: boolean;
    aiNotice?: string;
  }> {
    const {
      message,
      image,
      audio,
      videoFrames,
      videoClip,
      preliminaryEstimate,
      conciseVoiceMode,
      history,
      partsCost,
      laborFee,
      config,
      dialect,
      storeContext,
      syncContext,
      centralKnowledge,
      screenContext,
      voicePhoneticContext,
      onMeta,
      onChunk,
    } = options;

    let fullText = '';
    const recommendedParts: BigGoPart[] = [];
    const activeDialect = dialect || config?.dialect || speechService.getDialect();
    const isConciseVoice = conciseVoiceMode ?? speechService.getConciseVoiceMode();
    const hasAttachedMedia = Boolean(
      image ||
      audio ||
      videoClip ||
      (Array.isArray(videoFrames) && videoFrames.length > 0)
    );
    let resolvedMeta: AIResponseMeta = {
      source: config?.provider === 'public' ? 'backup_ai' : 'gemini',
      model: config?.provider === 'public' ? 'public-ai' : (config?.geminiModel || undefined),
      mediaAnalyzed: hasAttachedMedia ? config?.provider !== 'public' : undefined,
    };

    // Fetch relevant memories + Boy's shop repair style from Local Memory
    const activeBikeModel = storeContext?.activeJob?.bikeModel || '';
    const promptMemories = aiMemoryService.getMemoriesForPrompt(message, activeBikeModel);

    try {
      const mergedImages = [
        ...(image ? [image] : []),
        ...(Array.isArray(videoFrames) ? videoFrames.slice(0, 4) : []),
      ];

      // คีย์ที่ลูกพี่ตั้งเองในเมนูตั้งค่า (เก็บในเครื่องนี้) ถูกส่งไปให้เซิร์ฟเวอร์ของเราเท่านั้น
      // เพื่อใช้เรียก Gemini แทนคีย์ของเซิร์ฟเวอร์ — ถ้าไม่มีคีย์ ระบบยังใช้สายสำรองตามเดิม
      const localApiKey = config?.geminiApiKey || getLocalGeminiKey();
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...keyHeaders(localApiKey) },
        body: JSON.stringify({
          message,
          images: mergedImages.slice(0, 5),
          audios: audio ? [audio] : [],
          videos: videoClip ? [videoClip] : [],
          hasVideoFrames: Boolean(videoFrames && videoFrames.length > 0),
          preliminaryEstimate: Boolean(preliminaryEstimate),
          conciseVoiceMode: isConciseVoice,
          history: history || [],
          partsCost,
          laborFee,
          provider: config?.provider || 'gemini',
          model: config?.geminiModel || undefined,
          dialect: activeDialect,
          memories: promptMemories,
          storeContext,
          syncContext,
          centralKnowledge: Array.isArray(centralKnowledge) ? centralKnowledge.slice(0, 12) : undefined,
          screenContext: screenContext || undefined,
          voicePhoneticContext: voicePhoneticContext || undefined,
        })
      });

      if (!res.ok) {
        throw new Error(await res.text());
      }

      const reader = res.body?.getReader();
      const decoder = new TextDecoder();

      if (reader) {
        // SSE บรรทัดหนึ่งอาจถูกหั่นข้าม network chunk — ต้องต่อบัฟเฟอร์ก่อน parse
        // ไม่งั้น JSON ครึ่งท่อนจะ parse ไม่ผ่านแล้วข้อความช่วงนั้นหายเงียบๆ
        let buffer = '';
        let streamError: string | null = null;
        const handleLine = (line: string) => {
          if (!line.startsWith('data: ')) return;
          const dataStr = line.slice(6).trim();
          if (!dataStr || dataStr === '[DONE]') return;
          let parsed: any;
          try {
            parsed = JSON.parse(dataStr);
          } catch {
            return; // บรรทัดเสีย ข้ามไป
          }
          if (parsed.meta && typeof parsed.meta === 'object') {
            resolvedMeta = {
              source: parsed.meta.source || resolvedMeta.source,
              model: parsed.meta.model,
              mediaAnalyzed: parsed.meta.mediaAnalyzed,
              reason: parsed.meta.reason,
            };
            onMeta?.(resolvedMeta);
          } else if (parsed.response) {
            fullText += parsed.response;
            onChunk?.(fullText);
          } else if (parsed.error) {
            streamError = String(parsed.error);
          }
        };
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';
          for (const line of lines) handleLine(line);
        }
        buffer += decoder.decode();
        if (buffer) handleLine(buffer);
        if (streamError && !fullText) {
          throw new Error(streamError);
        }
      }
      if (!fullText.trim()) {
        throw new Error('Empty AI response');
      }
    } catch (err: any) {
      console.warn('AI API stream error, using context-aware offline local fallback knowledge:', err);

      resolvedMeta = {
        source: 'offline_fallback',
        model: hasAttachedMedia ? 'media-unavailable' : 'local-manual',
        mediaAnalyzed: hasAttachedMedia ? false : undefined,
        reason: hasAttachedMedia
          ? 'ไม่สามารถเชื่อมต่อ Gemini Vision/Audio ได้ในขณะนี้ — จึงยังไม่ได้วิเคราะห์ไฟล์ภาพ/วิดีโอ/เสียงที่แนบมาโดยอัตโนมัติ'
          : 'ตอบจากคู่มือช่างออฟไลน์ในเครื่อง',
      };
      onMeta?.(resolvedMeta);

      // Context-aware Offline Mechanics & Shop Fallback
      const lowerM = message.toLowerCase();
      let fallback = '';

      if (/(ตั้งค่าเสียง|เสียงตอบ|พูดช้า|พูดเร็ว|ความเร็วเสียง|tts)/.test(lowerM)) {
        const rate = speechService.getSpeechRate();
        fallback = `ตั้งค่าความเร็วเสียงตอบกลับได้ทันทีครับลูกพี่:\n\n1. กดที่เมนู **ตั้งค่า** -> แท็บ **เสียงและภาษา**\n2. ปรับตัวเลือก **ความเร็วเสียงพูด (TTS Rate)** เป็น \`1.15x (กระชับไว)\` หรือ \`1.35x (เร่งด่วน)\` (ค่าปัจจุบัน ${rate}x)\n3. เปิดสวิตช์ **สรุปสั้นตอนอ่านเสียง** เพื่อให้ระบบนำด้วยใจความสำคัญ 1-2 ประโยคแรกทันทีครับ`;
      } else if (/(ภาษาอีสาน|ไทยกลาง|ต่างกันยังไง|สำเนียง)/.test(lowerM)) {
        fallback = `ความแตกต่างระหว่างโหมดภาษาในแอปครับลูกพี่:\n\n- **ภาษาอีสาน:** น้อง RCMB จะตอบด้วยสำเนียงช่างอีสานเป็นกันเอง (เช่น เด้อครับลูกพี่, เบิ่งให้) แต่อะไหล่ รหัสพาร์ท และหน่วยสเปก N.m/mm ยังคงมาตรฐานตรงรุ่น 100%\n- **ภาษาไทยกลาง:** ใช้ภาษาไทยกลางสุภาพ อ่านง่าย เหมาะเวลาเปิดจอให้ลูกค้าดูด้วย\n- **อัตโนมัติ (แนะนำ):** ระบบสลับภาษาตามคำถามที่ช่างพิมพ์หรือพูดครับ`;
      } else if (/(sync|ซิงค์|คลาวด์|dexie|indexeddb|ข้อมูลชนกัน|ออฟไลน์)/.test(lowerM)) {
        const sc = syncContext || {};
        fallback = `สรุปสถานะซิงค์และข้อมูลในเครื่องตอนนี้ครับลูกพี่:\n\n- **สถานะเครือข่าย:** ${sc.isOnline === false ? 'ออฟไลน์ (เก็บลง IndexedDB)' : 'ออนไลน์'}\n- **คิวซิงค์:** รอซิงค์ ${sc.pendingCount ?? 0} รายการ • ซิงค์แล้ว ${sc.syncedCount ?? 0} รายการ • ประวัติเก่าที่จัดเก็บ ${sc.archivedCount ?? 0} รายการ\n- **ความปลอดภัยก่อนเขียนทับ:** มี Snapshot ย้อนกลับ ${sc.snapshotCount ?? 0} จุด และบันทึกประวัติข้อมูลชนกัน ${sc.conflictCount ?? 0} รายการ\n- **ข้อมูลกลางไร้ชื่อร้าน (จัดระเบียบทุกสัปดาห์):** ${sc.centralKnowledgeCount ?? 6} หมวดหมู่ความรู้มาตรฐาน`;
      } else if (/(เปิดใหม่|สต็อกอะไร|หมวดไหน|ควรสต็อก|วางแผนรับของ)/.test(lowerM)) {
        const totalInv = storeContext?.inventoryStats?.totalItems ?? 0;
        const lowCount = storeContext?.inventoryStats?.lowStock?.length ?? 0;
        fallback = `แนวทางจัดสต็อกร้านซ่อมมอเตอร์ไซค์ (คลังในเครื่องตอนนี้ ${totalInv} รายการ, ใกล้หมด ${lowCount} รายการ):\n\n📦 **หมวดที่ควรสต็อกเยอะสุด (หมุนไว 80% ของงานหน้าร้าน):**\n1. **น้ำมันเครื่อง 4T (0.8L / 1.0L) + น้ำมันเฟืองท้าย**\n2. **ผ้าเบรกดิสก์หน้า / ผ้าเบรกดั้ม** (รุ่น Wave, Click, PCX)\n3. **ยางนอก-ยางใน ขอบ 17 และขอบ 14**\n4. **สายพานขับ + เม็ดตุ้ม CVT และชุดโซ่-สเตอร์ 428**\n5. **หัวเทียน NGK + ไส้กรองอากาศ + แบตเตอรี่ 12V 5Ah**`;
      } else {
        let specLine = '- น้ำมันเครื่อง: 10W-40 4T มาตรฐาน JASO MA/MB\n- หัวเทียน: NGK CPR6EA-9 / CPR7EA-9';
        let priceHint = '฿150 – ฿450 (ขึ้นกับหน้างานจริง)';
        if (lowerM.includes('วาล์ว') || lowerM.includes('ฝาสูบ') || lowerM.includes('แคม')) {
          specLine = '- สเปกระยะห่างวาล์วมาตรฐาน: ไอดี 0.10 mm, ไอเสีย 0.10 mm (เครื่องเย็น)\n- แรงขันน็อตล็อกกระเดื่องวาล์ว: 10 - 14 N.m';
          priceHint = '฿100 – ฿350 (ค่าแรงตั้งวาล์ว + ประเก็น/ซีลถ้าเปลี่ยน)';
        } else if (lowerM.includes('เบรก')) {
          specLine = '- เกรดน้ำมันเบรก: DOT 3 / DOT 4\n- ความหนาผ้าเบรกขั้นต่ำ: 1.5 - 2.0 mm';
          priceHint = '฿75 – ฿250 (ผ้าเบรก + ค่าแรงเปลี่ยน 30 บาท)';
        } else if (lowerM.includes('โซ่') || lowerM.includes('สเตอร์') || lowerM.includes('สายพาน')) {
          specLine = '- ระยะฟรีโซ่ขับเคลื่อน: 25 - 35 mm\n- แรงขันน็อตเพลาล้อหลัง: 59 N.m (Wave) / 88 N.m';
          priceHint = '฿420 – ฿1,150 (ชุดโซ่สเตอร์ หรือสายพาน+เม็ดตุ้ม)';
        } else if (lowerM.includes('ไฟ') || lowerM.includes('แบต') || lowerM.includes('ชาร์จ')) {
          specLine = '- แรงดันไฟแบตเตอรี่ปกติ: 12.4 - 12.8 VDC\n- แรงดันไฟชาร์จขณะเร่งรอบ: 14.0 - 14.8 VDC';
          priceHint = '฿250 – ฿750 (เช็คระบบไฟ/แบตเตอรี่/แผ่นชาร์จ)';
        }

        fallback = `รับทราบจ้าลูกพี่! สำหรับข้อมูลที่ส่งมา "${message.slice(0, 45)}"\n\n🔍 **1. การวิเคราะห์อาการ & แนวทางตรวจเช็คเบื้องต้น:**\n- ตรวจเช็คจุดเชื่อมต่อและร่องรอยการสึกหรอหน้างาน\n- ตรวจสอบระยะฟรี ความตึง และแรงขันตามสเปกคู่มือศูนย์\n\n⚙️ **2. ข้อมูลสเปกช่างตรงรุ่น:**\n${specLine}\n\n💰 **3. ประเมินราคาเบื้องต้น (ก่อนรื้อตรวจหน้างานจริง):**\n- ช่วงราคาประมาณการ: **${priceHint}**\n\n⚠️ *หมายเหตุ: เป็นการประเมินเบื้องต้นในโหมดออฟไลน์ ราคาจริงอาจปรับตามสภาพชิ้นส่วนเมื่อรื้อตรวจหน้างานครับ*`;
      }

      const mediaWarningPrefix = hasAttachedMedia
        ? `⚠️ **ไม่สามารถวิเคราะห์ภาพถ่าย / วิดีโอ / เสียงที่แนบมาได้ในขณะนี้ (โหมดออฟไลน์)**\nระบบไม่ได้อ่านรายละเอียดจากไฟล์สื่อที่แนบมาโดยอัตโนมัติ ข้อมูลด้านล่างเป็นเพียงแนวทางตรวจเช็คทั่วไปจากข้อความครับ\n\n`
        : '';

      fullText = mediaWarningPrefix + fallback;
      onChunk?.(fullText);
    }

    // --- Intelligent Parts Extraction (Strictly clean spare parts only) ---
    // 1. Check for AI's explicit <!--RECOMMENDED_PARTS:[...]--> tag
    const partsTagMatch = fullText.match(/<!--RECOMMENDED_PARTS:([\s\S]*?)-->/);
    if (partsTagMatch) {
      try {
        const rawList = JSON.parse(partsTagMatch[1]);
        if (Array.isArray(rawList)) {
          for (const item of rawList) {
            const cleanItemName = typeof item === 'string' ? item.trim() : '';
            if (cleanItemName) {
              const matches = await biggoService.searchParts(cleanItemName);
              recommendedParts.push(...matches);
            }
          }
        }
      } catch (e) {
        console.warn('Failed to parse recommended parts JSON', e);
      }
    }

    // 2. If no tag from AI, check ONLY if user explicitly asked to search or price spare parts
    if (recommendedParts.length === 0) {
      const isAskingForParts = /(?:ราคา|อะไหล่|หาของ|สั่งซื้อ|เบิกอะไหล่|เช็คราคา|ขอราคา|มีของไหม|มีอะไหล่)/i.test(message);
      if (isAskingForParts) {
        const cleanUserPart = biggoService.cleanPartSearchQuery(message);
        if (cleanUserPart) {
          const matches = await biggoService.searchParts(cleanUserPart);
          recommendedParts.push(...matches);
        }
      }
    }

    // Deduplicate parts by ID or name
    const uniqueParts: BigGoPart[] = [];
    const seenNames = new Set<string>();
    for (const part of recommendedParts) {
      if (!seenNames.has(part.name)) {
        seenNames.add(part.name);
        uniqueParts.push(part);
      }
    }

    // --- Persistent Local AI Memory Mapping (+ Pluggable Cloud Adapters) ---
    // Auto-detect, categorize, and map reusable shop/mechanic knowledge from chat
    const learnedMemory = aiMemoryService.detectAndLearnFromChat(message, fullText, {
      bikeModel: storeContext?.activeJob?.bikeModel,
      customerName: storeContext?.activeJob?.customerName,
    });

    // ทางลัดคำถามถัดไปจาก AI: <!--SUGGESTIONS:["..",".."]-->
    const suggestions: string[] = [];
    const sugMatch = fullText.match(/<!--SUGGESTIONS:([\s\S]*?)-->/);
    if (sugMatch) {
      try {
        const list = JSON.parse(sugMatch[1]);
        if (Array.isArray(list)) {
          for (const item of list) {
            const t = typeof item === 'string' ? item.trim() : '';
            if (t && t.length <= 80 && !suggestions.includes(t)) suggestions.push(t);
            if (suggestions.length >= 4) break;
          }
        }
      } catch {
        // AI ส่ง JSON เพี้ยน — ปล่อยให้ฝั่งแอปคิดทางลัดจากข้อมูลร้านแทน
      }
    }

    // Clean internal tags from displayed text
    const cleanedFullText = stripHiddenTags(fullText).trim();

    return {
      fullText: cleanedFullText,
      parts: uniqueParts,
      learnedMemory,
      suggestions,
      aiSource: resolvedMeta.source,
      aiModel: resolvedMeta.model,
      mediaAnalyzed: resolvedMeta.mediaAnalyzed,
      aiNotice: resolvedMeta.reason,
    };
  },

  /**
   * Check Public AI (no-key backup) status on backend
   */
  async checkPublicAiStatus(): Promise<{ isConnected: boolean; providers: Array<{ id: string; name: string; reachable: boolean; note: string }> }> {
    try {
      const res = await fetch('/api/public-ai/status');
      if (res.ok) {
        const data = await res.json();
        return { isConnected: !!data.connected, providers: data.providers || [] };
      }
      return { isConnected: false, providers: [] };
    } catch (e) {
      return { isConnected: false, providers: [] };
    }
  },

  async getRepairInsights(repairHistory: any[]): Promise<string> {
    try {
      if (!repairHistory || repairHistory.length === 0) {
        return "ยังไม่มีประวัติการซ่อมของลูกค้ารายนี้ในระบบ แนะนำให้ตรวจเช็คระยะทั่วไปและบันทึกประวัติการซ่อมครั้งแรกครับลูกพี่";
      }
      const historySummary = repairHistory
        .map((item, idx) => `${idx + 1}. [${item.title || item.type}] รุ่น: ${item.bikeModel || 'ไม่ระบุ'} | รายละเอียด: ${item.details || ''} | อาการ: ${item.symptoms || ''}`)
        .join('\n');

      const result = await this.sendMessage({
        message: `ในฐานะผู้จัดการร้านและช่างผู้ช่วยประจำร้านบอย อะไหล่ยนต์ กรุณาวิเคราะห์ประวัติการซ่อมของลูกค้ารายนี้:\n${historySummary}\n\nช่วยวิเคราะห์และสรุปให้ช่างบอยเตรียมตัวอย่างแม่นยำ:\n1. 🔍 ปัญหาหรืออาการเสียที่พบบ่อย\n2. 📦 อะไหล่ที่ควรแนะนำเปลี่ยนเชิงรุก (Proactive Parts Replacement)\n3. 🛠️ รายการเครื่องมือเฉพาะทางและเครื่องมือวัดที่ต้องจัดเตรียมล่วงหน้า (Required Tools Preparation เช่น เบอร์บล็อก, ฟิลเลอร์เกจ, เกจวัดแรงดัน, ตัวจับชาม)\n4. ⚠️ ข้อควรระวังพิเศษและเทคนิคการประกอบติดตั้งที่ปลอดภัย`,
      });
      return result.fullText || "ไม่พบข้อมูลวิเคราะห์เพิ่มเติม";
    } catch (e) {
      return "ไม่สามารถดึงข้อมูลวิเคราะห์ได้ในขณะนี้ กรุณาลองใหม่อีกครั้งครับลูกพี่";
    }
  },

  async getJobToolInsights(bikeModel: string, symptom: string): Promise<string> {
    try {
      const result = await this.sendMessage({
        message: `ในฐานะผู้จัดการช่างประจำร้านบอย อะไหล่ยนต์ แนะนำเครื่องมือที่ต้องเตรียมสำหรับงานนี้:\n- รุ่นรถ: ${bikeModel || 'รถจักรยานยนต์ทั่วไป'}\n- อาการ/งานที่ต้องทำ: ${symptom || 'ตรวจเช็คทั่วไป'}\n\nกรุณาระบุ:\n1. รายการเครื่องมือที่ต้องเตรียม (บอกขนาด/เบอร์ ชัดเจน เช่น บล็อกเบอร์ 17, ฟิลเลอร์เกจ 0.10mm, ตัวจับชาม)\n2. เครื่องมือพิเศษหรือเครื่องมือวัดที่ขาดไม่ได้\n3. ทริคการเตรียมตัวก่อนเริ่มงานเพื่อความรวดเร็วและปลอดภัย`,
      });
      return result.fullText || "เตรียมเครื่องมือพื้นฐานประจำโต๊ะทำงานได้เลยครับลูกพี่";
    } catch (e) {
      return "ไม่สามารถดึงคำแนะนำเครื่องมือจาก AI ได้ในขณะนี้ สามารถดูรายการเครื่องมือแนะนำตามระบบได้เลยครับ";
    }
  }
};
