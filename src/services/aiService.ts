import { AIConfig, ChatMessage, BigGoPart, DialectMode } from '../types';
import { biggoService } from './biggoService';
import { speechService } from './speechService';
import { aiMemoryService, AIMemoryItem } from './aiMemoryService';

export interface SendMessageOptions {
  message: string;
  image?: string | null;
  audio?: string | null;
  history?: { role: string; content: string }[];
  partsCost?: string;
  laborFee?: string;
  config?: AIConfig;
  dialect?: DialectMode;
  storeContext?: any;
  /** หน้าจอ/ฟีเจอร์ที่ช่างเปิดอยู่ — ให้มาสคอตโฟกัสเรื่องนั้น (ไม่ล็อกหัวข้อ) */
  // ทุกฟิลด์เป็น optional — ฝั่งเซิร์ฟเวอร์ใช้เท่าที่มี (title จำเป็นสุด, ขาด focus/facts ก็ตอบได้ปกติ)
  screenContext?: { id?: string; title?: string; focus?: string; facts?: string[] } | null;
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
    learnedMemory: AIMemoryItem | null;
    /** ทางลัดคำถามถัดไปที่ AI คิดให้เอง (ไม่ตายตัว) */
    suggestions: string[];
  }> {
    const { message, image, audio, history, partsCost, laborFee, config, dialect, storeContext, screenContext, onChunk } = options;

    let fullText = '';
    const recommendedParts: BigGoPart[] = [];
    const activeDialect = dialect || config?.dialect || speechService.getDialect();

    // Fetch relevant memories from Google Drive AI memory store
    const promptMemories = aiMemoryService.getMemoriesForPrompt(message);

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message,
          images: image ? [image] : [],
          audios: audio ? [audio] : [],
          history: history || [],
          partsCost,
          laborFee,
          provider: config?.provider || 'gemini',
          model: config?.geminiModel || undefined,
          dialect: activeDialect,
          memories: promptMemories,
          storeContext,
          screenContext: screenContext || undefined,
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
          if (parsed.response) {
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
      console.warn('AI API stream error, using offline local fallback knowledge:', err);

      // Offline Intelligent Mechanics Diagnostics Fallback
      const lowerM = message.toLowerCase();
      let specLine = '- น้ำมันเครื่อง: 10W-40 4T มาตรฐาน JASO MA/MB\n- หัวเทียน: NGK CPR6EA-9 / CPR7EA-9';
      if (lowerM.includes('วาล์ว') || lowerM.includes('ฝาสูบ') || lowerM.includes('แคม')) {
        specLine = '- สเปกระยะห่างวาล์วมาตรฐาน: ไอดี 0.10 mm, ไอเสีย 0.10 mm (เครื่องเย็น)\n- แรงขันน็อตล็อกกระเดื่องวาล์ว: 10 - 14 N.m\n- แรงขันน็อตฝาสูบ: 24 - 28 N.m';
      } else if (lowerM.includes('เบรก')) {
        specLine = '- เกรดน้ำมันเบรก: DOT 3 / DOT 4\n- ความหนาผ้าเบรกขั้นต่ำ: 1.5 - 2.0 mm\n- แรงขันน็อตคาลิปเปอร์: 22 - 26 N.m';
      } else if (lowerM.includes('โซ่') || lowerM.includes('สเตอร์') || lowerM.includes('สายพาน')) {
        specLine = '- ระยะฟรีโซ่ขับเคลื่อน: 25 - 35 mm\n- แรงขันน็อตเพลาล้อหลัง: 59 N.m (Wave) / 88 N.m';
      } else if (lowerM.includes('ไฟ') || lowerM.includes('แบต') || lowerM.includes('ชาร์จ')) {
        specLine = '- แรงดันไฟแบตเตอรี่ปกติ: 12.4 - 12.8 VDC\n- แรงดันไฟชาร์จขณะเร่งรอบ: 14.0 - 14.8 VDC';
      }

      const fallback = `รับทราบจ้าลูกพี่! สำหรับคำถามหรืออาการ "${message.slice(0, 45)}"\n\n🔍 **1. การวิเคราะห์อาการ & แนวทางตรวจเช็ค:**\n- ตรวจเช็คจุดเชื่อมต่อและร่องรอยการสึกหรอหน้างาน\n- ตรวจสอบความตึง ระยะฟรี และแรงขันตามสเปกคู่มือศูนย์\n- หากมีรหัสไฟกระพริบ MIL สามารถกด "ถอดโค้ด PGM-FI" ตรวจเช็คได้ทันที\n\n⚙️ **2. ข้อมูลสเปกช่างตรงรุ่น (Technical Specs):**\n${specLine}\n\n🛠️ **3. การจัดการในระบบร้าน:**\n- สามารถกดสั่ง "เปิดเคสรับรถ", "เบิกอะไหล่", หรือ "ออกบิล" ได้ตลอดเวลาครับลูกพี่!`;

      fullText = fallback;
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

    // --- Persistent Memory & Learning via Google Drive ---
    // Auto-detect and learn new memory from chat
    const learnedMemory = aiMemoryService.detectAndLearnFromChat(message, fullText);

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
