import { apiUrl } from '../lib/apiUrl';
import { AIConfig, ChatMessage, BigGoPart, DialectMode, AISourceType } from '../types';
import { biggoService } from './biggoService';
import { buildOfferGroups } from '../lib/biggoOfferGroups';
import type { BigGoPartOfferGroup } from '../types/chat';
import { speechService } from './speechService';
import { aiMemoryService, AIMemoryItem } from './aiMemoryService';
import { keyHeaders } from '../lib/apiKeyUtils';
import { getLocalGeminiKey } from '../lib/apiKeyStore';
// ชั้นท้ายสุดของแคสเคด (Local-0.1) — zero-import จึงรันในเบราว์เซอร์ได้จริงตอนเครื่องไม่มีเน็ต
import { answerOfflineIsan, OFFLINE_AI_MODEL } from '../lib/offlineIsanAi';
import type { OfflineCtx, OfflineInventoryItem } from '../lib/offlineIsanAi';
import { groundedPartsAnswer, primarySearchTerm, rememberPartNames, defaultKnowledgeStore, vetOfferGroup, recordPartConflict, lookupPartTerm } from '../lib/partsKnowledge';
import { detectOfflineActionCard } from './garageActionEngine';
import type { VoicePhoneticContext } from './voiceTranslationBridge';
import { groundedShopPartsAnswer, relevantFicheKnowledge, shopPartSearchAliases, shopPartSearchBlocked, fichePartSearchAliases } from '../lib/shopKnowledgeBridge';

export interface AIResponseMeta {
  source: AISourceType;
  model?: string;
  mediaAnalyzed?: boolean;
  reason?: string;
  /**
   * "แผนก" ที่รับงานนี้ (ดู src/lib/aiDepartments.ts) — เช่น money = ออกบิล/สต็อก, estimate = ประเมินราคา,
   * shop = คิวงาน/ข้อมูลในร้าน, ev = รถไฟฟ้า, vision = ดูรูป, transcribe = ถอดเสียง, general = คุยทั่วไป
   * มีไว้ให้ UI บอกช่างว่า "งานนี้แผนกไหนตอบ" และทำไมบางแผนกไม่ยอมให้แชทสาธารณะเดาราคา
   */
  department?: string;
  /** ชื่อแผนกภาษาไทยแบบสั้น (ขึ้นป้ายได้พอดีจอ 360dp) */
  departmentName?: string;
  /** คำตอบมาจากคลังในเครื่องหัวข้อไหน (appointments/bill-price/ev/datetime/app-usage/hint/none) */
  offlineTopic?: string;
  /** คำตอบนั้น "อิงของจริง" (ข้อมูลในเครื่อง/คู่มือใน repo) ไม่ใช่คำแนะนำทั่วไป */
  grounded?: boolean;
  /** ข้อมูลจริงของร้าน (คิวงาน/สต็อก/นาฬิกา) ถูกใช้ตอบ — ไม่ต้องขึ้นคลาวด์ ไม่เผาโควต้า */
  realShopData?: boolean;
  /** หมายเหตุจากแผนก เช่น เหตุผลที่ข้ามแชทสาธารณะทั้งที่ร้านเลือกสายไม่ใช้คีย์ */
  departmentNote?: string;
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
  /** Context used only by Local-0.1 in this browser; never serialized to /api/chat. */
  offlineContext?: OfflineCtx;
  /** Current app/network state. `false` forces a local response without attempting fetch. */
  isOnline?: boolean;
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
function buildOfflineContext(
  localContext: OfflineCtx | undefined,
  storeContext: any,
  syncContext: any,
  mediaAttached: boolean,
  speechRate: number,
  conciseVoice: boolean,
): OfflineCtx {
  const stats = storeContext?.inventoryStats;
  const rawItems = [
    ...(Array.isArray(stats?.lowStock) ? stats.lowStock : []),
    ...(Array.isArray(stats?.topItems) ? stats.topItems : []),
  ];
  const itemMap = new Map<string, OfflineInventoryItem>();
  for (const raw of rawItems) {
    if (!raw || typeof raw.name !== 'string' || !raw.name.trim()) continue;
    const item: OfflineInventoryItem = {
      name: raw.name.trim(),
      ...(typeof raw.partNo === 'string' ? { partNo: raw.partNo } : {}),
      ...(typeof raw.stock === 'number' && Number.isFinite(raw.stock) ? { stock: raw.stock } : {}),
      ...(typeof raw.minThreshold === 'number' && Number.isFinite(raw.minThreshold) ? { minThreshold: raw.minThreshold } : {}),
    };
    const key = (item.partNo || item.name).trim().toLowerCase();
    if (key && !itemMap.has(key)) itemMap.set(key, item);
  }

  const localApp = localContext?.app;
  const localInventory = localApp?.inventory;
  const lowStockCount = typeof stats?.lowStockCount === 'number' && Number.isFinite(stats.lowStockCount) && stats.lowStockCount >= 0
    ? stats.lowStockCount
    : typeof stats?.lowCount === 'number' && Number.isFinite(stats.lowCount) && stats.lowCount >= 0
      ? stats.lowCount
      : undefined;
  const totalItems = typeof stats?.totalItems === 'number' && Number.isFinite(stats.totalItems) && stats.totalItems >= 0
    ? stats.totalItems
    : undefined;
  const localLowStockCount = typeof localInventory?.lowStockCount === 'number' && Number.isFinite(localInventory.lowStockCount) && localInventory.lowStockCount >= 0
    ? localInventory.lowStockCount
    : undefined;
  const localTotalItems = typeof localInventory?.totalItems === 'number' && Number.isFinite(localInventory.totalItems) && localInventory.totalItems >= 0
    ? localInventory.totalItems
    : undefined;
  const hasInventoryContext = Boolean(
    localInventory && (
      Array.isArray(localInventory.items) ||
      localTotalItems !== undefined ||
      localLowStockCount !== undefined
    )
  ) || Boolean(
    stats && (
      totalItems !== undefined ||
      lowStockCount !== undefined ||
      Array.isArray(stats.lowStock) ||
      Array.isArray(stats.topItems)
    )
  );

  return {
    ...localContext,
    appointments: localContext?.appointments ?? storeContext?.appointments ?? null,
    mediaAttached,
    app: {
      ...localApp,
      speechRate: localApp?.speechRate ?? speechRate,
      conciseVoice: localApp?.conciseVoice ?? conciseVoice,
      sync: localApp?.sync ?? (syncContext && typeof syncContext === 'object'
        ? {
            isOnline: syncContext.isOnline,
            pendingCount: syncContext.pendingCount,
            syncedCount: syncContext.syncedCount,
            archivedCount: syncContext.archivedCount,
            snapshotCount: syncContext.snapshotsCount ?? syncContext.snapshotCount,
            conflictCount: syncContext.conflictsCount ?? syncContext.conflictCount,
            centralKnowledgeCount: syncContext.centralKnowledgeCount,
          }
        : undefined),
      inventory: hasInventoryContext
        ? {
            ...localInventory,
            totalItems: localTotalItems ?? totalItems,
            lowStockCount: localLowStockCount ?? lowStockCount,
            items: localInventory?.items ?? Array.from(itemMap.values()),
            itemsComplete: localInventory?.itemsComplete ?? Array.isArray(localInventory?.items),
          }
        : undefined,
    },
  };
}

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
    /**
     * ตัวเลือกอะไหล่แบบ "1 รายการ = ไม่เกิน 4 ร้าน" — ฝั่งแชทเปิดให้ดูทีละรายการ
     * (มติลูกพี่ 2026-11-30: การ์ดเป็นตั้ง ๆ ท้ายแชททำให้ย้อนดูงานเก่ายาก)
     */
    partGroups: BigGoPartOfferGroup[];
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
      offlineContext,
      isOnline,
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
    const canReachNetwork = isOnline !== false && (typeof navigator === 'undefined' || navigator.onLine !== false);
    let offlineDirectAction: ReturnType<typeof detectOfflineActionCard> = null;
    let resolvedMeta: AIResponseMeta = {
      source: config?.provider === 'public' ? 'backup_ai' : 'gemini',
      model: config?.provider === 'public' ? 'public-ai' : (config?.geminiModel || undefined),
      mediaAnalyzed: hasAttachedMedia ? config?.provider !== 'public' : undefined,
    };

    // Fetch relevant memories + Boy's shop repair style from Local Memory
    const activeBikeModel = storeContext?.activeJob?.bikeModel || '';
    const promptMemories = aiMemoryService.getMemoriesForPrompt(message, activeBikeModel);

    try {
      if (!canReachNetwork) throw new Error('Offline mode is active; using Local-0.1 without a network request');

      const mergedImages = [
        ...(image ? [image] : []),
        ...(Array.isArray(videoFrames) ? videoFrames.slice(0, 4) : []),
      ];

      // คีย์ที่ลูกพี่ตั้งเองในเมนูตั้งค่า (เก็บในเครื่องนี้) ถูกส่งไปให้เซิร์ฟเวอร์ของเราเท่านั้น
      // เพื่อใช้เรียก Gemini แทนคีย์ของเซิร์ฟเวอร์ — ถ้าไม่มีคีย์ ระบบยังใช้สายสำรองตามเดิม
      const localApiKey = config?.geminiApiKey || getLocalGeminiKey();
      const res = await fetch(apiUrl('/api/chat'), {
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
          storeContext: {
            ...(storeContext && typeof storeContext === 'object' ? storeContext : {}),
            // ส่งเฉพาะรายการ OEM ที่เกี่ยวข้องกับคำถามนี้ ไม่ส่งคลังทั้งก้อนขึ้น API
            partsKnowledge: relevantFicheKnowledge(message),
          },
          // syncContext ไม่ถูกส่งขึ้นเซิร์ฟเวอร์แล้ว (ไม่มีฝั่งไหนอ่าน) — ใช้เฉพาะตอนตอบออฟไลน์ในเครื่อง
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
              departmentNote: parsed.meta.departmentNote,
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
      if (canReachNetwork) {
        console.warn('AI API stream error — ให้ Local-0.1 (AI ออฟไลน์ภาษาอีสานของร้าน) ตอบแทน:', err?.message || err);
      }

      resolvedMeta = {
        source: 'offline_isan',
        model: OFFLINE_AI_MODEL,
        mediaAnalyzed: hasAttachedMedia ? false : undefined,
        reason: hasAttachedMedia
          ? 'เครื่องนี้เชื่อมต่อเซิร์ฟเวอร์/AI ไม่ได้ จึงยังไม่ได้วิเคราะห์ไฟล์ภาพ/วิดีโอ/เสียงที่แนบมา — ตอบจากคลังความรู้ในเครื่องร้าน (ภาษาอีสาน)'
          : 'เครื่องนี้เชื่อมต่อเซิร์ฟเวอร์/AI ไม่ได้ — ตอบจากคลังความรู้ในเครื่องร้าน (ภาษาอีสาน)',
      };
      onMeta?.(resolvedMeta);

      const offlineCtx = buildOfflineContext(
        offlineContext,
        storeContext,
        syncContext,
        hasAttachedMedia,
        speechService.getSpeechRate(),
        isConciseVoice,
      );
      fullText = answerOfflineIsan(
        message,
        offlineCtx,
        groundedShopPartsAnswer(message, relevantFicheKnowledge(message)) ||
          groundedPartsAnswer(message, { store: defaultKnowledgeStore() }),
      );
      onChunk?.(fullText);
    }

    // A Local-0.1 response is generated in the browser/server, so direct shop commands can
    // still become validated action cards even when no cloud model returned one. The card
    // remains pending confirmation; mutations and tool opens never run automatically.
    if (resolvedMeta.source === 'offline_isan' || resolvedMeta.source === 'offline_fallback') {
      offlineDirectAction = detectOfflineActionCard(message);
      if (offlineDirectAction) {
        const actionLabel = offlineDirectAction.action.summary || offlineDirectAction.action.title;
        fullText = `[AI ออฟไลน์ร้าน · ภาษาอีสาน · ${OFFLINE_AI_MODEL}]\nน้องตรวจคำสั่งในเครื่องร้านแล้วเด้อ: ${actionLabel}\nข้อมูลยังบ่เปลี่ยนจนกว่าลูกพี่กดยืนยันการ์ดนี้\n\n${offlineDirectAction.marker}`;
        onChunk?.(fullText);
      }
    }

    // --- Intelligent Parts Extraction (Strictly clean spare parts only) ---
    // 1. Check for AI's explicit <!--RECOMMENDED_PARTS:[...]--> tag
    // เก็บแยกเป็น "ถังตามรายการอะไหล่" ด้วย — 1 ถัง = อะไหล่ 1 รายการ (ตัวเลือกในถังคือร้าน/รายการที่เจอ)
    // ถ้าเทรวมเหมือนเดิม จะแยกไม่ออกว่าการ์ดใบไหนเป็นตัวเลือกของอะไหล่ชิ้นไหน → ขึ้นเป็นตั้ง ๆ ในแชท
    const partsByQuery: Array<{ label: string; query: string; parts: BigGoPart[] }> = [];
    const partsTagMatch = fullText.match(/<!--RECOMMENDED_PARTS:([\s\S]*?)-->/);
    if (canReachNetwork && !offlineDirectAction && partsTagMatch) {
      try {
        const rawList = JSON.parse(partsTagMatch[1]);
        if (Array.isArray(rawList)) {
          for (const item of rawList) {
            const cleanItemName = typeof item === 'string' ? item.trim() : '';
            if (cleanItemName) {
              if (shopPartSearchBlocked(`${message} ${cleanItemName}`)) continue;
              // คำที่ AI สกัดมาอาจเป็นคำปากตลาด → แปลงเป็นคำการค้า/แคตตาล็อกก่อนค้น (ค้นตรงขึ้น ลดการค้นซ้ำ)
              const searchQuery =
                fichePartSearchAliases(`${message} ${cleanItemName}`)[0] ||
                primarySearchTerm(cleanItemName) ||
                shopPartSearchAliases(cleanItemName)[0] ||
                cleanItemName;
              const matches = await biggoService.searchParts(searchQuery);
              recommendedParts.push(...matches);
              partsByQuery.push({ label: cleanItemName, query: searchQuery, parts: matches });
            }
          }
        }
      } catch (e) {
        console.warn('Failed to parse recommended parts JSON', e);
      }
    }

    // 2. If no tag from AI, check ONLY if user explicitly asked to search or price spare parts
    if (canReachNetwork && !offlineDirectAction && recommendedParts.length === 0) {
      const isAskingForParts = /(?:ราคา|อะไหล่|หาของ|สั่งซื้อ|เบิกอะไหล่|เช็คราคา|ขอราคา|มีของไหม|มีอะไหล่)/i.test(message);
      if (isAskingForParts) {
        const cleanUserPart = biggoService.cleanPartSearchQuery(message);
        if (cleanUserPart && !shopPartSearchBlocked(message)) {
          const enrichedQuery =
            fichePartSearchAliases(message)[0] ||
            primarySearchTerm(cleanUserPart) ||
            shopPartSearchAliases(cleanUserPart)[0] ||
            cleanUserPart;
          const matches = await biggoService.searchParts(enrichedQuery);
          recommendedParts.push(...matches);
          partsByQuery.push({ label: cleanUserPart, query: enrichedQuery, parts: matches });
        }
      }
    }

    // บันทึก "ความเข้าใจออนไลน์" ลงคลังในเครื่อง (localStorage) — โหมดออฟไลน์/ครั้งถัดไปใช้ได้ทันที
    // โดยไม่ต้องเผาโควต้าค้นซ้ำ: จำคู่ "คำที่ช่างพิมพ์ → ชื่อชิ้นส่วนที่ค้นเจอจริง" พร้อม provenance
    if (partsByQuery.length) {
      const learnedNames = Array.from(
        new Set(partsByQuery.flatMap((g) => [g.label, ...g.parts.slice(0, 3).map((x) => x.name)])),
      ).slice(0, 12);
      rememberPartNames(defaultKnowledgeStore(), message, learnedNames, 'online');
    }

    // จัดเป็นกลุ่ม "1 รายการอะไหล่ = ไม่เกิน 4 ร้าน" — รายการที่ค้นไม่เจอจะถูกทิ้ง (ไม่ขึ้นกลุ่มว่างในแชท)
    // พร้อม "ด่านตรวจกับคลังชิ้นส่วนของร้าน": ผลจากตลาด/AI ที่เป็นคนละชิ้นกับที่ช่างถาม ต้องไม่โผล่ให้กดสั่งผิด
    // (มติลูกพี่ 2026-12-02: ข้อมูลออนไลน์มาจากหลายที่ทำให้งง → คลังร้านต้องเป็นราก และห้ามพังเงียบ ต้องบอกเหตุผล)
    const vetNotes: string[] = [];
    const partGroups = buildOfferGroups(partsByQuery).filter((group) => {
      const asked = group.label || group.query;
      const names = [...group.offers, ...(group.moreOffers || [])].map((o) => String(o?.name || '')).filter(Boolean);
      const vet = vetOfferGroup({ asked, names });
      if (vet.verdict === 'ok') return true;
      // บันทึกข้อขัดแย้งไว้ในเครื่องก่อน (แล้วค่อยซิงค์ตามรอบ) ให้ช่างตัดสินว่ายึดของร้านหรือรับของออนไลน์
      recordPartConflict({
        asked,
        shopTerm: lookupPartTerm(asked)?.term.trade || asked,
        got: vet.wrongNames.length ? vet.wrongNames : vet.unsureNames,
        verdict: vet.verdict,
        reason: vet.reason,
      });
      vetNotes.push(vet.verdict === 'drop' ? `ตัดตัวเลือก "${asked}" ออก — ${vet.reason}` : vet.reason);
      return vet.verdict !== 'drop';
    });
    if (vetNotes.length) {
      // ไม่ตัดทิ้งเงียบ ๆ — บอกช่างตรง ๆ ในแชทว่าตรวจกับคลังร้านแล้วเจออะไร
      fullText = `${String(fullText || '').trim()}\n\n⚠️ ตรวจกับคลังชิ้นส่วนของร้านก่อนโชว์ตัวเลือก: ${vetNotes.join(' · ')}`;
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
    const learnedMemory = offlineDirectAction ? null : aiMemoryService.detectAndLearnFromChat(message, fullText, {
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
      partGroups,
      learnedMemory,
      suggestions,
      aiSource: resolvedMeta.source,
      aiModel: resolvedMeta.model,
      mediaAnalyzed: resolvedMeta.mediaAnalyzed,
      aiNotice: resolvedMeta.reason || resolvedMeta.departmentNote,
    };
  },

  /**
   * Check Public AI (no-key backup) status on backend
   */
  async checkPublicAiStatus(): Promise<{ isConnected: boolean; providers: Array<{ id: string; name: string; reachable: boolean; note: string }> }> {
    try {
      const res = await fetch(apiUrl('/api/public-ai/status'));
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
