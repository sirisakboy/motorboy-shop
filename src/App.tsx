import React, { useState, useEffect, useMemo, useCallback, useRef, lazy, Suspense } from 'react';
import { ChatMessage, PendingSyncItem, InventoryItem, AIConfig, BigGoPart, ActiveJob, Customer, GarageAction, BigGoPartOfferGroup } from './types';
import { biggoService } from './services/biggoService';
import { mergeOfferGroups, chosenDecision, skippedDecision } from './lib/biggoOfferGroups';
import {
  applyStockAdjustments,
  calculateInvoiceTotals,
  enrichInvoiceItemsWithInventoryCost,
  bigGoPartInvoiceLine,
  PAYMENT_METHOD_LABELS,
  type StockDeltaRequest,
  type StockAdjustmentResult,
} from './services/invoiceMath';
import { useLocalStorage } from './hooks/useLocalStorage';
import { migrateAIConfig } from './lib/aiConfigMigration';
import { useInventory } from './hooks/useInventory';
import { useCustomers } from './hooks/useCustomers';
import { GarageLayout } from './layouts/GarageLayout';
import { parseActionFromText } from './services/garageActionEngine';
import { applyInventoryMutationOperations, inventoryOperationsFromActionData } from './services/inventoryBotActions';
import { syncManager } from './lib/syncManager';
import {
  fieldSymptomHistoryItemId,
  normalizeLocalOnlyVisualHistoryItems,
  PENDING_SYNC_ITEMS_STORAGE_KEY,
  removeLocalOnlyVisualHistoryItem,
  saveLocalOnlyVisualHistoryItem,
  toFieldSymptomHistoryItem,
  type VisualSymptomRecord,
} from './services/fieldSymptomService';
import type { ExtractedVideoResult } from './lib/mediaExtractor';
import { approvalPromptForAction, APPROVAL_CANCEL_ID, APPROVAL_CONFIRM_INVOICE_ID } from './lib/approvalQuickRow';
import { haptic, HAPTIC_CANCEL_MS, HAPTIC_CONFIRM_MS } from './lib/haptics';
import { aiMemoryService } from './services/aiMemoryService';
import { AnimatedEmoji } from './components/ui/AnimatedEmoji';
import { useToast } from './contexts/ToastContext';
import type { CalendarPrefill } from './components/RepairCalendarModal';
import {
  APPOINTMENT_KIND_LABELS,
  buildAppointmentContext,
  getAppointmentStats,
  type AppointmentKind,
  type AppointmentStats,
} from './services/appointmentService';
import { SyncNotification } from './components/SyncNotification';
import { RCMB_MASCOT_AVATAR, RCMB_MASCOT_CHARACTER, RCMB_MASCOT_POSES } from './assets/logo';
import { shouldShowMascotFallbackNotice } from './components/mascot/mascot.character';
import { stripHiddenTags } from './services/aiText';
import { loadAIService } from './services/aiServiceLoader';
import { MascotChatPanel, type MascotMode } from './components/mascot/MascotChatPanel';
import { MascotOverlay } from './components/mascot/MascotOverlay';
import { useMascotUi } from './components/mascot/useMascotUi';
import { MASCOT_ACTIVITY_PRESENTATION, mascotActivityForState, mascotStateForActivity } from './components/mascot/mascot.activity';
import { useMascotRuntime } from './components/mascot/useMascotRuntime';
import {
  createMascotPageMenuActions,
  findMascotPageRoot,
  getMascotPageControlLabel,
  getVisibleMascotPageControls,
  MASCOT_PAGE_CONTROL_SELECTOR,
} from './components/mascot/mascot.pageMenu';
import type { MascotActivity, MascotAccent, MascotVisualState } from './components/mascot/mascot.types';
import { buildScreenContext, buildSuggestions, type MascotScreenId, type MascotLiveData } from './services/mascotContext';
import { speechService } from './services/speechService';
import {
  addPartsToActiveJob,
  generateRepairSummary as buildRepairSummary,
  repairSummaryToInvoiceCustomer,
  type RepairSummary,
  type ChatSnippet,
} from './services/repairSummaryService';
import { getCustomerRepairSummary } from './services/customerRepairHistory';
import { getAiDiagnosis } from './services/autoBillService';
import {
  analyzeInventoryDemand,
  DEFAULT_INVENTORY_BOT_SETTINGS,
  isInventoryBotDue,
  normalizeInventoryBotSettings,
  type InventoryBotSettings,
} from './services/inventoryPlanning';

// หน้าต่างเครื่องมือ/โมดัลหนักๆ โหลดแยกไฟล์ (code-split) — หน้าแชทขึ้นก่อน ที่เหลือตามมาเบื้องหลัง
// เดิมทุกอย่างรวมก้อนเดียว ~1.9 MB ต้องโหลดจบก่อนถึงจะเห็นหน้าแรก (ช้ามากบนเน็ตมือถือหน้าร้าน)
const SettingsModal = lazy(() => import('./components/SettingsModal').then((m) => ({ default: m.SettingsModal })));
const CustomerDatabase = lazy(() => import('./components/CustomerDatabase').then((m) => ({ default: m.CustomerDatabase })));
const CustomerRepairHistoryModal = lazy(() => import('./components/CustomerRepairHistoryModal').then((m) => ({ default: m.CustomerRepairHistoryModal })));
const QuickInvoiceModal = lazy(() => import('./components/QuickInvoiceModal').then((m) => ({ default: m.QuickInvoiceModal })));
const NewCaseModal = lazy(() => import('./components/NewCaseModal').then((m) => ({ default: m.NewCaseModal })));
const OfflineSyncModal = lazy(() => import('./components/OfflineSyncModal').then((m) => ({ default: m.OfflineSyncModal })));
const InventoryTrackerModal = lazy(() => import('./components/InventoryTrackerModal').then((m) => ({ default: m.InventoryTrackerModal })));
const MaintenanceScheduleModal = lazy(() => import('./components/MaintenanceScheduleModal').then((m) => ({ default: m.MaintenanceScheduleModal })));
const RepairCalendarModal = lazy(() => import('./components/RepairCalendarModal').then((m) => ({ default: m.RepairCalendarModal })));
const PartInspectorModal = lazy(() => import('./components/PartInspectorModal').then((m) => ({ default: m.PartInspectorModal })));
const EngineSoundAnalyzerModal = lazy(() => import('./components/EngineSoundAnalyzerModal').then((m) => ({ default: m.EngineSoundAnalyzerModal })));
const PartsVisualLibrary = lazy(() => import('./components/PartsVisualLibrary').then((m) => ({ default: m.PartsVisualLibrary })));
const ObdScannerModal = lazy(() => import('./components/ObdScannerModal').then((m) => ({ default: m.ObdScannerModal })));
const VoiceCallModal = lazy(() => import('./components/VoiceCallModal').then((m) => ({ default: m.VoiceCallModal })));
const HandsFreeDashboardModal = lazy(() => import('./components/HandsFreeDashboardModal').then((m) => ({ default: m.HandsFreeDashboardModal })));
const NotebookModal = lazy(() => import('./components/NotebookModal').then((m) => ({ default: m.NotebookModal })));
const ToolMaintenanceModal = lazy(() => import('./components/ToolMaintenanceModal').then((m) => ({ default: m.ToolMaintenanceModal })));
const ValveSpecsModal = lazy(() => import('./components/modals/ValveSpecsModal').then((m) => ({ default: m.ValveSpecsModal })));
const WiringDiagramModal = lazy(() => import('./components/modals/WiringDiagramModal').then((m) => ({ default: m.WiringDiagramModal })));
const EvBikeManualModal = lazy(() => import('./components/EvBikeManualModal').then((m) => ({ default: m.EvBikeManualModal })));
const AIMemoryModal = lazy(() => import('./components/AIMemoryModal').then((m) => ({ default: m.AIMemoryModal })));
const Dashboard = lazy(() => import('./components/Dashboard').then((m) => ({ default: m.Dashboard })));
const AIChatAnalyzer = lazy(() => import('./components/chat/AIChatAnalyzer').then((m) => ({ default: m.AIChatAnalyzer })));
const JobPartsTracker = lazy(() => import('./components/chat/JobPartsTracker').then((m) => ({ default: m.JobPartsTracker })));
const ChatInputBar = lazy(() => import('./components/chat/ChatInputBar').then((m) => ({ default: m.ChatInputBar })));

export default function App() {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'init-1',
      role: 'assistant',
      content: 'สวัสดีครับลูกพี่ พร้อมลุยงานครับ ⚡',
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    }
  ]);

  const [input, setInput] = useState(() => {
    return localStorage.getItem('motorboy:draft_input') || '';
  });

  useEffect(() => {
    const timeoutId = setTimeout(() => {
      localStorage.setItem('motorboy:draft_input', input);
    }, 1000);
    return () => clearTimeout(timeoutId);
  }, [input]);

  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [selectedAudio, setSelectedAudio] = useState<{ dataUrl: string; fileName: string; sizeMb: number } | null>(null);
  const [selectedVideo, setSelectedVideo] = useState<ExtractedVideoResult | null>(null);
  const [preliminaryEstimate, setPreliminaryEstimate] = useState<boolean>(false);
  const [lastActionUndo, setLastActionUndo] = useState<{
    actionId: string;
    label: string;
    restore: () => void;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [activeCase, setActiveCase] = useState<string>('');
  const [ttsEnabled, setTtsEnabled] = useLocalStorage<boolean>('motorboy:tts', true);

  const [aiConfig, setAiConfig] = useLocalStorage<AIConfig>('motorboy:ai_config', {
    provider: 'gemini',
  });

  // Migrate old provider settings and erase legacy credentials from this browser's local storage.
  useEffect(() => {
    const migrated = migrateAIConfig(aiConfig);
    if (migrated) setAiConfig(migrated);
  }, [aiConfig, setAiConfig]);

  // มาสคอต AI ลอยอิสระ: พับ / กาง / เต็มจอ — แทนหน้าแชทเดิม ตามช่างไปทุกหน้าต่าง
  const [mascotMode, setMascotMode] = useState<MascotMode>('closed');
  const openMascot = useCallback(() => setMascotMode((m) => (m === 'closed' ? 'panel' : m)), []);
  // ตัวละครลอย + กล่องข้อความสั้น (เปิดกล่อง / ย่อ / เงียบ)
  const mascotUi = useMascotUi();
  const { openBubble: openMascotBubble } = mascotUi;
  const [aiSpeaking, setAiSpeaking] = useState(false);
  useEffect(() => speechService.subscribeSpeaking((speaking) => setAiSpeaking(speaking)), []);
  // ส่งข้อความล่าสุดไม่สำเร็จ → มาสคอตขึ้นสถานะเตือน
  const [chatFailed, setChatFailed] = useState(false);
  const {
    snapshot: mascotRuntimeSnapshot,
    setState: setMascotRuntimeState,
    reset: resetMascotRuntime,
  } = useMascotRuntime();
  const requestMascotActivity = useCallback((activity: MascotActivity, requestId: number | undefined, reason: string) => {
    setMascotRuntimeState(
      mascotStateForActivity(activity),
      { source: 'chat', ...(requestId === undefined ? {} : { flowId: `chat:${requestId}` }) },
      reason,
    );
  }, [setMascotRuntimeState]);
  const mascotRequestIdRef = useRef(0);
  const mascotRequestInFlightRef = useRef(false);
  const mascotActivityWaitTimerRef = useRef<number | null>(null);
  const clearMascotActivityTimers = useCallback(() => {
    if (mascotActivityWaitTimerRef.current !== null) window.clearTimeout(mascotActivityWaitTimerRef.current);
    mascotActivityWaitTimerRef.current = null;
  }, []);
  useEffect(() => () => {
    clearMascotActivityTimers();
    mascotRequestInFlightRef.current = false;
  }, [clearMascotActivityTimers]);
  // หน้าที่ถามล่าสุด — กล่องข้อความโชว์คำตอบเฉพาะตอนยังอยู่หน้านั้น เปลี่ยนหน้าแล้วกลับไปทักเรื่องของหน้าใหม่
  const [replyScreenId, setReplyScreenId] = useState<string | null>(null);
  const [seenAssistantId, setSeenAssistantId] = useState<string | null | undefined>(undefined);
  // ทางลัดที่ AI คิดให้หลังคำตอบล่าสุด (ผูกกับหน้าที่ถามตอนนั้น — เปลี่ยนหน้าแล้วใช้ชุดของหน้าใหม่)
  const [aiSuggestions, setAiSuggestions] = useState<{ screenId: string; items: string[] } | null>(null);
  const [suggestionSeed, setSuggestionSeed] = useState(0);
  const [mascotPageMenuActions, setMascotPageMenuActions] = useState<Array<{ id: string; label: string; kind: string; onRun: () => void }>>([]);
  const mascotScreenIdRef = useRef<MascotScreenId>('dashboard');
  const [lastUserText, setLastUserText] = useState('');
  const [partsCost, setPartsCost] = useState('');
  const [laborFee, setLaborFee] = useState('');

  // Sidebar & Modal states
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isInventoryOpen, setIsInventoryOpen] = useState(false);
  const [isCustomerDatabaseOpen, setIsCustomerDatabaseOpen] = useState(false);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [hasOpenedHistoryModal, setHasOpenedHistoryModal] = useState(false);
  const openHistoryModal = () => {
    setHasOpenedHistoryModal(true);
    setIsHistoryOpen(true);
  };
  const [isQuickInvoiceOpen, setIsQuickInvoiceOpen] = useState(false);
  const [isSyncModalOpen, setIsSyncModalOpen] = useState(false);
  const [isMaintenanceOpen, setIsMaintenanceOpen] = useState(false);
  // ปฏิทินนัดหมายงานซ่อม (คิวงานในเครื่องร้าน — ไม่พึ่ง Google Calendar)
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);
  const [calendarPrefill, setCalendarPrefill] = useState<CalendarPrefill | null>(null);
  // บริบทคิวงานสำหรับส่งให้ AI (ตอบคำถาม "พรุ่งนี้มีคิวกี่คัน" จากข้อมูลจริง ไม่ใช่เดา)
  const [appointmentCtx, setAppointmentCtx] = useState<{ stats: AppointmentStats; upcoming: string[] } | null>(null);
  const refreshAppointmentCtx = useCallback(async () => {
    try {
      const [stats, upcoming] = await Promise.all([getAppointmentStats(), buildAppointmentContext(6)]);
      setAppointmentCtx({ stats, upcoming });
    } catch {
      // IndexedDB ไม่พร้อม (เช่นโหมดไม่เก็บข้อมูล) — ข้ามเงียบๆ AI ยังทำงานได้ปกติ
    }
  }, []);
  const [isPartInspectorOpen, setIsPartInspectorOpen] = useState(false);
  const [isSoundAnalyzerOpen, setIsSoundAnalyzerOpen] = useState(false);
  const [isPartsLibraryOpen, setIsPartsLibraryOpen] = useState(false);
  const [isObdScannerOpen, setIsObdScannerOpen] = useState(false);
  const [isVoiceCallOpen, setIsVoiceCallOpen] = useState(false);
  const [isHandsFreeOpen, setIsHandsFreeOpen] = useState(false);
  // สมุดโน๊ตเสียงช่างมือเลอะ (เปิด + อัดทันทีเมื่อสั่ง "จดงาน")
  const [isNotebookOpen, setIsNotebookOpen] = useState(false);
  const [notebookAutoRecord, setNotebookAutoRecord] = useState(false);
  const [isToolMaintenanceOpen, setIsToolMaintenanceOpen] = useState(false);
  const [isValveSpecsOpen, setIsValveSpecsOpen] = useState(false);
  const [isWiringDiagramOpen, setIsWiringDiagramOpen] = useState(false);
  // คู่มือซ่อมจักรยานไฟฟ้า/รถไฟฟ้า (E-Bike 350W) — ค่าสเปก EV, ลำดับวินิจฉัย, ความปลอดภัยงานไฟ 48V
  const [isEvManualOpen, setIsEvManualOpen] = useState(false);
  const [evManualTab, setEvManualTab] = useState<'spec' | 'diagnose' | 'safety' | 'schedule' | 'wiring' | 'codes'>('spec');
  const [isAIMemoryOpen, setIsAIMemoryOpen] = useState(false);
  const [memoryCount, setMemoryCount] = useState(() => aiMemoryService.getMemories().length);
  const [selectedInvoicePart, setSelectedInvoicePart] = useState<{ name: string; price: number; cost?: number; type?: 'part' | 'labor'; partId?: string; partNo?: string; note?: string } | null>(null);

  useEffect(() => {
    const unsub = aiMemoryService.subscribe((list) => {
      setMemoryCount(list.length);
    });
    return unsub;
  }, []);

  // Customers & Repair Workflow Integration
  const {
    customers,
    setCustomers,
    restoreCustomers,
    addCustomer,
    updateCustomer,
    deleteCustomer,
    recordCustomerTransaction,
    revertCustomerTransaction,
  } = useCustomers();

  // Active Job state (The currently active vehicle and customer being diagnosed)
  const [activeJob, setActiveJob] = useState<ActiveJob>({
    bikeModel: '',
    status: 'pending',
    partsUsed: [],
    laborItems: [],
    totalPartsCost: 0,
    totalLaborCost: 0,
  });

  // Workflow Modal States
  const [isNewCaseModalOpen, setIsNewCaseModalOpen] = useState(false);
  const [prefillCustomerForNewCase, setPrefillCustomerForNewCase] = useState<Customer | null>(null);
  const [invoiceCustomer, setInvoiceCustomer] = useState<{
    name?: string;
    phone?: string;
    licensePlate?: string;
    bikeModel?: string;
    laborFee?: number;
    partsTotal?: number;
    lineItems?: Array<{ name: string; price: number; quantity?: number; cost?: number; type: 'part' | 'labor'; note?: string; partNo?: string; partId?: string }>;
    symptoms?: string;
    diagnosis?: string;
    workDone?: string[];
    packageName?: string;
    warranty?: string;
    toolsToPrepare?: string[];
    invoiceTitle?: string;
    invoiceDetails?: string;
    billMode?: 'shop' | 'own-parts';
  } | null>(null);
  const [repairSummaryForInvoice, setRepairSummaryForInvoice] = useState<RepairSummary | null>(null);
  const [editingInvoice, setEditingInvoice] = useState<PendingSyncItem | null>(null);
  const [historyFilterCustomer, setHistoryFilterCustomer] = useState<string | null>(null);

  // Connection status
  const [isOnline, setIsOnline] = useState<boolean>(() => typeof navigator !== 'undefined' ? navigator.onLine : true);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const handleToggleOnline = () => {
    setIsOnline(prev => !prev);
  };

  // Pending items for sync
  // คิวเริ่มว่าง — ไม่ seed งานซ่อมตัวอย่างแล้ว (ร้านจริงต้องเห็นแต่งานจริง ยอดขาย/ประวัติจะได้ไม่เพี้ยน)
  const [pendingItems, setPendingItems] = useLocalStorage<PendingSyncItem[]>(PENDING_SYNC_ITEMS_STORAGE_KEY, []);
  const [inventoryBotSettings, setInventoryBotSettings] = useLocalStorage<InventoryBotSettings>(
    'motorboy:inventory_bot_settings_v1',
    DEFAULT_INVENTORY_BOT_SETTINGS,
  );
  const [inventoryBotLastRunAt, setInventoryBotLastRunAt] = useLocalStorage<string | null>(
    'motorboy:inventory_bot_last_run_v1',
    null,
  );
  const inventoryBotRunStartedAtRef = useRef(0);
  const safeInventoryBotSettings = useMemo(
    () => normalizeInventoryBotSettings(inventoryBotSettings),
    [inventoryBotSettings],
  );
  const [archivedInvoiceHistory, setArchivedInvoiceHistory] = useState<PendingSyncItem[]>([]);

  // Migration: remove the old fake repair card and force every visual-library history row to local_only.
  useEffect(() => {
    if (!Array.isArray(pendingItems)) return;
    const cleaned = pendingItems.filter(
      (item) => !(item.id === 'item-1' && item.customerName === 'คุณสมชาย ใจดี' && (item.title || '').includes('(Local Mode)'))
    );
    const normalized = normalizeLocalOnlyVisualHistoryItems(cleaned);
    if (JSON.stringify(normalized) === JSON.stringify(pendingItems)) return;
    try {
      const serialized = JSON.stringify(normalized);
      window.localStorage.setItem(PENDING_SYNC_ITEMS_STORAGE_KEY, serialized);
      if (window.localStorage.getItem(PENDING_SYNC_ITEMS_STORAGE_KEY) !== serialized) {
        throw new Error('LocalStorage read-back did not match');
      }
      setPendingItems(normalized);
    } catch (error) {
      console.warn('Could not migrate local-only visual history; generic queue still blocks visual-library rows:', error);
    }
  }, [pendingItems, setPendingItems]);

  const handleAddPendingItem = async (item: Omit<PendingSyncItem, 'id' | 'createdAt' | 'status'>) => {
    const newItem = await syncManager.queueOfflineItem(item);
    setPendingItems(prev => [newItem, ...prev]);
  };

  const handleSyncSymptomToCustomerHistory = async (record: VisualSymptomRecord) => {
    const historyItem = toFieldSymptomHistoryItem({ ...record, syncedToCustomerHistory: true });
    const existing = pendingItems.find((item) => item.id === historyItem.id);
    const localHistoryItem = {
      ...historyItem,
      createdAt: existing?.createdAt || historyItem.createdAt,
      updatedAt: record.updatedAt,
      status: 'local_only' as const,
    };
    const savedItems = saveLocalOnlyVisualHistoryItem(
      localHistoryItem,
      pendingItems,
      typeof window !== 'undefined' ? window.localStorage : null,
    );
    setPendingItems(savedItems);
    // No generic sync-queue write: persisted localStorage read-back is the success condition.
  };

  const handleRemoveSymptomFromCustomerHistory = async (recordId: string) => {
    const historyId = fieldSymptomHistoryItemId(recordId);
    const savedItems = removeLocalOnlyVisualHistoryItem(
      historyId,
      pendingItems,
      typeof window !== 'undefined' ? window.localStorage : null,
    );
    setPendingItems(savedItems);
    await syncManager.removeOfflineItem(historyId);
  };

  // Inventory Hook
  const {
    items: inventoryItems,
    setItems: setInventoryItems,
    updateStock: handleUpdateStock,
    updateItem,
    addItem: handleAddInventoryItem,
    deleteItem: handleDeleteInventoryItem,
    restoreItems: restoreInventoryItems,
    adjustStockBatch,
  } = useInventory();
  const inventoryNeedsCloudSyncRef = useRef(false);

  const refreshArchivedInvoiceHistory = useCallback(async () => {
    const archived = await syncManager.getArchivedInvoiceHistory();
    setArchivedInvoiceHistory(archived);
  }, []);

  useEffect(() => {
    let active = true;
    syncManager.getArchivedInvoiceHistory().then((archived) => {
      if (active) setArchivedInvoiceHistory(archived);
    });
    return () => { active = false; };
  }, []);

  const inventoryInvoiceHistory = useMemo(
    () => [...pendingItems, ...archivedInvoiceHistory],
    [pendingItems, archivedInvoiceHistory],
  );
  const inventoryDemandReport = useMemo(
    () => analyzeInventoryDemand(inventoryItems, inventoryInvoiceHistory, {
      asOf: new Date(),
      salesWindowDays: safeInventoryBotSettings.salesWindowDays,
      targetCoverageDays: safeInventoryBotSettings.targetCoverageDays,
    }),
    [inventoryItems, inventoryInvoiceHistory, inventoryBotLastRunAt, safeInventoryBotSettings],
  );

  const lowStockCount = useMemo(() => {
    return inventoryItems.filter(item => item.stock <= item.minThreshold).length;
  }, [inventoryItems]);

  const { showToast } = useToast();

  const runInventoryBotReview = useCallback((notify = true) => {
    const now = new Date();
    inventoryBotRunStartedAtRef.current = now.getTime();
    const report = analyzeInventoryDemand(inventoryItems, inventoryInvoiceHistory, {
      asOf: now,
      salesWindowDays: safeInventoryBotSettings.salesWindowDays,
      targetCoverageDays: safeInventoryBotSettings.targetCoverageDays,
    });
    setInventoryBotLastRunAt(now.toISOString());
    if (!notify) return report;

    const demandSuggestions = report.recommendations.filter((item) => item.suggestedOrderQty > 0).length;
    const attentionCount = report.recommendations.length;
    if (attentionCount > 0) {
      showToast(
        `🤖 บอทคลังออฟไลน์ตรวจพบ ${attentionCount} รายการถึงเกณฑ์/ควรตรวจเติม${demandSuggestions > 0 ? ` · ${demandSuggestions} รายการคำนวณจำนวนเติมจากบิลจริง` : ''} — ไม่มีการแก้สต็อกหรือสั่งซื้ออัตโนมัติ`,
        'info',
      );
    } else if (!report.salesDataAvailable) {
      showToast('🤖 ตรวจคลังแล้ว แต่ยังไม่มีบิลที่จับคู่ยอดตัดสต็อกได้ จึงยังคาดจำนวนซื้อจากยอดใช้ไม่ได้', 'info');
    } else {
      showToast('🤖 ตรวจคลังออฟไลน์แล้ว ยังไม่พบรายการต่ำกว่าเกณฑ์หรือควรเติมตามเป้าหมายที่ตั้งไว้', 'success');
    }
    return report;
  }, [inventoryItems, inventoryInvoiceHistory, safeInventoryBotSettings, setInventoryBotLastRunAt, showToast]);

  useEffect(() => {
    if (!safeInventoryBotSettings.enabled) return;
    const runIfDue = () => {
      const now = Date.now();
      const intervalMs = safeInventoryBotSettings.reviewEveryHours * 60 * 60 * 1000;
      if (now - inventoryBotRunStartedAtRef.current < intervalMs) return;
      if (isInventoryBotDue(inventoryBotLastRunAt, now, safeInventoryBotSettings.reviewEveryHours)) {
        runInventoryBotReview(true);
      }
    };
    runIfDue();
    const timer = setInterval(runIfDue, 60 * 60 * 1000);
    return () => clearInterval(timer);
  }, [safeInventoryBotSettings.enabled, safeInventoryBotSettings.reviewEveryHours, inventoryBotLastRunAt, runInventoryBotReview]);

  const handleSyncAll = useCallback(async (
    customAccount?: { email: string; name: string; role: string },
    inventoryOverride?: InventoryItem[],
  ) => {
    // ไม่มีระบบล็อกอิน: ซิงค์ในนาม "ช่างประจำเครื่อง" ของเครื่องนี้เสมอ
    const activeAccount = customAccount || {
      email: 'local-device',
      name: 'ช่างประจำเครื่อง',
      role: 'mechanic',
    };
    syncManager.setSyncedByAccount(activeAccount);

    const result = await syncManager.syncAllWithCloud({
      customers,
      inventoryItems: inventoryOverride ?? inventoryItems,
      pendingItems,
      isOnline,
    });

    setCustomers(result.mergedCustomers);
    setInventoryItems(result.mergedInventory);
    setPendingItems(result.mergedPendingItems);
    if (result.weeklyHygieneRan) await refreshArchivedInvoiceHistory();

    if (result.cloudConnected) {
      inventoryNeedsCloudSyncRef.current = false;
      aiMemoryService.syncWithAdapters().catch(() => {});
    } else if (inventoryNeedsCloudSyncRef.current) {
      setIsSyncModalOpen(true);
    }

    showToast(
      <SyncNotification
        count={result.syncedCount}
        syncedBy={result.authEmail || activeAccount.email}
        cloudConnected={result.cloudConnected}
        requiresAuth={result.requiresAuth}
        conflictsResolved={result.conflictsResolved}
        strategyUsed={result.strategyUsed}
        weeklyHygieneRan={result.weeklyHygieneRan}
        centralKnowledgeCount={result.centralKnowledgeCount}
        archivedCount={result.weeklyAnalysis?.staleArchivedCount || 0}
        revision={result.pushedRevision}
      />,
      result.cloudConnected ? 'success' : result.requiresAuth ? 'info' : 'warning'
    );
    return result;
  }, [customers, inventoryItems, pendingItems, isOnline, setCustomers, setInventoryItems, setPendingItems, refreshArchivedInvoiceHistory, showToast]);

  const syncInventoryMutation = useCallback(async (updatedItems: InventoryItem[]) => {
    inventoryNeedsCloudSyncRef.current = true;
    const ownerPin = syncManager.getShopInventoryPin();
    if (!ownerPin) {
      setIsSyncModalOpen(true);
      showToast('📦 บันทึกการเปลี่ยนแปลงไว้ในเครื่องแล้ว · ใส่ PIN เจ้าของร้านในการ์ด Cloud Sync เพื่อซิงค์คลัง', 'info');
      return;
    }

    if (!isOnline) {
      setIsSyncModalOpen(true);
      showToast('📦 บันทึกการเปลี่ยนแปลงไว้ในเครื่องแล้ว · ออฟไลน์จึงยังซิงค์ไม่ได้; PIN เดิมจะคงอยู่และลองซิงค์เมื่อกลับมาออนไลน์', 'warning');
      return;
    }

    const pinStatus = await syncManager.verifyShopInventoryPin(ownerPin);
    if (pinStatus === 'connected') {
      await handleSyncAll(undefined, updatedItems);
      return;
    }

    if (pinStatus === 'invalid') {
      syncManager.clearShopInventoryPin();
      setIsSyncModalOpen(true);
      showToast('🔐 PIN เจ้าของร้านเดิมใช้ไม่ได้แล้ว · เปลี่ยนสต็อกไว้ในเครื่องก่อน กรุณาใส่ PIN ใหม่เพื่อซิงค์', 'warning');
      return;
    }

    if (pinStatus === 'offline') {
      setIsSyncModalOpen(true);
      showToast('📦 บันทึกในเครื่องแล้ว · ติดต่อ Cloud ไม่ได้ชั่วคราว; เก็บ PIN ไว้และจะลองซิงค์เมื่อออนไลน์', 'warning');
      return;
    }

    setIsSyncModalOpen(true);
    const reason = pinStatus === 'not_configured'
      ? 'เซิร์ฟเวอร์ยังไม่ได้ตั้งค่า Cloud Sync'
      : pinStatus === 'rate_limited'
        ? 'ตรวจ PIN ถี่เกินไป กรุณารอสักครู่'
        : 'ตรวจสอบ Cloud Sync ไม่สำเร็จ';
    showToast(`📦 บันทึกในเครื่องแล้ว · ${reason}; เปิดการ์ด Cloud Sync เพื่อตรวจสอบ`, 'warning');
  }, [handleSyncAll, isOnline, showToast]);

  const handleClearPendingItem = async (id: string) => {
    await syncManager.removeOfflineItem(id);
    setPendingItems(prev => prev.filter(i => i.id !== id));
  };

  const handleUpdatePendingItem = async (id: string, updates: Partial<PendingSyncItem>) => {
    await syncManager.updateOfflineItem(id, updates);
    setPendingItems(prev => prev.map(i => i.id === id ? { ...i, ...updates } : i));
  };

  const getInvoiceRestoreRequests = (invoice: PendingSyncItem): StockDeltaRequest[] => {
    if (Array.isArray(invoice.deductedParts) && invoice.deductedParts.length > 0) {
      return invoice.deductedParts
        .filter((p) => p.quantity > 0)
        .map((p) => ({ id: p.id, partNo: p.partNo, name: p.name, delta: p.quantity }));
    }
    if (invoice.billMode !== 'own-parts' && Array.isArray(invoice.items)) {
      return invoice.items
        .filter((i) => i.type !== 'labor' && (i.quantity || 1) > 0)
        .map((i) => ({ id: i.partId, partNo: i.partNo, name: i.name, delta: i.quantity || 1 }));
    }
    return [];
  };

  const handleDeductInventoryStock = (
    deductions: { id?: string; partNo?: string; name: string; quantity: number }[],
  ): StockAdjustmentResult => {
    const requests: StockDeltaRequest[] = deductions
      .map((d) => ({
        id: d.id,
        partNo: d.partNo,
        name: d.name,
        delta: -Math.max(0, Math.floor(Number(d.quantity) || 0)),
      }))
      .filter((r) => r.delta < 0);
    return adjustStockBatch(requests);
  };

  const handleVoidInvoice = async (invoice: PendingSyncItem) => {
    if (invoice.type !== 'invoice' || invoice.paymentStatus === 'cancelled') return;

    const restoreRequests = getInvoiceRestoreRequests(invoice);
    let restoredQty = 0;
    if (restoreRequests.length > 0) {
      const res = adjustStockBatch(restoreRequests);
      restoredQty = res.restored.reduce((sum, r) => sum + r.quantity, 0);
    }

    if (invoice.customerName && invoice.customerName !== 'ลูกค้าทั่วไป' && invoice.customerName !== 'ลูกค้าหน้าร้าน') {
      revertCustomerTransaction({
        customerId: invoice.customerId,
        customerName: invoice.customerName,
        licensePlate: invoice.licensePlate,
        amount: invoice.amount || 0,
        decrementCount: true,
        note: `ยกเลิกบิล #${invoice.billNo || invoice.id}`,
      });
    }

    await handleUpdatePendingItem(invoice.id, {
      paymentStatus: 'cancelled',
      cancelledAt: new Date().toISOString(),
      status: 'sync_pending',
      updatedAt: new Date().toISOString(),
    });

    showToast(
      restoredQty > 0
        ? `ยกเลิกบิล #${invoice.billNo || ''} และคืนอะไหล่เข้าคลัง ${restoredQty} ชิ้นเรียบร้อยแล้ว`
        : `ยกเลิกบิล #${invoice.billNo || ''} และปรับยอดลูกค้าเรียบร้อยแล้ว`,
      'info'
    );
  };

  const handleDeleteHistoryItem = async (id: string) => {
    const target = pendingItems.find((i) => i.id === id);
    if (target && target.type === 'invoice' && target.paymentStatus !== 'cancelled') {
      const restoreRequests = getInvoiceRestoreRequests(target);
      if (restoreRequests.length > 0) {
        adjustStockBatch(restoreRequests);
      }
      if (target.customerName && target.customerName !== 'ลูกค้าทั่วไป' && target.customerName !== 'ลูกค้าหน้าร้าน') {
        revertCustomerTransaction({
          customerId: target.customerId,
          customerName: target.customerName,
          licensePlate: target.licensePlate,
          amount: target.amount || 0,
          decrementCount: true,
          note: `ลบบิล #${target.billNo || target.id}`,
        });
      }
    }
    await handleClearPendingItem(id);
    showToast(
      target?.type === 'invoice' && target.paymentStatus !== 'cancelled'
        ? 'ลบบิลและคืนสต็อก/ยอดลูกค้าเรียบร้อยแล้ว'
        : 'ลบรายการออกจากประวัติแล้ว',
      'info'
    );
  };

  const handleUpdateInvoice = (
    invoiceId: string,
    updates: Partial<PendingSyncItem>,
    meta: {
      previousInvoice: PendingSyncItem;
      newDeductions: Array<{ id?: string; partNo?: string; name: string; quantity: number }>;
      nextBillMode: 'shop' | 'own-parts';
    },
  ): StockAdjustmentResult => {
    const prevInv = meta.previousInvoice;
    const restoreRequests = getInvoiceRestoreRequests(prevInv);
    const deductRequests: StockDeltaRequest[] =
      meta.nextBillMode === 'shop'
        ? meta.newDeductions
            .map((d) => ({
              id: d.id,
              partNo: d.partNo,
              name: d.name,
              delta: -Math.max(0, Math.floor(Number(d.quantity) || 0)),
            }))
            .filter((r) => r.delta < 0)
        : [];

    // คืนสต็อกบิลเดิมก่อน แล้วตัดตามรายการใหม่ เพื่อให้ deductedParts เก็บจำนวนจริงของบิลฉบับล่าสุด
    const afterRestore = applyStockAdjustments(inventoryItems, restoreRequests).nextItems;
    const deductResult = applyStockAdjustments(afterRestore, deductRequests);
    setInventoryItems(deductResult.nextItems);

    const prevName = (prevInv.customerName || '').trim();
    const nextName = (updates.customerName || '').trim();
    const prevAmount = Number(prevInv.amount) || 0;
    const nextAmount = Number(updates.amount ?? prevAmount) || 0;
    const isRealCustomer = (n: string) => Boolean(n && n !== 'ลูกค้าทั่วไป' && n !== 'ลูกค้าหน้าร้าน');

    if (isRealCustomer(prevName) && prevName.toLowerCase() === nextName.toLowerCase()) {
      const amountDelta = nextAmount - prevAmount;
      if (amountDelta !== 0 || updates.phone || updates.licensePlate || updates.bikeModel) {
        recordCustomerTransaction(
          nextName,
          amountDelta,
          updates.licensePlate,
          updates.bikeModel,
          updates.phone,
          `แก้ไขบิล #${prevInv.billNo || ''} (ยอด ฿${nextAmount.toLocaleString()})`,
          { incrementCount: false, customerId: prevInv.customerId },
        );
      }
    } else {
      if (isRealCustomer(prevName)) {
        revertCustomerTransaction({
          customerId: prevInv.customerId,
          customerName: prevName,
          licensePlate: prevInv.licensePlate,
          amount: prevAmount,
          decrementCount: true,
        });
      }
      if (isRealCustomer(nextName)) {
        recordCustomerTransaction(
          nextName,
          nextAmount,
          updates.licensePlate,
          updates.bikeModel,
          updates.phone,
          `ออกบิลยอด ฿${nextAmount.toLocaleString()}`,
          { incrementCount: true },
        );
      }
    }

    void handleUpdatePendingItem(invoiceId, {
      ...updates,
      deductedParts: deductResult.deducted,
      status: 'sync_pending',
    });

    return deductResult;
  };

  const handleClearSynced = async () => {
    await syncManager.clearSyncedItems();
    setPendingItems(prev => prev.filter(i => i.status !== 'synced'));
  };

  const handleRunWeeklyHygiene = useCallback(async () => {
    const result = await syncManager.runWeeklyHygiene(pendingItems);
    if (result.archivedCount > 0) {
      setPendingItems(result.keptPendingItems);
      await refreshArchivedInvoiceHistory();
    }
    if (isOnline) {
      await syncManager.pushToCloud({
        centralKnowledge: result.centralEntries,
        force: true,
      }).catch(() => {});
    }
    showToast(
      `จัดระเบียบข้อมูลรายสัปดาห์: วิเคราะห์ ${result.analysis.totalAnalyzed} เคส · เก็บเก่า ${result.archivedCount} รายการ · อัปเดตความรู้กลาง ${result.centralKnowledgeCount} รูปแบบ`,
      'success'
    );
  }, [pendingItems, setPendingItems, isOnline, refreshArchivedInvoiceHistory, showToast]);

  // จัดระเบียบข้อมูลเก่า & สกัดความรู้กลางอัตโนมัติสัปดาห์ละครั้ง (ตรวจตอนเปิดแอป + ทุก 6 ชม. กรณีเปิดค้างไว้)
  useEffect(() => {
    const executeAutoWeeklyHygiene = () => {
      if (!syncManager.shouldRunWeeklyHygiene()) return;
      syncManager.runWeeklyHygiene(pendingItems).then((result) => {
        if (result.archivedCount > 0) {
          setPendingItems(result.keptPendingItems);
          void refreshArchivedInvoiceHistory();
        }
        if (isOnline) {
          syncManager.pushToCloud({
            centralKnowledge: result.centralEntries,
            force: true,
          }).catch(() => {});
        }
        showToast(
          `🧹 วิเคราะห์ข้อมูลเก่าและจัดระเบียบความรู้กลางรายสัปดาห์อัตโนมัติแล้ว (${result.centralKnowledgeCount} รูปแบบ)`,
          'info'
        );
      }).catch(() => {});
    };

    const timer = setTimeout(executeAutoWeeklyHygiene, 2500);
    const interval = setInterval(executeAutoWeeklyHygiene, 6 * 60 * 60 * 1000);
    return () => {
      clearTimeout(timer);
      clearInterval(interval);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ซิงค์อัตโนมัติพร้อมแจ้งเตือนทันทีเมื่อกลับมาเชื่อมต่ออินเทอร์เน็ตและมีคิวรอซิงค์
  const prevOnlineRef = useRef<boolean>(isOnline);
  useEffect(() => {
    const wasOffline = !prevOnlineRef.current;
    prevOnlineRef.current = isOnline;
    if (wasOffline && isOnline) {
      if (inventoryNeedsCloudSyncRef.current && syncManager.getShopInventoryPin()) {
        syncInventoryMutation(inventoryItems).catch(() => {});
        return;
      }
      const hasPending = pendingItems.some((i) => i.status === 'sync_pending');
      if (inventoryNeedsCloudSyncRef.current || hasPending || syncManager.shouldRunWeeklyHygiene()) {
        handleSyncAll().catch(() => {});
      }
    }
  }, [isOnline, pendingItems, inventoryItems, handleSyncAll, syncInventoryMutation]);

  const speakText = useCallback((text: string, messageId?: string) => {
    speechService.speak(text, messageId);
  }, []);

  const handleToggleTTS = () => {
    const next = !ttsEnabled;
    setTtsEnabled(next);
    if (next) {
      speakText('เปิดระบบเสียงอ่านคำตอบ Racing MotorBoy เรียบร้อยแล้วจ้า');
    } else {
      speechService.stopSpeaking();
    }
  };

  const handleSetActiveCase = useCallback((model: string) => {
    setActiveCase(model);
    setActiveJob((prev) => ({ ...prev, bikeModel: model }));
  }, []);

  // Add part to active job tracking
  const handleAddPartToJob = useCallback((part: { name: string; partNo?: string; partId?: string; price: number; cost?: number; note?: string; source: 'biggo' | 'inventory' | 'manual' }) => {
    setActiveJob((prev) => addPartsToActiveJob(prev, [part]));
  }, []);

  // Remove part from active job
  const handleRemovePartFromJob = useCallback((partId: string) => {
    setActiveJob((prev) => {
      const partsUsed = (prev.partsUsed || []).filter(p => p.id !== partId);
      const totalPartsCost = partsUsed.reduce((sum, p) => sum + (p.price * p.quantity), 0);
      return { ...prev, partsUsed, totalPartsCost };
    });
  }, []);

  // Add labor item to active job
  const handleAddLaborToJob = useCallback((name: string, price: number, note?: string) => {
    setActiveJob((prev) => {
      const newLabor = {
        id: `labor-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name,
        price,
        note,
      };
      const laborItems = [...(prev.laborItems || []), newLabor];
      const totalLaborCost = laborItems.reduce((sum, l) => sum + l.price, 0);
      return { ...prev, laborItems, totalLaborCost };
    });
  }, []);

  // Remove labor item from active job
  const handleRemoveLaborFromJob = useCallback((laborId: string) => {
    setActiveJob((prev) => {
      const laborItems = (prev.laborItems || []).filter(l => l.id !== laborId);
      const totalLaborCost = laborItems.reduce((sum, l) => sum + l.price, 0);
      return { ...prev, laborItems, totalLaborCost };
    });
  }, []);

  /**
   * generateRepairSummary — รวบรวมข้อมูลจาก activeJob + รายการที่ track ไว้ + บทสนทนา
   * สรุปเป็นข้อความแจ้งเตือนพร้อมส่งเข้า QuickInvoiceModal อัตโนมัติ ลูกพี่ไม่ต้องกรอกเอง
   */
  const generateRepairSummaryForInvoice = useCallback((
    aiLineItems?: Array<{ name?: string; price?: number | string; type?: string; quantity?: number | string; cost?: number | string; note?: string; partNo?: string; partId?: string }>,
    chatOverride?: ChatSnippet[],
    extra?: { packageName?: string; warranty?: string; toolsToPrepare?: string[]; billMode?: 'shop' | 'own-parts' },
    jobOverride?: ActiveJob,
  ) => {
    const jobForSummary = jobOverride || activeJob;
    const snippets: ChatSnippet[] = chatOverride ?? messages
      .filter((m) => typeof m.content === 'string' && m.content.trim().length > 0)
      .slice(-12)
      .map((m) => ({ role: m.role, content: m.content as string }));

    const baseSummary = buildRepairSummary(jobForSummary, snippets, aiLineItems, extra);

    // ดึงประวัติย่อลูกค้ามาเป็นฐานอ้างอิงบิลครั้งนี้ให้แม่นขึ้น
    const history = getCustomerRepairSummary(
      pendingItems,
      jobForSummary.customerName,
      jobForSummary.licensePlate,
      5,
      jobForSummary.phone,
    );
    const summary: RepairSummary = history
      ? {
          ...baseSummary,
          invoiceDetails: `${baseSummary.invoiceDetails}\nอ้างอิงประวัติ ${history.displayName}: ${history.billingHint}`,
          chatExcerpt: [baseSummary.chatExcerpt, history.referenceText].filter(Boolean).join('\n'),
        }
      : baseSummary;

    const customer = repairSummaryToInvoiceCustomer(summary);
    setRepairSummaryForInvoice(summary);
    setInvoiceCustomer(customer);

    // ซิงก์อะไหล่กลับเข้า activeJob เพื่อให้ job tracker กับใบเสนอราคาตรงกัน
    if ((!jobForSummary.partsUsed || jobForSummary.partsUsed.length === 0) && summary.parts.length > 0) {
      setActiveJob((prev) => ({
        ...prev,
        partsUsed: summary.parts.map((p) => ({
          id: p.id,
          name: p.name,
          partNo: p.partNo,
          partId: p.partId,
          quantity: p.quantity || 1,
          price: p.price,
          cost: p.cost || 0,
          note: p.note,
          source: (p.source as any) || 'inventory',
        })),
        totalPartsCost: summary.partsTotal,
      }));
    }

    const partCount = summary.parts.length;
    const laborCount = summary.labors.length;
    const notifyText =
      `🧾 สรุปงาน ${summary.bikeModel} ${summary.customerName}\n` +
      `อาการ: ${summary.symptoms}\n` +
      (summary.workDone.length ? `งานที่ทำ: ${summary.workDone.slice(0, 3).join(' / ')}\n` : '') +
      `อะไหล่ ${partCount} รายการ ฿${summary.partsTotal.toLocaleString()} + ค่าแรง ${laborCount} รายการ ฿${summary.laborTotal.toLocaleString()}\n` +
      `ยอดรวม ฿${summary.grandTotal.toLocaleString()}` +
      (history ? `\n📚 ประวัติ: ${history.billingHint}` : '') +
      `\nเปิดบิลให้ตรวจแล้ว กดบันทึกได้เลยครับลูกพี่!`;

    return { summary, customer, notifyText };
  }, [activeJob, messages, pendingItems]);

  const toNumSafe = (v: unknown): number => {
    const n = typeof v === 'string' ? parseFloat(v) : (v as number);
    return typeof n === 'number' && !Number.isNaN(n) && n > 0 ? n : 0;
  };

  /** เปิดบิลออโต้จากเคสปัจจุบันคลิกเดียว — แปะข้อมูลครบ ไม่ต้องกรอกเอง */
  const openInvoiceFromActiveJob = useCallback((
    aiLineItems?: Array<{ name?: string; price?: number | string; type?: string; quantity?: number | string; cost?: number | string; note?: string; partNo?: string; partId?: string }>,
    jobOverride?: ActiveJob,
  ) => {
    setEditingInvoice(null);
    const { notifyText } = generateRepairSummaryForInvoice(aiLineItems, undefined, undefined, jobOverride);
    setIsQuickInvoiceOpen(true);
    showToast(notifyText, 'success');
  }, [generateRepairSummaryForInvoice, showToast]);

  /**
   * ยืนยัน + ออกบิลคลิกเดียวจากการ์ดแชท — AI ประเมินรายการเสร็จแล้ว
   * รวม line items ของ AI + ของที่ track ใน activeJob + ประวัติลูกค้า แล้วเปิดบิลที่กรอกครบ
   */
  const handleConfirmAndInvoice = useCallback(async (action: GarageAction) => {
    const data = (action?.data || {}) as {
      lineItems?: Array<{ name?: string; price?: number | string; type?: string; quantity?: number | string; cost?: number | string; note?: string; partNo?: string; partId?: string }>;
      items?: Array<{ name?: string; price?: number | string; type?: string; quantity?: number | string; cost?: number | string; note?: string; partNo?: string; partId?: string }>;
      packageName?: string;
      warranty?: string;
      toolsToPrepare?: string[];
      symptoms?: string;
      billMode?: 'shop' | 'own-parts';
    };
    const aiLines = Array.isArray(data.lineItems) ? data.lineItems : Array.isArray(data.items) ? data.items : undefined;
    const extra = {
      packageName: data.packageName,
      warranty: data.warranty,
      toolsToPrepare: data.toolsToPrepare,
      billMode: data.billMode,
    };
    let result = generateRepairSummaryForInvoice(aiLines, undefined, extra);
    // ชั้น 3 (AI): บิลว่างเปล่า (rule+memory จับอาการไม่ได้) -> ขอคำแนะนำผ่าน aiService chat route
    if (result.summary.grandTotal === 0) {
      showToast('🤖 กฎร้านจับอาการไม่ได้ กำลังให้ AI วินิจฉัยเติมรายการ...', 'info');
      try {
        const symptoms = data.symptoms || activeJob.symptoms || '';
        const ai = await getAiDiagnosis(symptoms);
        if (ai.items.length > 0) {
          const mergedLines = [
            ...(aiLines || []),
            ...ai.items.map((i) => ({ name: i.name, price: i.unitPrice, type: i.kind })),
          ];
          result = generateRepairSummaryForInvoice(mergedLines, undefined, {
            ...extra,
            // diagnoses from AI layer flow through workDone/chatExcerpt already; keep package fields
          });
          showToast(`🤖 AI วินิจฉัย: ${ai.diagnosis || 'เติมรายการให้แล้ว'}`, 'success');
        }
      } catch {
        // AI ล้มเหลว — เปิดบิลเปล่าให้ช่างกรอกเองตามเดิม
      }
    }
    setMessages((prev) =>
      prev.map((msg) =>
        msg.action?.id === action.id
          ? { ...msg, action: { ...msg.action, status: 'executed' as const } }
          : msg
      )
    );
    setEditingInvoice(null);
    setIsQuickInvoiceOpen(true);
    showToast(`✅ ยืนยันรายการแล้ว! ${result.notifyText}`, 'success');
  }, [generateRepairSummaryForInvoice, showToast, activeJob]);

  const handleNewCase = useCallback(() => {
    setPrefillCustomerForNewCase(null);
    setIsNewCaseModalOpen(true);
  }, []);

  // Autonomous Garage Action Executor (Active Shop Management)
  const executeGarageAction = useCallback(async (action: GarageAction) => {
    switch (action.type) {
      case 'create_job': {
        const prevJob = activeJob;
        const prevCase = activeCase;
        const { bikeModel = 'รถจักรยานยนต์', customerName, licensePlate, symptoms, status = 'repairing' } = action.data;
        const job: ActiveJob = {
          id: `job-${Date.now()}`,
          bikeModel,
          customerName,
          licensePlate,
          symptoms,
          status,
          startedAt: new Date().toISOString(),
          // เคสใหม่เริ่มของใหม่ — ล้างรายการ track ของเคสก่อนหน้ากันหลุดไปติดบิลใหม่
          partsUsed: [],
          laborItems: [],
          totalPartsCost: 0,
          totalLaborCost: 0,
        };
        setActiveJob(job);
        setActiveCase(bikeModel);
        setLastActionUndo({
          actionId: action.id,
          label: `ยกเลิกเปิดเคส ${bikeModel}`,
          restore: () => {
            setActiveJob(prevJob);
            setActiveCase(prevCase);
          },
        });

        // Add pending sync item
        await handleAddPendingItem({
          type: 'repair_note',
          title: `เคสรับรถ ${bikeModel} - ${customerName || 'ลูกค้าหน้าร้าน'}`,
          customerName,
          bikeModel,
          licensePlate,
          symptoms,
          details: `รับรถซ่อม: ${bikeModel} ทะเบียน ${licensePlate || '-'}\nอาการ: ${symptoms || 'ตรวจเช็คทั่วไป'}\nสถานะ: ${status}`,
        });

        // Record customer if new
        if (customerName && customerName !== 'ลูกค้าหน้าร้าน' && customerName !== 'ลูกค้าทั่วไป') {
          const existing = customers.find(c => (c.name || '').toLowerCase() === String(customerName).toLowerCase() || (licensePlate && c.licensePlate === licensePlate));
          if (!existing) {
            addCustomer({
              name: customerName,
              phone: action.data.phone || '',
              licensePlate: licensePlate || '',
              bikeModel: bikeModel,
              notes: `เปิดเคสรับรถ ${symptoms || ''}`,
            });
          }
        }

        showToast(`🛵 AI เปิดเคสรับรถ ${bikeModel} เรียบร้อยแล้ว!`, 'success');
        break;
      }

      case 'create_invoice': {
        const { customerName, phone, licensePlate, bikeModel, laborFee, partsTotal, totalAmount, autoSave, lineItems, items, billMode } = action.data;
        const aiLines = Array.isArray(lineItems) ? lineItems : Array.isArray(items) ? items : undefined;
        const mergedJob: ActiveJob = {
          ...activeJob,
          customerName: customerName || activeJob.customerName,
          phone: phone || activeJob.phone,
          licensePlate: licensePlate || activeJob.licensePlate,
          bikeModel: bikeModel || activeJob.bikeModel,
        };
        const snippets: ChatSnippet[] = messages
          .filter((m) => typeof m.content === 'string' && m.content.trim().length > 0)
          .slice(-12)
          .map((m) => ({ role: m.role, content: m.content as string }));
        const summary = buildRepairSummary(mergedJob, snippets, aiLines, {
          packageName: action.data.packageName,
          warranty: action.data.warranty,
          toolsToPrepare: action.data.toolsToPrepare,
          billMode: billMode === 'own-parts' ? 'own-parts' : undefined,
        });
        const persistAutoSavedSummary = async (sum: RepairSummary, overrideTotal?: unknown) => {
          const rawItems: Array<{
            id: string;
            name: string;
            price: number;
            quantity: number;
            cost: number;
            type: 'part' | 'labor';
            partId?: string;
            partNo?: string;
            note?: string;
          }> = [
            ...sum.parts.map((p, idx) => ({
              id: `auto-part-${Date.now()}-${idx}`,
              name: p.partNo ? `${p.name} (${p.partNo})` : p.name,
              price: p.price || 0,
              quantity: Math.max(1, p.quantity || 1),
              cost: p.cost || 0,
              type: 'part' as const,
              partId: p.partId,
              partNo: p.partNo,
              note: p.note,
            })),
            ...sum.labors.map((l, idx) => ({
              id: `auto-labor-${Date.now()}-${idx}`,
              name: l.note ? `${l.name} (${l.note})` : l.name,
              price: l.price || 0,
              quantity: Math.max(1, l.quantity || 1),
              cost: 0,
              type: 'labor' as const,
              note: l.note,
            })),
          ];
          const enrichedItems = enrichInvoiceItemsWithInventoryCost(rawItems, inventoryItems);
          const requestedMethod = action.data?.paymentMethod;
          const validMethod =
            requestedMethod === 'transfer' || requestedMethod === 'credit' || requestedMethod === 'card'
              ? requestedMethod
              : 'cash';
          const calc = calculateInvoiceTotals({
            items: enrichedItems,
            discount: 0,
            deposit: 0,
            paymentMethod: validMethod,
          });
          const override = toNumSafe(overrideTotal);
          const finalTotal = override > 0 ? override : calc.netTotal;
          const netProfit = finalTotal - calc.costTotal;
          const balanceDue = validMethod === 'credit' ? finalTotal : 0;
          const paymentStatus = validMethod === 'credit' && finalTotal > 0 ? 'unpaid' : 'paid';

          const partsToDeduct =
            sum.billMode === 'shop'
              ? enrichedItems
                  .filter((i) => i.type === 'part' && i.quantity > 0)
                  .map((i) => ({ id: i.partId, partNo: i.partNo, name: i.name, quantity: i.quantity }))
              : [];
          const stockRes = partsToDeduct.length > 0 ? handleDeductInventoryStock(partsToDeduct) : undefined;
          const billNo = `OVH-${Date.now().toString().slice(-6)}`;

          await handleAddPendingItem({
            type: 'invoice',
            title: sum.invoiceTitle,
            customerName: sum.customerName,
            phone: sum.phone,
            licensePlate: sum.licensePlate,
            bikeModel: sum.bikeModel,
            symptoms: sum.symptoms,
            amount: finalTotal,
            subtotal: calc.subtotal > 0 ? calc.subtotal : finalTotal,
            discount: 0,
            deposit: 0,
            balanceDue,
            costTotal: calc.costTotal,
            netProfit,
            paymentMethod: validMethod,
            paymentStatus,
            billMode: sum.billMode,
            deductedParts: stockRes?.deducted || [],
            items: enrichedItems,
            billNo,
            aiSuggested: true,
            source: 'auto-bill',
            details: `${sum.invoiceDetails}\nชำระโดย: ${PAYMENT_METHOD_LABELS[validMethod]} • ต้นทุนประเมิน ฿${calc.costTotal.toLocaleString()} • กำไรสุทธิ ฿${netProfit.toLocaleString()}`,
          });
          if (sum.customerName && sum.customerName !== 'ลูกค้าหน้าร้าน' && sum.customerName !== 'ลูกค้าทั่วไป') {
            recordCustomerTransaction(
              sum.customerName,
              finalTotal,
              sum.licensePlate || undefined,
              sum.bikeModel || undefined,
              sum.phone || undefined,
              `ออกบิลยอด ฿${finalTotal.toLocaleString()} (${PAYMENT_METHOD_LABELS[validMethod]})`,
              { incrementCount: true },
            );
          }
          return finalTotal;
        };

        // เติมยอดรวมกรณี AI ส่งมาแค่ตัวเลขรวม ไม่มี line items และยังไม่มีของ track
        if (summary.grandTotal === 0 && (toNumSafe(laborFee) > 0 || toNumSafe(partsTotal) > 0)) {
          const extra = buildRepairSummary(
            mergedJob,
            snippets,
            [
              ...(toNumSafe(partsTotal) > 0 ? [{ name: 'ค่าอะไหล่', price: toNumSafe(partsTotal), type: 'part' }] : []),
              ...(toNumSafe(laborFee) > 0 ? [{ name: 'ค่าแรงบริการซ่อม', price: toNumSafe(laborFee), type: 'labor' }] : []),
            ],
          );
          setRepairSummaryForInvoice(extra);
          setInvoiceCustomer(repairSummaryToInvoiceCustomer(extra));
          if (autoSave) {
            const finalTotal = await persistAutoSavedSummary(extra, totalAmount);
            showToast(`🧾 AI ออกบิลและบันทึกลงระบบให้แล้ว ยอด ฿${finalTotal.toLocaleString()}`, 'success');
          } else {
            setEditingInvoice(null);
            setIsQuickInvoiceOpen(true);
            showToast(`🧾 AI เตรียมบิลแยกค่าแรง-อะไหล่เรียบร้อย ยอด ฿${extra.grandTotal.toLocaleString()} — ตรวจแล้วกดบันทึกได้เลย!`, 'success');
          }
          break;
        }
        setRepairSummaryForInvoice(summary);
        setInvoiceCustomer(repairSummaryToInvoiceCustomer(summary));

        if (autoSave && summary.grandTotal > 0) {
          const finalTotal = await persistAutoSavedSummary(summary, totalAmount);
          showToast(`🧾 AI ออกบิลและบันทึกลงระบบให้แล้ว ยอด ฿${finalTotal.toLocaleString()}`, 'success');
        } else {
          setEditingInvoice(null);
          setIsQuickInvoiceOpen(true);
          showToast(`🧾 AI เตรียมบิลแยกค่าแรง-อะไหล่เรียบร้อย ยอด ฿${summary.grandTotal.toLocaleString()} — ตรวจแล้วกดบันทึกได้เลย!`, 'success');
        }
        break;
      }

      case 'update_stock': {
        const operations = inventoryOperationsFromActionData(action.data);
        if (!operations.length) {
          showToast('⚠️ การ์ดนี้ไม่มีรายการปรับคลังที่ถูกต้อง จึงยังไม่เปลี่ยนข้อมูล', 'warning');
          break;
        }

        const result = applyInventoryMutationOperations(inventoryItems, operations);
        if (!result.changes.length) {
          const details = result.issues.slice(0, 2).map((issue) => issue.message).join(' · ');
          showToast(details || '⚠️ ไม่พบรายการคลังที่ยืนยันได้ จึงยังไม่เปลี่ยนข้อมูล', 'warning');
          break;
        }

        setInventoryItems(result.nextItems);
        const originalById = new Map<string, InventoryItem | null>();
        for (const change of result.changes) {
          if (!originalById.has(change.itemId)) originalById.set(change.itemId, change.created ? null : change.before || null);
        }
        const changedNames = result.changes.map((change) => change.after.name);
        const uniqueChangedNames = Array.from(new Set(changedNames));
        const undoLabel = `คืนข้อมูลคลัง ${uniqueChangedNames.slice(0, 3).join(', ')}${uniqueChangedNames.length > 3 ? ` และอีก ${uniqueChangedNames.length - 3} รายการ` : ''}`;
        setLastActionUndo({
          actionId: action.id,
          label: undoLabel,
          restore: () => {
            const restoredAt = new Date().toISOString();
            const restoredItems = result.nextItems
              .filter((item) => !originalById.has(item.id) || originalById.get(item.id) !== null)
              .map((item) => {
                const original = originalById.get(item.id);
                return original ? { ...original, updatedAt: restoredAt } : item;
              });
            for (const [id, original] of originalById) {
              if (original && !restoredItems.some((item) => item.id === id)) {
                restoredItems.unshift({ ...original, updatedAt: restoredAt });
              }
            }
            setInventoryItems(restoredItems);
            void syncInventoryMutation(restoredItems);
          },
        });

        const issueSummary = result.issues.length
          ? ` · ข้าม ${result.issues.length} รายการที่จับคู่ไม่ชัด/ไม่มีในคลัง`
          : '';
        const shortfallSummary = result.warnings.filter((warning) => warning.includes('ตัด')).length;
        const updatedSummary = uniqueChangedNames.slice(0, 4).join(', ')
          + (uniqueChangedNames.length > 4 ? ` และอีก ${uniqueChangedNames.length - 4} รายการ` : '');
        showToast(
          `📦 อัปเดตคลัง ${uniqueChangedNames.length} รายการแล้ว: ${updatedSummary}${issueSummary}${shortfallSummary ? ` · ตัดสต็อกไม่ครบ ${shortfallSummary} รายการ` : ''}`,
          result.issues.length || result.warnings.length ? 'warning' : 'success',
        );
        void syncInventoryMutation(result.nextItems);
        break;
      }

      case 'scan_low_stock': {
        runInventoryBotReview(true);
        setIsInventoryOpen(true);
        break;
      }

      case 'add_customer': {
        const { name, phone = '', licensePlate = '', bikeModel = 'Honda Wave 110i', notes = '' } = action.data;
        addCustomer({
          name,
          phone,
          licensePlate,
          bikeModel,
          notes: notes || 'บันทึกโดย Racing MotorBoy (RCMB)',
        });
        showToast(`👥 AI บันทึกข้อมูลลูกค้าคุณ ${name} เข้าสู่ระบบแล้ว`, 'success');
        break;
      }

      case 'update_job_status': {
        const { status, statusLabel } = action.data;
        if (status) {
          const prevStatus = activeJob.status;
          setActiveJob(prev => ({ ...prev, status }));
          setLastActionUndo({
            actionId: action.id,
            label: `คืนสถานะงานเป็น ${prevStatus}`,
            restore: () => setActiveJob(prev => ({ ...prev, status: prevStatus })),
          });
          showToast(`🔄 อัปเดตสถานะเคสเป็น "${statusLabel || status}" เรียบร้อยแล้ว`, 'success');

          // When job is completed, auto-suggest opening invoice with tracked data
          if (status === 'completed') {
            const snippets: ChatSnippet[] = messages
              .filter((m) => typeof m.content === 'string' && m.content.trim().length > 0)
              .slice(-12)
              .map((m) => ({ role: m.role, content: m.content as string }));
            const summary = buildRepairSummary({ ...activeJob, status: 'completed' }, snippets);
            const hasItems = summary.parts.length + summary.labors.length > 0;

            if (hasItems) {
              setRepairSummaryForInvoice(summary);
              setInvoiceCustomer(repairSummaryToInvoiceCustomer(summary));
              // Short delay to let the toast show first
              setTimeout(() => {
                setEditingInvoice(null);
                setIsQuickInvoiceOpen(true);
                showToast(`🧾 สรุปงานเสร็จ แปะบิลให้แล้ว: อะไหล่ ${summary.parts.length} รายการ, ค่าแรง ${summary.labors.length} รายการ ยอด ฿${summary.grandTotal.toLocaleString()}`, 'info');
              }, 800);
            }
          }
        }
        break;
      }

      case 'schedule_calendar': {
        // คิวงานเก็บในเครื่องร้านเอง (IndexedDB) — ไม่พึ่ง Google Calendar แล้ว
        const d = action.data || {};
        // วัน/เวลา/ชนิดคิวถูกตรวจรูปแบบมาแล้วใน garageActionEngine (validateAndNormalizeAction)
        const whenText = String(d.date || '').trim();
        const kindText = String(d.kind || 'drop_off');
        setCalendarPrefill({
          date: whenText || undefined,
          time: String(d.time || '').trim() || undefined,
          customerName: String(d.customerName || '').trim() || undefined,
          phone: String(d.phone || '').trim() || undefined,
          licensePlate: String(d.licensePlate || '').trim() || undefined,
          bikeModel: String(d.bikeModel || '').trim() || undefined,
          note: String(d.note || action.summary || '').trim().slice(0, 300) || undefined,
          kind: (APPOINTMENT_KIND_LABELS[kindText as AppointmentKind] ? kindText : 'drop_off') as AppointmentKind,
          source: 'ai_confirmed',
        });
        setIsCalendarOpen(true);
        showToast(`📅 เปิดปฏิทินนัดหมายงานซ่อมของร้านให้แล้ว${whenText ? ` (AI เสนอวัน ${whenText})` : ''} — ตรวจข้อมูลแล้วกดบันทึกจ้า`, 'success');
        break;
      }

      case 'sync_store': {
        const ownerPin = syncManager.getShopInventoryPin();
        const ownerPinStatus = ownerPin ? await syncManager.verifyShopInventoryPin(ownerPin) : 'invalid';
        if (ownerPinStatus !== 'connected') {
          if (ownerPinStatus === 'invalid') syncManager.clearShopInventoryPin();
          setIsSyncModalOpen(true);
          showToast('🔐 เชื่อมต่อ Cloud Sync ด้วย PIN เจ้าของร้านในหน้าซิงค์ก่อน แล้วจึงซิงค์ข้อมูลกลางได้', 'info');
          break;
        }
        await handleSyncAll();
        break;
      }

      case 'open_tool': {
        const { tool } = action.data || {};
        switch (tool) {
          case 'valve_specs':
          case 'valve':
            setIsValveSpecsOpen(true);
            showToast('⚙️ เปิดตารางสเปกตั้งระยะห่างวาล์ว (Valve Clearance) ให้แล้วจ้า', 'success');
            break;
          case 'parts_diagram':
          case 'diagram':
          case 'fiche':
            setIsPartsLibraryOpen(true);
            showToast('📐 เปิดไดอะแกรมผังระเบิดอะไหล่ (OEM Fiche) ให้แล้วจ้า', 'success');
            break;
          case 'wiring':
            setIsWiringDiagramOpen(true);
            showToast('⚡ เปิดไดอะแกรมวงจรไฟฟ้าและรหัสสีสายไฟให้แล้วจ้า', 'success');
            break;
          case 'sound_analyzer':
          case 'sound':
            setIsSoundAnalyzerOpen(true);
            showToast('🔊 เปิดเครื่องมือบันทึกและฟังเสียงเครื่องยนต์ให้แล้ว — แชทไม่วิเคราะห์ไฟล์เสียงจ้า', 'success');
            break;
          case 'part_inspector':
          case 'inspector':
            setIsPartInspectorOpen(true);
            showToast('🔍 เปิดกล้อง AI สแกนตรวจสภาพอะไหล่ให้แล้วจ้า', 'success');
            break;
          case 'inventory':
          case 'stock':
            setIsInventoryOpen(true);
            showToast('📦 เปิดคลังอะไหล่และเช็คสต็อกให้แล้วจ้า', 'success');
            break;
          case 'customers':
          case 'customer':
            setIsCustomerDatabaseOpen(true);
            showToast('👥 เปิดฐานข้อมูลลูกค้าและประวัติทะเบียนให้แล้วจ้า', 'success');
            break;
          case 'history':
            openHistoryModal();
            showToast('📜 เปิดประวัติงานซ่อมให้แล้วจ้า', 'success');
            break;
          case 'invoice':
          case 'bill':
            openInvoiceFromActiveJob();
            showToast('🧾 เปิดระบบสร้างบิล & ประเมินราคาด่วนให้แล้วจ้า', 'success');
            break;
          case 'notebook':
            setIsNotebookOpen(true);
            showToast('📓 เปิดสมุดจดงานให้แล้วจ้า', 'success');
            break;
          case 'voice_call':
          case 'call':
            setIsVoiceCallOpen(true);
            showToast('📞 เปิดระบบโทรสายด่วน Racing MotorBoy (RCMB) ให้แล้วจ้า', 'success');
            break;
          case 'hands_free':
            setIsHandsFreeOpen(true);
            showToast('🎙️ เปิดโหมดมือเลอะ (Hands-Free) ให้แล้วจ้า', 'success');
            break;
          case 'drive':
          case 'backup':
            // ไม่ผูกกับ Google Drive แล้ว — ใช้หน้าต่างสำรองข้อมูลในเครื่อง (สแนปช็อต/ย้อนคืน) แทน
            setIsSyncModalOpen(true);
            showToast('💾 เปิดหน้าต่างสำรองข้อมูลของร้าน (สแนปช็อต/ย้อนคืนในเครื่อง) ให้แล้วจ้า', 'success');
            break;
          case 'calendar':
          case 'appointment':
          case 'schedule':
            setIsCalendarOpen(true);
            showToast('📅 เปิดปฏิทินนัดหมายงานซ่อม (คิวงานในเครื่องร้าน) ให้แล้วจ้า', 'success');
            break;
          case 'ev_manual':
          case 'ev':
          case 'ebike':
          case 'electric_bike': {
            // AI เจาะจงหัวข้อได้ เช่น tool: 'ev_manual', tab: 'safety'
            const wantTab = String((action.data as { tab?: unknown })?.tab || '');
            const knownTabs = ['spec', 'diagnose', 'safety', 'schedule', 'wiring', 'codes'];
            setEvManualTab(knownTabs.includes(wantTab) ? (wantTab as typeof evManualTab) : 'spec');
            setIsEvManualOpen(true);
            showToast('⚡ เปิดคู่มือซ่อมจักรยานไฟฟ้า (E-Bike 350W) ให้แล้วจ้า', 'success');
            break;
          }
          case 'tool_maintenance':
            setIsToolMaintenanceOpen(true);
            showToast('🛠️ เปิดแนวทางบำรุงรักษาเครื่องมือช่างให้แล้วจ้า', 'success');
            break;
          case 'ai_memory':
          case 'memory':
            setIsAIMemoryOpen(true);
            showToast('🧠 เปิดคลังความจำและการเรียนรู้ AI ให้แล้วจ้า', 'success');
            break;
          default:
            showToast('🛠️ เปิดเครื่องมือในระบบเรียบร้อยแล้วจ้า', 'success');
            break;
        }
        break;
      }

      default:
        break;
    }
  }, [activeJob, activeCase, customers, inventoryItems, messages, handleAddPendingItem, addCustomer, setInventoryItems, handleSyncAll, syncInventoryMutation, runInventoryBotReview, showToast, openInvoiceFromActiveJob]);

  const handleOpenTool = useCallback((toolName: string) => {
    executeGarageAction({
      id: `tool-${Date.now()}`,
      type: 'open_tool',
      title: `เปิดเครื่องมือ: ${toolName}`,
      status: 'executed',
      data: { tool: toolName },
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    });
  }, [executeGarageAction]);

  const handleUndoAction = useCallback((actionId: string) => {
    if (!lastActionUndo || lastActionUndo.actionId !== actionId) return;
    lastActionUndo.restore();
    const label = lastActionUndo.label;
    setLastActionUndo(null);
    setMessages((prev) =>
      prev.map((msg) =>
        msg.action?.id === actionId
          ? { ...msg, action: { ...msg.action, status: 'cancelled' as const } }
          : msg
      )
    );
    showToast(`↩️ ${label} เรียบร้อยแล้ว`, 'info');
  }, [lastActionUndo, showToast]);

  const handleLogVoiceExchange = useCallback((userText: string, aiText: string, action?: GarageAction) => {
    const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const userMsg: ChatMessage = {
      id: `usr-voice-${Date.now()}`,
      role: 'user',
      content: userText,
      timestamp: timeStr,
    };
    const aiMsg: ChatMessage = {
      id: `ai-voice-${Date.now() + 1}`,
      role: 'assistant',
      content: aiText,
      action: action,
      provider: 'gemini',
      timestamp: timeStr,
    };
    setMessages((prev) => [...prev, userMsg, aiMsg]);
  }, []);

  useEffect(() => {
    void refreshAppointmentCtx();
    const timer = setInterval(() => { void refreshAppointmentCtx(); }, 120_000);
    return () => clearInterval(timer);
  }, [refreshAppointmentCtx]);

  // ปิดหน้าต่างคิวงานแล้วดึงบริบทใหม่ทันที (AI จะได้เห็นคิวล่าสุดที่เพิ่งจด)
  useEffect(() => {
    if (!isCalendarOpen) void refreshAppointmentCtx();
  }, [isCalendarOpen, refreshAppointmentCtx]);

  const voiceStoreContext = useMemo(() => ({
    activeJob: activeJob ? {
      bikeModel: activeJob.bikeModel,
      customerName: activeJob.customerName,
      licensePlate: activeJob.licensePlate,
      symptoms: activeJob.symptoms,
      status: activeJob.status,
    } : null,
    inventoryStats: {
      totalItems: inventoryItems.length,
      lowStockCount,
      lowStock: inventoryItems.filter((i) => i.stock <= (i.minThreshold ?? 5)).map((i) => ({
        name: i.name,
        partNo: i.partNo,
        stock: i.stock,
      })),
    },
    customersCount: customers.length,
    appointments: appointmentCtx
      ? {
          today: appointmentCtx.stats.today,
          overdue: appointmentCtx.stats.overdue,
          next7Days: appointmentCtx.stats.next7Days,
          upcoming: appointmentCtx.upcoming,
        }
      : null,
  }), [activeJob, inventoryItems, customers, appointmentCtx, lowStockCount]);

  // Full local inventory and invoice-derived demand summaries are passed only to Local-0.1;
  // aiService never puts this context or invoice history in the API body.
  const offlineStoreContext = useMemo(() => {
    const demandByItemId = new Map(inventoryDemandReport.items.map((item) => [item.itemId, item]));
    return {
      appointments: appointmentCtx
        ? {
            today: appointmentCtx.stats.today,
            overdue: appointmentCtx.stats.overdue,
            next7Days: appointmentCtx.stats.next7Days,
            upcoming: appointmentCtx.upcoming,
          }
        : null,
      app: {
        sync: {
          isOnline,
          pendingCount: pendingItems.filter((item) => item.status === 'sync_pending').length,
          syncedCount: pendingItems.filter((item) => item.status === 'synced').length,
          archivedCount: syncManager.getWeeklyAnalysis()?.staleArchivedCount ?? 0,
          snapshotCount: syncManager.getSnapshotsSync().length,
          conflictCount: syncManager.getConflictsSync().length,
          centralKnowledgeCount: syncManager.getCentralKnowledge().length,
        },
        inventory: {
          totalItems: inventoryItems.length,
          lowStockCount,
          itemsComplete: true,
          salesWindowDays: inventoryDemandReport.salesWindowDays,
          targetCoverageDays: inventoryDemandReport.targetCoverageDays,
          invoicesReviewed: inventoryDemandReport.invoicesReviewed,
          invoicesWithRecordedDeductions: inventoryDemandReport.invoicesWithRecordedDeductions,
          salesDataAvailable: inventoryDemandReport.salesDataAvailable,
          categoryDemand: inventoryDemandReport.categoryDemand,
          items: inventoryItems.map((item) => {
            const demand = demandByItemId.get(item.id);
            return {
              name: item.name,
              partNo: item.partNo,
              category: item.category,
              stock: item.stock,
              minThreshold: item.minThreshold ?? 5,
              soldUnitsInWindow: demand?.soldUnits ?? 0,
              averageDailyDemand: demand?.averageDailyDemand ?? 0,
              daysOfCover: demand?.daysOfCover ?? null,
              suggestedOrderQty: demand?.suggestedOrderQty ?? 0,
              isLowStock: demand?.isLowStock ?? item.stock <= (item.minThreshold ?? 5),
            };
          }),
        },
      },
    };
  }, [appointmentCtx, inventoryItems, inventoryDemandReport, lowStockCount, pendingItems, isOnline]);

  const lastAssistantMsg = useMemo(() => [...messages].reverse().find((m) => m.role === 'assistant'), [messages]);

  // มีคำตอบใหม่ที่ยังไม่ได้เปิดดู (ตอนกล่อง/แชทเต็มปิดอยู่)
  const mascotViewing = mascotUi.bubbleOpen || mascotMode !== 'closed';
  useEffect(() => {
    if (seenAssistantId === undefined || mascotViewing) setSeenAssistantId(lastAssistantMsg?.id ?? null);
  }, [mascotViewing, lastAssistantMsg?.id, seenAssistantId]);
  const mascotHasUnread =
    !loading && !mascotViewing && seenAssistantId !== undefined && !!lastAssistantMsg?.id && lastAssistantMsg.id !== seenAssistantId;

  // ---- มาสคอต: รู้ว่าช่างอยู่หน้าไหน (หน้าต่างบนสุดที่เปิดอยู่) ----
  const mascotScreenId: MascotScreenId =
    isQuickInvoiceOpen ? 'invoice'
    : isNewCaseModalOpen ? 'new_case'
    : isPartsLibraryOpen ? 'parts_library'
    : isValveSpecsOpen ? 'valve'
    : isWiringDiagramOpen ? 'wiring'
    : isEvManualOpen ? 'ev_manual'
    : isSoundAnalyzerOpen ? 'sound'
    : isPartInspectorOpen ? 'inspector'
    : isHistoryOpen ? 'history'
    : isCustomerDatabaseOpen ? 'customers'
    : isInventoryOpen ? 'inventory'
    : isCalendarOpen ? 'calendar'
    : isMaintenanceOpen ? 'maintenance'
    : isToolMaintenanceOpen ? 'tool_maintenance'
    : isNotebookOpen ? 'notebook'
    : isSyncModalOpen ? 'sync'
    : isAIMemoryOpen ? 'memory'
    : isSettingsOpen ? 'settings'
    : 'dashboard';
  mascotScreenIdRef.current = mascotScreenId;

  useEffect(() => {
    setMascotPageMenuActions([]);
  }, [mascotScreenId]);

  const mascotData: MascotLiveData = useMemo(() => {
    const draftParts = (activeJob.partsUsed || []).length;
    const draftLabor = (activeJob.laborItems || []).length;
    return {
      activeJob,
      inventoryItems,
      customers,
      pendingItems,
      isOnline,
      historyFilter: historyFilterCustomer,
      invoiceDraft: isQuickInvoiceOpen
        ? {
            customerName: invoiceCustomer?.name || activeJob.customerName,
            bikeModel: invoiceCustomer?.bikeModel || activeJob.bikeModel,
            partCount: draftParts,
            laborCount: draftLabor,
            total: (activeJob.totalPartsCost || 0) + (activeJob.totalLaborCost || 0),
          }
        : null,
    };
  }, [activeJob, inventoryItems, customers, pendingItems, isOnline, historyFilterCustomer, isQuickInvoiceOpen, invoiceCustomer]);

  const mascotScreen = useMemo(() => buildScreenContext(mascotScreenId, mascotData), [mascotScreenId, mascotData]);

  // ทางลัดคำถาม: ชุดจาก AI (ถ้ายังอยู่หน้าเดิมที่ถาม) ไม่งั้นสร้างสดจากข้อมูลร้านของหน้านี้
  const aiChipsForScreen = aiSuggestions && aiSuggestions.screenId === mascotScreen.id ? aiSuggestions.items : null;
  const mascotSuggestions = useMemo(
    () => aiChipsForScreen || buildSuggestions(mascotScreen, mascotData, { seed: suggestionSeed, lastUserText }),
    [aiChipsForScreen, mascotScreen, mascotData, suggestionSeed, lastUserText],
  );

  // ---- ค่าที่ป้อนให้ตัวละครลอย (UI ล้วน) ----
  const mascotOverlayState: MascotVisualState =
    isVoiceCallOpen || isHandsFreeOpen || mascotMode !== 'closed'
      ? 'hidden'
      : mascotUi.quiet
      ? 'quiet'
      : mascotUi.bubbleOpen
      ? 'talking'
      : mascotUi.minimized
      ? 'minimized'
      : 'idle';
  const mascotShowsReply = replyScreenId === mascotScreen.id && !!lastAssistantMsg;
  // RCMB has one locked identity across every screen/state; fallback is communicated by UI status, not a second character.
  const mascotUsesFallback = shouldShowMascotFallbackNotice({
    isOnline,
    source: lastAssistantMsg?.aiSource,
    notice: lastAssistantMsg?.aiNotice,
    requestFailed: chatFailed && mascotShowsReply,
  });
  const mascotCharacterSrc = RCMB_MASCOT_CHARACTER;
  const mascotAccent: MascotAccent = chatFailed
    ? 'critical'
    : mascotUsesFallback || !isOnline || (mascotShowsReply && lastAssistantMsg?.mediaAnalyzed === false)
    ? 'warning'
    : 'normal';
  const runtimeMascotActivity = mascotRuntimeSnapshot.state
    ? mascotActivityForState(mascotRuntimeSnapshot.state)
    : null;
  const mascotActivity: MascotActivity = runtimeMascotActivity ?? (chatFailed
    ? 'error'
    : loading
    ? 'working'
    : !isOnline
    ? 'tired'
    : mascotHasUnread
    ? 'happy'
    : mascotShowsReply && lastAssistantMsg?.mediaAnalyzed === false
    ? 'alert'
    : mascotShowsReply && typeof lastAssistantMsg?.content === 'string' && !lastAssistantMsg.content.trim()
    ? 'waiting'
    : mascotShowsReply
    ? 'explain'
    : mascotOverlayState === 'talking'
    ? 'welcome'
    : 'idle');
  const mascotActivityLabel = mascotRuntimeSnapshot.state
    ? mascotRuntimeSnapshot.config.states[mascotRuntimeSnapshot.state].labelTH
    : MASCOT_ACTIVITY_PRESENTATION[mascotActivity].label;
  const mascotBubbleMessage = useMemo(() => {
    if (!mascotShowsReply || typeof lastAssistantMsg?.content !== 'string') return mascotScreen.hint;
    const flat = lastAssistantMsg.content
      .replace(/```[\s\S]*?```/g, '')
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/[*_#`>]/g, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    return flat.length > 700 ? `${flat.slice(0, 700)}…` : flat;
  }, [mascotShowsReply, lastAssistantMsg, mascotScreen.hint]);

  const mascotSourceNotice = useMemo(() => {
    if (!mascotShowsReply || !lastAssistantMsg) return undefined;
    if (lastAssistantMsg.mediaAnalyzed === false) {
      return `⚠️ Local-0.1 ยังไม่ได้วิเคราะห์รูป/เฟรมวิดีโอ${lastAssistantMsg.aiNotice ? ` · ${lastAssistantMsg.aiNotice}` : ''}`;
    }
    if (lastAssistantMsg.aiSource === 'offline_isan' || lastAssistantMsg.aiSource === 'offline_fallback') {
      return `โหมดออฟไลน์ · Local-0.1 ตอบจากคลังความรู้ในเครื่องร้าน${lastAssistantMsg.aiModel ? ` (${lastAssistantMsg.aiModel})` : ''}`;
    }
    if (lastAssistantMsg.aiSource === 'gemini') {
      return `Gemini (${lastAssistantMsg.aiModel || 'Google AI'})`;
    }
    return undefined;
  }, [mascotShowsReply, lastAssistantMsg]);

  // ---- ปุ่มอนุมัติบนแถวคำถามด่วน (ต้นแบบ UI/UX มือถือ — มติลูกพี่ 2026-11-29) ----
  // เอาเฉพาะเรื่องที่ AI เสนอแล้ว "ยังไม่ได้รับอนุญาต" (status = pending_confirmation) จากคำตอบของหน้านี้จริง
  // → ไม่อนุมัติแทนช่าง ไม่เดาว่าต้องอนุมัติ และไม่มีปุ่มค้างจากเรื่องเก่าที่ตัดสินไปแล้ว
  const pendingApprovalAction = useMemo(() => {
    const action = mascotShowsReply ? lastAssistantMsg?.action : undefined;
    return action && action.status === 'pending_confirmation' ? action : null;
  }, [mascotShowsReply, lastAssistantMsg]);

  // จำนวนปุ่มขึ้นกับงานจริง ณ ตอนนั้น: งานทั่วไป 2 ปุ่ม · ออกบิล/ปิดงานซ่อม 3 ปุ่ม (ยืนยัน + เปิดบิล / ยกเลิก)
  const mascotApproval = useMemo(() => approvalPromptForAction(pendingApprovalAction), [pendingApprovalAction]);

  const markActionStatus = useCallback((actionId: string, status: 'executed' | 'cancelled') => {
    setMessages((prev) =>
      prev.map((msg) => (msg.action?.id === actionId ? { ...msg, action: { ...msg.action, status } } : msg))
    );
  }, []);

  // กดปุ่มแล้ว → เรื่องรออนุมัติจบ (status เปลี่ยน) → แถวคืนเป็นคำถามด่วนชุดเดิมอัตโนมัติ
  const handleApprovalPress = useCallback((buttonId: string) => {
    const action = pendingApprovalAction;
    if (!action) return; // กันกดซ้ำ/กดค้างหลังตัดสินไปแล้ว
    if (buttonId === APPROVAL_CANCEL_ID) {
      haptic(HAPTIC_CANCEL_MS); // สั่นคนละจังหวะกับยืนยัน — มือเปียกก็รู้ตัวว่ากดถูกปุ่ม
      markActionStatus(action.id, 'cancelled');
      showToast(`⛔ ยกเลิกแล้ว: ${action.title} (ยังไม่แตะข้อมูลร้าน)`, 'info');
      return;
    }
    if (buttonId === APPROVAL_CONFIRM_INVOICE_ID) {
      haptic(HAPTIC_CONFIRM_MS);
      void handleConfirmAndInvoice(action); // ตั้ง status = executed + เปิดบิลให้เอง
      return;
    }
    haptic(HAPTIC_CONFIRM_MS);
    void executeGarageAction(action);
    markActionStatus(action.id, 'executed');
    if (action.type !== 'update_stock') showToast('✅ ดำเนินการเรียบร้อยแล้วครับลูกพี่!', 'success');
  }, [pendingApprovalAction, markActionStatus, showToast, handleConfirmAndInvoice, executeGarageAction]);

  // Send Chat Message Handler (fixed Gemini API key → Local-0.1 route + local BigGo/parts enrichment)
  const handleSendMessage = useCallback(async (
    content?: string,
    image?: string | null,
    videoOverride?: ExtractedVideoResult | null
  ) => {
    const textToSend = (content !== undefined ? content : input).trim();
    const imageToSend = image !== undefined ? image : selectedImage;
    const audioToKeepLocal = selectedAudio?.dataUrl || null;
    const videoToSend = videoOverride !== undefined ? videoOverride : selectedVideo;
    if (!textToSend && !imageToSend && !audioToKeepLocal && !videoToSend) return;

    const requestId = ++mascotRequestIdRef.current;
    const hasAiMediaToAnalyze = Boolean(imageToSend || videoToSend?.frames?.length);
    const canConnectRemotely = isOnline && (typeof navigator === 'undefined' || navigator.onLine !== false);
    mascotRequestInFlightRef.current = true;
    clearMascotActivityTimers();
    requestMascotActivity(hasAiMediaToAnalyze ? 'scanning' : canConnectRemotely ? 'connecting' : 'working', requestId, 'chat-request-start');
    const scheduleMascotWaiting = () => {
      if (mascotActivityWaitTimerRef.current !== null) window.clearTimeout(mascotActivityWaitTimerRef.current);
      mascotActivityWaitTimerRef.current = window.setTimeout(() => {
        if (mascotRequestIdRef.current === requestId && mascotRequestInFlightRef.current) {
          requestMascotActivity('waiting', requestId, 'chat-request-waiting');
        }
      }, 6500);
    };
    scheduleMascotWaiting();

    // ถ้าแชทเต็มปิดอยู่ ให้ตอบในกล่องข้อความของมาสคอต (ไม่เด้งหน้าต่างใหญ่มาบังงาน)
    if (mascotMode === 'closed') openMascotBubble();
    setLastUserText(textToSend);
    setChatFailed(false);
    setReplyScreenId(mascotScreen.id);

    const userMsgId = `user-${Date.now()}`;
    const assistantMsgId = `ai-${Date.now()}`;

    const fallbackLabel = videoToSend
      ? `🎬 [แนบวิดีโอ ${videoToSend.fileName} · ใช้เฉพาะ ${videoToSend.frames.length} เฟรมภาพ ไม่ส่งเสียงคลิป]`
      : audioToKeepLocal
      ? '🎙️ [ไฟล์เสียงเก็บไว้ฟังในเครื่อง — ไม่ได้ส่งให้แชทวิเคราะห์]'
      : '';
    const messageForAi = [
      textToSend || (videoToSend
        ? `ช่วยแนะนำจากเฟรมภาพ ${videoToSend.frames.length} เฟรมที่แนบจากวิดีโอ โดยไม่อ้างถึงเสียงในคลิป`
        : imageToSend
          ? 'ช่วยตรวจภาพที่แนบ โดยระบุข้อจำกัดหากระบบไม่สามารถวิเคราะห์ภาพได้'
          : audioToKeepLocal
            ? 'มีไฟล์เสียงอยู่บนอุปกรณ์เพื่อให้ช่างฟังเอง แต่ไม่ได้ส่งไฟล์ให้แชท'
            : ''),
      audioToKeepLocal
        ? 'ข้อจำกัด: ไฟล์เสียงถูกเก็บไว้ฟังในเครื่องและไม่ได้ส่งให้ AI. อย่าอ้างว่าได้ยินหรือวิเคราะห์เสียงแล้ว; หากต้องการคำแนะนำ ให้ขอช่างพิมพ์คำบรรยายเสียงและอาการที่เกิดร่วมด้วย'
        : '',
    ].filter(Boolean).join('\n\n');

    const userMsg: ChatMessage = {
      id: userMsgId,
      role: 'user',
      content: textToSend || fallbackLabel,
      image: imageToSend || undefined,
      audio: audioToKeepLocal || undefined,
      videoName: videoToSend?.fileName,
      videoFrames: videoToSend?.frames,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };

    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    localStorage.removeItem('motorboy:draft_input');
    setSelectedImage(null);
    setSelectedAudio(null);
    setSelectedVideo(null);
    setLoading(true);

    const aiMsgPlaceholder: ChatMessage = {
      id: assistantMsgId,
      role: 'assistant',
      content: '',
      provider: 'gemini',
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };

    setMessages((prev) => [...prev, aiMsgPlaceholder]);

    try {
      const aiService = await loadAIService();
      const history = messages
        .filter((m) => typeof m.content === 'string' && m.content.trim().length > 0)
        .slice(-6)
        .map(m => ({
          role: m.role,
          content: (m.content as string).slice(0, 1500)
        }));

      const askedOnScreen = mascotScreen.id;
      const centralKb = syncManager.getCentralKnowledge();
      const syncContext = {
        isOnline,
        pendingCount: pendingItems.filter(i => i.status === 'sync_pending').length,
        syncedCount: pendingItems.filter(i => i.status === 'synced').length,
        snapshotsCount: syncManager.getSnapshotsSync().length,
        conflictsCount: syncManager.getConflictsSync().length,
        centralKnowledgeCount: centralKb.length,
        lastWeeklyHygieneAt: syncManager.getLastWeeklyHygieneAt(),
      };

      // ถ่ายรูปอะไหล่ส่งเข้าแชท → ค้นร้านที่ขายของหน้าตาเดียวกันจาก BigGo Open API (มีรูป+ราคาจริง)
      // ยิงขนานไปกับ AI เสมอ: ถ้า BigGo ล่ม/ช้า แชทก็ยังตอบได้ตามปกติ (มี timeout ในตัว + ไม่เดาราคา)
      const canSearchMarket = isOnline && (typeof navigator === 'undefined' || navigator.onLine !== false);
      const marketGroupsPromise = imageToSend && canSearchMarket
        ? biggoService.searchMarketGroupsFromImage(imageToSend).catch((err) => ({
            groups: [] as BigGoPartOfferGroup[],
            note: `ค้นรูปผ่าน BigGo ไม่ได้: ${String(err)}`,
          }))
        : null;

      const {
        fullText,
        parts,
        partGroups,
        learnedMemory,
        suggestions: nextSuggestions,
        aiSource,
        aiModel,
        mediaAnalyzed,
        aiNotice,
      } = await aiService.sendMessage({
        screenContext: { id: mascotScreen.id, title: mascotScreen.title, focus: mascotScreen.focus, facts: mascotScreen.facts },
        message: messageForAi,
        image: imageToSend,
        videoFrames: videoToSend?.frames,
        preliminaryEstimate,
        conciseVoiceMode: speechService.getConciseVoiceMode(),
        history,
        partsCost,
        laborFee,
        config: aiConfig,
        syncContext,
        storeContext: {
          activeJob: activeJob ? {
            bikeModel: activeJob.bikeModel,
            customerName: activeJob.customerName,
            licensePlate: activeJob.licensePlate,
            symptoms: activeJob.symptoms,
            status: activeJob.status,
            partsUsed: activeJob.partsUsed,
            laborItems: activeJob.laborItems,
            totalPartsCost: activeJob.totalPartsCost,
            totalLaborCost: activeJob.totalLaborCost,
          } : null,
          customers: customers.slice(0, 15).map(c => ({
            name: c.name,
            phone: c.phone,
            licensePlate: c.licensePlate,
            bikeModel: c.bikeModel,
          })),
          customersCount: customers.length,
          appointments: appointmentCtx
            ? {
                today: appointmentCtx.stats.today,
                overdue: appointmentCtx.stats.overdue,
                next7Days: appointmentCtx.stats.next7Days,
                upcoming: appointmentCtx.upcoming,
              }
            : null,
          inventoryStats: {
            totalItems: inventoryItems.length,
            lowStockCount,
            lowStock: inventoryItems.filter(i => i.stock <= (i.minThreshold ?? 5)).slice(0, 20).map(i => ({
              name: i.name,
              partNo: i.partNo,
              stock: i.stock,
              minThreshold: i.minThreshold,
              sellPrice: i.sellPrice,
              servicePrice: i.servicePrice,
            })),
            topItems: inventoryItems.slice(0, 12).map(i => ({
              name: i.name,
              partNo: i.partNo,
              stock: i.stock,
              sellPrice: i.sellPrice,
              servicePrice: i.servicePrice,
            })),
          },
        },
        offlineContext: offlineStoreContext,
        isOnline,
        onMeta: (meta) => {
          if (mascotRequestIdRef.current === requestId && mascotRequestInFlightRef.current) {
            requestMascotActivity(hasAiMediaToAnalyze && meta.mediaAnalyzed === false
              ? 'alert'
              : meta.source === 'offline_isan' || meta.source === 'offline_fallback'
              ? 'think'
              : 'working', requestId, 'chat-response-meta');
            scheduleMascotWaiting();
          }
          setMessages((prev) =>
            prev.map((msg) =>
              msg.id === assistantMsgId
                ? {
                    ...msg,
                    aiSource: meta.source,
                    aiModel: meta.model,
                    mediaAnalyzed: meta.mediaAnalyzed,
                    aiNotice: meta.reason || meta.departmentNote,
                    aiDepartment: meta.department,
                    aiDepartmentName: meta.departmentName,
                    motozmoReferences: meta.motozmoReferences,
                  }
                : msg
            )
          );
        },
        onChunk: (chunkText) => {
          const { cleanText } = parseActionFromText(chunkText);
          const rawText = cleanText || chunkText;
          const displayChunk = stripHiddenTags(rawText, true);
          if (mascotRequestIdRef.current === requestId && mascotRequestInFlightRef.current) {
            setLoading(false);
            requestMascotActivity(displayChunk.trim() ? 'explain' : 'working', requestId, 'chat-response-stream');
            scheduleMascotWaiting();
          }

          setMessages((prev) =>
            prev.map((msg) =>
              msg.id === assistantMsgId ? { ...msg, content: displayChunk } : msg
            )
          );

          // Fast low-latency streaming TTS: begins speaking on the very first sentence
          if (ttsEnabled) {
            speechService.feedStreamChunk(displayChunk, assistantMsgId);
          }
        }
      });

      if (mascotRequestIdRef.current === requestId) {
        setLoading(false);
        mascotRequestInFlightRef.current = false;
        if (mascotActivityWaitTimerRef.current !== null) window.clearTimeout(mascotActivityWaitTimerRef.current);
        mascotActivityWaitTimerRef.current = null;
        requestMascotActivity('success', requestId, 'chat-request-success');
      }
      const { cleanText, action: parsedAction } = parseActionFromText(fullText);
      const finalAction = parsedAction;

      // ตัวเลือกอะไหล่จากคำค้น/AI แนะนำ แนบไปพร้อมคำตอบทันที (ไม่ต้องรอ BigGo ค้นรูป)
      const chatPartGroups = partGroups || [];

      // ทุก action (รวมถึง open_tool) ให้รอผู้ใช้กดยืนยันด้วยตนเองบนการ์ดเพื่อความปลอดภัยของข้อมูลร้านและหน้างาน

      setMessages((prev) =>
        prev.map((msg) =>
          msg.id === assistantMsgId ? {
            ...msg,
            content: cleanText || fullText,
            parts: parts,
            partGroups: chatPartGroups.length > 0 ? chatPartGroups : undefined,
            aiSource,
            aiModel,
            mediaAnalyzed,
            aiNotice,
            action: finalAction || undefined,
            learnedMemory: learnedMemory ? {
              id: learnedMemory.id,
              title: learnedMemory.title,
              content: learnedMemory.content,
              category: learnedMemory.category,
              source: learnedMemory.source,
              bikeModel: learnedMemory.bikeModel,
              tags: learnedMemory.tags,
              styleSignature: learnedMemory.styleSignature,
              isUpdated: learnedMemory.isUpdated,
            } : undefined,
          } : msg
        )
      );

      // ผลค้นรูปจาก BigGo (ถ้ามี) ค่อยตามมาแนบทีหลังแบบไม่บล็อกคำตอบ:
      // เอากลุ่มจากรูปถ่ายขึ้นก่อนกลุ่มจากคำค้นเสมอ เพราะช่างถ่ายของจริงมาให้ดู — ตรงกว่าคำพูด
      // และรายการเดียวกันจากสองแหล่งจะถูกรวมเป็นกลุ่มเดียว (ไม่ขึ้นการ์ดซ้ำให้แชทยาว)
      if (marketGroupsPromise) {
        marketGroupsPromise
          .then((marketGroups) => {
            if (!marketGroups) return;
            setMessages((prev) =>
              prev.map((msg) =>
                msg.id === assistantMsgId
                  ? {
                      ...msg,
                      partGroups: mergeOfferGroups(marketGroups.groups || [], msg.partGroups || []),
                      partGroupsNote: marketGroups.note || msg.partGroupsNote,
                    }
                  : msg
              )
            );
          })
          .catch(() => {
            // ค้นรูปพังก็ไม่เป็นไร — คำตอบแชทและตัวเลือกจากคลังร้านยังอยู่ครบ
          });
      }

      // ทางลัดคำถามถัดไป: ใช้ชุดที่ AI คิดเอง ถ้าไม่มี (ออฟไลน์/สำรอง) จะถอยไปใช้ชุดจากข้อมูลร้านสด
      setAiSuggestions(nextSuggestions.length > 0 ? { screenId: askedOnScreen, items: nextSuggestions } : null);
      setSuggestionSeed((n) => n + 1);

      if (learnedMemory) {
        showToast(
          `🧠 ${learnedMemory.isUpdated ? 'อัปเดตฐานความรู้ Local Memory' : 'จัดเก็บลงฐานความรู้ Local Memory'} แล้ว: "${learnedMemory.title}"`,
          'success'
        );
      }

      if (ttsEnabled) {
        speechService.finishStream(assistantMsgId);
      }
    } catch (err: any) {
      const isLatestRequest = mascotRequestIdRef.current === requestId;
      if (isLatestRequest) {
        setLoading(false);
        mascotRequestInFlightRef.current = false;
        clearMascotActivityTimers();
        requestMascotActivity('error', requestId, 'chat-request-error');
      }
      console.error('Chat error:', err);
      // อย่าทิ้งฟองแชทว่างค้างไว้ — บอกช่างตรงๆ ว่าส่งไม่สำเร็จ
      setMessages((prev) =>
        prev.map((msg) =>
          msg.id === assistantMsgId && !msg.content
            ? { ...msg, content: '⚠️ ส่งข้อความไม่สำเร็จ ลองกดส่งใหม่อีกครั้งนะครับลูกพี่ (ตรวจสัญญาณเน็ตด้วย)' }
            : msg
        )
      );
      if (isLatestRequest) {
        setChatFailed(true);
        showToast('ส่งข้อความไม่สำเร็จ ลองใหม่อีกครั้ง', 'error');
      }
    }
  }, [input, selectedImage, selectedAudio, selectedVideo, preliminaryEstimate, isOnline, messages, partsCost, laborFee, ttsEnabled, aiConfig, speakText, activeJob, customers, inventoryItems, pendingItems, appointmentCtx, offlineStoreContext, showToast, mascotMode, openMascotBubble, mascotScreen, clearMascotActivityTimers, requestMascotActivity]);

  const handleQuickAsk = useCallback((promptText: string) => {
    openMascot();
    handleSendMessage(promptText);
  }, [handleSendMessage, openMascot]);

  const handleStartJobWithAI = useCallback((job: ActiveJob) => {
    setActiveJob(job);
    setActiveCase(job.bikeModel);
    openMascot();
    setIsNewCaseModalOpen(false);

    const symptomText = job.symptoms?.trim() || 'ตรวจเช็คและบำรุงรักษาทั่วไป';
    const custText = job.customerName ? ` ลูกค้า: คุณ ${job.customerName}` : '';
    const plateText = job.licensePlate ? ` (ทะเบียน: ${job.licensePlate})` : '';

    // หมายเหตุ: NewCaseModal.saveJobIntake บันทึก repair_note และข้อมูลลูกค้าลงคิวแล้ว เพื่อกันบันทึกเบิ้ลจึงไม่ต้องซ้ำที่นี่
    handleSendMessage(
      `เปิดเคสรับรถใหม่เข้าสู่ระบบอู่:\n- รุ่นรถ: ${job.bikeModel}${custText}${plateText}\n- อาการที่แจ้ง: ${symptomText}\n- ระยะทาง: ${job.mileage ? `${job.mileage.toLocaleString()} กม.` : 'ไม่ระบุ'}\n\nกรุณาช่วยดำเนินการอย่างเป็นระบบ:\n1) วิเคราะห์สาเหตุหลักที่เป็นไปได้ตามหลักช่าง และรหัสโค้ดไฟเตือน FI ที่อาจเกี่ยวข้อง\n2) ลำดับขั้นตอนการรื้อตรวจเช็ค 1-2-3 และเครื่องมือจำเป็น\n3) รายการอะไหล่ที่คาดว่าจะต้องเปลี่ยน พร้อมสเปกสำคัญ (แรงขันปอนด์ N.m หรือเบอร์อะไหล่)\n4) แนบ action card \`\`\`garage_action สำหรับเครื่องมือที่เกี่ยวข้อง (เช่น open_tool: 'wiring' หรือ 'valve_specs' หรือ 'parts_diagram') หรือเตรียมเปิดบิล create_invoice ได้ทันทีครับ 🛠️`
    );
  }, [handleSendMessage, openMascot]);

  const handleStartJobWithInvoice = useCallback((job: ActiveJob) => {
    setActiveJob(job);
    setActiveCase(job.bikeModel);
    setIsNewCaseModalOpen(false);
    // ล้างสรุปบิลเก่า — ไม่งั้นโมดัลจะโชว์แพ็คเกจ/ยอดของเคสก่อนหน้าแทนเคสใหม่
    setEditingInvoice(null);
    setRepairSummaryForInvoice(null);
    setInvoiceCustomer({
      name: job.customerName,
      phone: job.phone,
      licensePlate: job.licensePlate,
      bikeModel: job.bikeModel,
    });
    setIsQuickInvoiceOpen(true);
  }, []);

  const handleMobileNavigation = (tab: string) => {
    // คลัง/ตั้งค่า เป็นหน้าต่างลอย ไม่ใช่แท็บ — ไม่เปลี่ยนแท็บ ไม่งั้นปิดหน้าต่างแล้วแถบล่างไม่ไฮไลต์แท็บไหนเลย
    if (tab === 'inventory') { setIsInventoryOpen(true); return; }
    if (tab === 'settings') { setIsSettingsOpen(true); return; }
    // "ผู้ช่วย AI" = กาง/พับมาสคอต, "หน้าร้าน" = พับมาสคอตกลับไปดูหน้าร้าน
    if (tab === 'chat') { mascotUi.restore(); setMascotMode((m) => (m === 'closed' ? 'panel' : 'closed')); return; }
    setMascotMode('closed');
  };

  const handleAddPartToInvoice = (part: BigGoPart, includeService = false) => {
    const inventoryItem = part.inventoryId
      ? inventoryItems.find((item) => item.id === part.inventoryId)
      : undefined;
    const line = bigGoPartInvoiceLine(part, inventoryItem, includeService ? 'service' : 'regular');
    const nextJob = addPartsToActiveJob(activeJob, [line]);
    setActiveJob(nextJob);
    setSelectedInvoicePart(null);
    setEditingInvoice(null);
    // Build from the updated job only. Re-seeding this same line via initialItem would double its quantity.
    generateRepairSummaryForInvoice(undefined, [], undefined, nextJob);
    setIsQuickInvoiceOpen(true);
    showToast(
      <div>
        เพิ่ม <strong>{part.name}</strong>{line.note ? ' (รวมค่าบริการแล้ว)' : ''} ลงในใบเสนอราคา + บันทึกในงานซ่อมแล้วจ้า
      </div>,
      'success',
    );
  };

  /**
   * ช่างกดเลือกอะไหล่ "ร้าน/รายการจริง" 1 ใบจากตัวเลือกในแชท → ดึงเข้าบิล + งานซ่อมทันที
   * แล้วบันทึกการตัดสินใจไว้ เพื่อให้แชทเปิดรายการอะไหล่ถัดไปให้ (และยุบรายการนี้เป็นบรรทัดเดียว)
   */
  const handlePickPartOffer = (messageId: string, group: BigGoPartOfferGroup, offer: BigGoPart) => {
    if (!offer || !group) return;
    handleAddPartToInvoice(offer);
    setMessages((prev) =>
      prev.map((msg) =>
        msg.id === messageId
          ? {
              ...msg,
              partDecisions: {
                ...(msg.partDecisions || {}),
                [group.id]: chosenDecision(offer),
              },
            }
          : msg
      )
    );
  };

  /** ข้ามอะไหล่รายการนี้ (ยังไม่เข้าบิล) — เป้าหมายเดียวคือเปิดรายการถัดไปให้ช่างเลือกต่อ */
  const handleSkipPartGroup = (messageId: string, group: BigGoPartOfferGroup) => {
    if (!group) return;
    setMessages((prev) =>
      prev.map((msg) =>
        msg.id === messageId
          ? {
              ...msg,
              partDecisions: { ...(msg.partDecisions || {}), [group.id]: skippedDecision() },
            }
          : msg
      )
    );
    showToast(`ข้ามรายการ "${group.label}" แล้ว — เปิดรายการถัดไปให้เลือกครับ`, 'info');
  };

  /** กด "เลือกใหม่" = ลบการตัดสินใจของกลุ่มนั้น (รายการถัดไปยังคงสถานะเดิมไว้ ไม่เสียงานที่ทำไป) */
  const handleUndoPartGroup = (messageId: string, group: BigGoPartOfferGroup) => {
    if (!group) return;
    setMessages((prev) =>
      prev.map((msg) => {
        if (msg.id !== messageId) return msg;
        const next = { ...(msg.partDecisions || {}) };
        delete next[group.id];
        return { ...msg, partDecisions: next };
      })
    );
  };

  const handleAddAllPartsToInvoice = (parts: BigGoPart[], includeService = false) => {
    if (!parts || parts.length === 0) return;
    setRepairSummaryForInvoice(null);
    const mode = includeService ? 'service' : 'regular';
    const lines = parts.map((part) => {
      const inventoryItem = part.inventoryId
        ? inventoryItems.find((item) => item.id === part.inventoryId)
        : undefined;
      return bigGoPartInvoiceLine(part, inventoryItem, mode);
    });
    const nextJob = addPartsToActiveJob(activeJob, lines);
    setActiveJob(nextJob);
    openInvoiceFromActiveJob(undefined, nextJob);
    showToast(
      `⚡ ดึงอะไหล่ ${parts.length} รายการ${includeService ? ' (รายการที่มีราคาพร้อมบริการใช้ราคาชุด)' : ''} ลงบิลและงานซ่อมเรียบร้อยครับ!`,
      'success',
    );
  };

  return (
    <GarageLayout
      isSidebarOpen={isSidebarOpen}
      onToggleSidebar={() => setIsSidebarOpen(prev => !prev)}
      onCloseSidebar={() => setIsSidebarOpen(false)}
      onNewCase={handleNewCase}
      onQuickAsk={handleQuickAsk}
      onOpenInventory={() => setIsInventoryOpen(true)}
      onOpenCustomers={() => setIsCustomerDatabaseOpen(true)}
      onOpenHistory={() => {
        setHistoryFilterCustomer(null);
        openHistoryModal();
      }}
            onOpenInvoice={() => {
              openInvoiceFromActiveJob();
            }}
      onOpenMaintenance={() => setIsMaintenanceOpen(true)}
      onOpenDashboard={() => setMascotMode('closed')}
      onOpenSettings={() => setIsSettingsOpen(true)}
      onOpenSyncModal={() => setIsSyncModalOpen(true)}
      onOpenCalendar={() => setIsCalendarOpen(true)}
      onOpenBackup={() => setIsSyncModalOpen(true)}
      onSyncAll={handleSyncAll}
      activeCase={activeCase}
      setActiveCase={handleSetActiveCase}
      activeJob={activeJob}
      activeTab={
        isInventoryOpen
          ? 'inventory'
          : isSettingsOpen
            ? 'settings'
            : mascotMode === 'closed'
              ? 'dashboard'
              : 'chat'
      }
      onNavigate={handleMobileNavigation}
      isOnline={isOnline}
      lowStockCount={lowStockCount}
      inventoryItems={inventoryItems}
      pendingItems={pendingItems}
      onOpenVoiceCall={() => {
        speechService.primeSpeech();
        setIsVoiceCallOpen(true);
      }}
      onOpenHandsFree={() => setIsHandsFreeOpen(true)}
      onOpenToolMaintenance={() => setIsToolMaintenanceOpen(true)}
      onOpenValveSpecs={() => setIsValveSpecsOpen(true)}
      onOpenWiringDiagram={() => setIsWiringDiagramOpen(true)}
      onOpenEvManual={() => { setEvManualTab('spec'); setIsEvManualOpen(true); }}
      onOpenSoundAnalyzer={() => setIsSoundAnalyzerOpen(true)}
      onOpenObdScanner={() => setIsObdScannerOpen(true)}
      onOpenPartInspector={() => setIsPartInspectorOpen(true)}
      onOpenPartsLibrary={() => setIsPartsLibraryOpen(true)}
    >
      {/* Main Chat / Dashboard Container */}
      <div className="flex-1 flex flex-col min-h-0 bg-[var(--color-bg)] overflow-y-auto custom-scrollbar">
          <Suspense fallback={<div className="flex-1 flex items-center justify-center text-sm text-slate-400">กำลังโหลดแดชบอร์ด...</div>}>
          <Dashboard
            inventoryItems={inventoryItems}
            pendingItems={pendingItems}
            onOpenInvoice={() => {
              openInvoiceFromActiveJob();
            }}
            onOpenInventory={() => setIsInventoryOpen(true)}
            onOpenMaintenance={() => setIsMaintenanceOpen(true)}
            onOpenPartInspector={() => setIsPartInspectorOpen(true)}
            onOpenSoundAnalyzer={() => setIsSoundAnalyzerOpen(true)}
            onOpenObdScanner={() => setIsObdScannerOpen(true)}
            onOpenPartsLibrary={() => setIsPartsLibraryOpen(true)}
            onOpenVoiceCall={() => {
              speechService.primeSpeech();
              setIsVoiceCallOpen(true);
            }}
            onOpenHandsFree={() => setIsHandsFreeOpen(true)}
            onOpenToolMaintenance={() => setIsToolMaintenanceOpen(true)}
            onOpenCalendar={() => setIsCalendarOpen(true)}
            onOpenCustomers={() => setIsCustomerDatabaseOpen(true)}
            onOpenHistory={() => {
              setHistoryFilterCustomer(null);
              openHistoryModal();
            }}
            activeCase={activeCase}
            activeJob={activeJob}
          />
          </Suspense>
      </div>

      {/* แถบล่างมือถือเหลือ "แถวเดียว" ใน GarageLayout แล้ว (ลบ MobileBottomNav ทิ้ง —
          เดิมซ้อนสองแถว = 10 ปุ่มจอเดียว และซ้ำกับการกระทำที่มีปุ่มของตัวเองอยู่แล้ว:
          เปิดเคสซ้ำป้ายเคส · หน้าร้านซ้ำงานร้าน · มือเลอะซ้ำป้าย · โทรซ้ำปุ่มกลม) */}

      {/* Modals (lazy chunks) */}
      <Suspense fallback={null}>
      <NewCaseModal
        isOpen={isNewCaseModalOpen}
        onClose={() => setIsNewCaseModalOpen(false)}
        customers={customers}
        activeCase={activeCase}
        repairHistory={pendingItems}
        prefillCustomer={prefillCustomerForNewCase}
        onStartJobWithAI={handleStartJobWithAI}
        onStartJobWithInvoice={handleStartJobWithInvoice}
        onAddPendingItem={handleAddPendingItem}
        onRecordCustomer={recordCustomerTransaction}
      />

      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        ttsEnabled={ttsEnabled}
        onToggleTTS={handleToggleTTS}
        isOnline={isOnline}
        onToggleOnline={handleToggleOnline}
        aiConfig={aiConfig}
        onSaveAIConfig={(cfg) => setAiConfig(cfg)}
      />

      {hasOpenedHistoryModal && (
      <CustomerRepairHistoryModal
        isOpen={isHistoryOpen}
        onClose={() => setIsHistoryOpen(false)}
        pendingItems={pendingItems}
        onDeletePendingItem={handleDeleteHistoryItem}
        onEditInvoice={(item) => {
          setRepairSummaryForInvoice(null);
          setInvoiceCustomer(null);
          setSelectedInvoicePart(null);
          setEditingInvoice(item);
          setIsQuickInvoiceOpen(true);
        }}
        onVoidInvoice={handleVoidInvoice}
        onSendToChat={(prompt) => {
          setIsHistoryOpen(false);
          openMascot();
          handleSendMessage(prompt);
        }}
        onSelectCaseToContinue={(item) => {
          setActiveJob({
            customerName: item.customerName,
            phone: item.phone,
            licensePlate: item.licensePlate,
            bikeModel: item.bikeModel || activeCase,
            symptoms: item.symptoms || item.details,
            status: 'repairing',
          });
          if (item.bikeModel) handleSetActiveCase(item.bikeModel);
          openMascot();
          handleSendMessage(
            `ดำเนินการตรวจเช็คและซ่อมต่อจากเคสเดิมในระบบ:\n- หัวข้องาน: ${item.title}\n- ข้อมูลรถ: ${item.bikeModel || activeCase} (ลูกค้า: ${item.customerName || 'ลูกค้าหน้าร้าน'})\n- อาการ/บันทึกเดิม: ${item.details}\n\nกรุณาช่วยวิเคราะห์และดำเนินการ:\n1) วิเคราะห์อาการต่อเนื่อง และประเมินจุดที่ต้องรื้อตรวจสอบเพิ่มเติม\n2) สเปกสำคัญและเครื่องมือที่ต้องใช้\n3) แนะนำอะไหล่และค่าแรงที่ต้องประเมินเพิ่มเติม\n4) แนบ action card \`\`\`garage_action (เช่น create_invoice หรือ open_tool ที่เกี่ยวข้อง) เพื่อให้ช่างกดดำเนินการต่อในระบบได้ทันทีครับ`
          );
        }}
        onSelectCaseToInvoice={(item) => {
          // ล้างสรุปบิลเก่า + เก็บรายการ/ยอดเดิมของเคสไว้เป็นค่าตั้งต้น (กันเปิดบิลว่าง)
          setEditingInvoice(null);
          setRepairSummaryForInvoice(null);
          setInvoiceCustomer({
            name: item.customerName,
            phone: item.phone,
            licensePlate: item.licensePlate,
            bikeModel: item.bikeModel || activeCase,
            billMode: item.billMode,
            lineItems: Array.isArray(item.items) && item.items.length > 0
              ? item.items.map((it) => ({
                  name: it.name,
                  price: it.price,
                  quantity: it.quantity,
                  cost: it.cost,
                  type: it.type === 'labor' ? 'labor' : 'part',
                  partNo: it.partNo,
                  note: it.note,
                }))
              : undefined,
            partsTotal: (!item.items || item.items.length === 0) && typeof item.amount === 'number' && item.amount > 0 ? item.amount : undefined,
          });
          setIsQuickInvoiceOpen(true);
        }}
        initialFilter={historyFilterCustomer}
      />
      )}

      <CustomerDatabase
        isOpen={isCustomerDatabaseOpen}
        onClose={() => setIsCustomerDatabaseOpen(false)}
        customers={customers}
        onAddCustomer={addCustomer}
        onUpdateCustomer={updateCustomer}
        onDeleteCustomer={deleteCustomer}
        onSelectCustomerForNewCase={(c) => {
          setPrefillCustomerForNewCase(c);
          handleSetActiveCase(c.bikeModel || activeCase);
          setActiveJob(prev => ({
            ...prev,
            customerName: c.name,
            phone: c.phone,
            licensePlate: c.licensePlate,
            bikeModel: c.bikeModel || prev.bikeModel
          }));
          setIsCustomerDatabaseOpen(false);
          setIsNewCaseModalOpen(true);
        }}
        onSelectCustomerForInvoice={(c) => {
          setEditingInvoice(null);
          setRepairSummaryForInvoice(null);
          setInvoiceCustomer({
            name: c.name,
            phone: c.phone,
            licensePlate: c.licensePlate,
            bikeModel: c.bikeModel
          });
          setIsCustomerDatabaseOpen(false);
          setIsQuickInvoiceOpen(true);
        }}
        onSelectCustomerForHistory={(c) => {
          setHistoryFilterCustomer(c.name || c.licensePlate);
          setIsCustomerDatabaseOpen(false);
          openHistoryModal();
        }}
      />

      <QuickInvoiceModal
        isOpen={isQuickInvoiceOpen}
        onClose={() => {
          setIsQuickInvoiceOpen(false);
          setSelectedInvoicePart(null);
          setEditingInvoice(null);
        }}
        onSendToChat={(prompt) => {
          setIsQuickInvoiceOpen(false);
          setEditingInvoice(null);
          openMascot();
          handleSendMessage(prompt);
        }}
        onSaveOffline={handleAddPendingItem}
        editingInvoice={editingInvoice}
        onUpdateInvoice={handleUpdateInvoice}
        initialItem={selectedInvoicePart}
        initialCustomer={invoiceCustomer || (activeJob ? {
          name: activeJob.customerName,
          phone: activeJob.phone,
          licensePlate: activeJob.licensePlate,
          bikeModel: activeJob.bikeModel
        } : null)}
        initialJob={activeJob}
        repairSummary={repairSummaryForInvoice}
        onRefreshSummary={() => {
          const s = repairSummaryForInvoice;
          const lines = s
            ? [
                ...s.parts.map((p) => ({ name: p.name, price: p.price, quantity: p.quantity, cost: p.cost, type: 'part' as const, note: p.note, partNo: p.partNo })),
                ...s.labors.map((l) => ({ name: l.name, price: l.price, quantity: l.quantity, cost: l.cost, type: 'labor' as const, note: l.note })),
              ]
            : undefined;
          return generateRepairSummaryForInvoice(
            lines,
            undefined,
            s ? { packageName: s.packageName, warranty: s.warranty, toolsToPrepare: s.toolsToPrepare } : undefined,
          ).summary;
        }}
        customers={customers}
        inventoryItems={inventoryItems}
        onRecordCustomerTransaction={recordCustomerTransaction}
        onDeductInventoryStock={handleDeductInventoryStock}
        onOpenRepairHistory={(filterText) => {
          setHistoryFilterCustomer(filterText || null);
          openHistoryModal();
        }}
      />

      <OfflineSyncModal
        isOpen={isSyncModalOpen}
        onClose={() => setIsSyncModalOpen(false)}
        isOnline={isOnline}
        onToggleOnline={handleToggleOnline}
        pendingItems={pendingItems}
        customers={customers}
        inventoryItems={inventoryItems}
        onSyncAll={handleSyncAll}
        onAddPendingItem={handleAddPendingItem}
        onClearItem={handleClearPendingItem}
        onUpdateItem={handleUpdatePendingItem}
        onClearSynced={handleClearSynced}
        onRestoreBackup={async (items) => {
          const replaced = await syncManager.replacePendingItems(items);
          if (!replaced) return false;
          try {
            const serialized = JSON.stringify(items);
            window.localStorage.setItem('motorboy:pendingItems', serialized);
            if (window.localStorage.getItem('motorboy:pendingItems') !== serialized) return false;
          } catch {
            return false;
          }
          setPendingItems(items);
          return true;
        }}
        onRestoreCustomers={restoreCustomers}
        onRestoreInventory={restoreInventoryItems}
        onRunWeeklyHygiene={handleRunWeeklyHygiene}
        onSendToChat={(prompt) => {
          setIsSyncModalOpen(false);
          handleSendMessage(prompt);
        }}
      />

      <InventoryTrackerModal
        isOpen={isInventoryOpen}
        onClose={() => setIsInventoryOpen(false)}
        items={inventoryItems}
        onUpdateStock={handleUpdateStock}
        onUpdateItem={updateItem}
        onDeleteItem={handleDeleteInventoryItem}
        onAddItem={handleAddInventoryItem}
        onSyncInventory={async () => { await handleSyncAll(); }}
        onOpenCloudSync={() => {
          setIsInventoryOpen(false);
          setIsSyncModalOpen(true);
        }}
        cloudSyncConnected={Boolean(syncManager.getShopInventoryPin())}
        isOnline={isOnline}
        lastSyncAt={syncManager.getInventoryLastSyncedAt()}
        demandReport={inventoryDemandReport}
        inventoryBotSettings={safeInventoryBotSettings}
        inventoryBotLastRunAt={inventoryBotLastRunAt}
        onUpdateInventoryBotSettings={(updates) => setInventoryBotSettings((prev) => ({
          ...normalizeInventoryBotSettings(prev),
          ...updates,
        }))}
        onRunInventoryBot={() => { runInventoryBotReview(true); }}
        onSendToChat={(prompt) => {
          setIsInventoryOpen(false);
          handleSendMessage(prompt);
        }}
      />

      <MaintenanceScheduleModal
        isOpen={isMaintenanceOpen}
        onClose={() => setIsMaintenanceOpen(false)}
      />

      <RepairCalendarModal
        isOpen={isCalendarOpen}
        onClose={() => setIsCalendarOpen(false)}
        prefill={calendarPrefill}
        onPrefillConsumed={() => setCalendarPrefill(null)}
      />

      <PartInspectorModal
        isOpen={isPartInspectorOpen}
        onClose={() => setIsPartInspectorOpen(false)}
        onSendToChat={(prompt, image) => {
          openMascot();
          handleSendMessage(prompt, image);
        }}
        onSendVideoToChat={(prompt, video) => {
          openMascot();
          handleSendMessage(prompt, null, video);
        }}
      />

      <EngineSoundAnalyzerModal
        isOpen={isSoundAnalyzerOpen}
        onClose={() => setIsSoundAnalyzerOpen(false)}
        onSendToChat={(prompt) => {
          openMascot();
          handleSendMessage(prompt);
        }}
      />

      <ObdScannerModal
        isOpen={isObdScannerOpen}
        onClose={() => setIsObdScannerOpen(false)}
        activeJob={activeJob}
        customers={customers}
        pendingItems={pendingItems}
        onAddPendingItem={handleAddPendingItem}
      />

      <PartsVisualLibrary
        isOpen={isPartsLibraryOpen}
        onClose={() => setIsPartsLibraryOpen(false)}
        onSyncSymptomToCustomerHistory={handleSyncSymptomToCustomerHistory}
        onDeleteSymptomFromCustomerHistory={handleRemoveSymptomFromCustomerHistory}
        onOpenCustomerHistory={(customerFilter) => {
          setHistoryFilterCustomer(customerFilter?.trim() || null);
          setIsPartsLibraryOpen(false);
          openHistoryModal();
        }}
        onSelectPartForInvoice={(partName, price) => {
          setEditingInvoice(null);
          setSelectedInvoicePart({ name: partName, price, type: 'part' });
          setIsQuickInvoiceOpen(true);
        }}
        onSendToChat={(prompt, image) => {
          setIsPartsLibraryOpen(false);
          openMascot();
          handleSendMessage(prompt, image);
        }}
      />

      <VoiceCallModal
        isOpen={isVoiceCallOpen}
        onClose={() => setIsVoiceCallOpen(false)}
        activeJob={activeJob}
        onExecuteAction={executeGarageAction}
        onLogExchange={handleLogVoiceExchange}
        storeContext={voiceStoreContext}
        offlineContext={offlineStoreContext}
        screenContext={mascotScreen}
        isOnline={isOnline}
      />

      <HandsFreeDashboardModal
        isOpen={isHandsFreeOpen}
        onClose={() => setIsHandsFreeOpen(false)}
        onOpenVoiceCall={() => {
          speechService.primeSpeech();
          setIsHandsFreeOpen(false);
          setIsVoiceCallOpen(true);
        }}
        onOpenNotebook={() => {
          setIsHandsFreeOpen(false);
          setNotebookAutoRecord(true);
          setIsNotebookOpen(true);
        }}
        activeJob={activeJob}
        onExecuteAction={executeGarageAction}
        onLogExchange={handleLogVoiceExchange}
        onOpenTool={handleOpenTool}
        storeContext={voiceStoreContext}
        offlineContext={offlineStoreContext}
        isOnline={isOnline}
        screenContext={mascotScreen}
      />

      <NotebookModal
        isOpen={isNotebookOpen}
        onClose={() => {
          setIsNotebookOpen(false);
          setNotebookAutoRecord(false);
        }}
        autoRecord={notebookAutoRecord}
        caseLabel={activeJob.bikeModel || activeJob.customerName
          ? `${activeJob.bikeModel || 'รถ'}${activeJob.customerName ? ` • ${activeJob.customerName}` : ''}`
          : ''}
        onSendToChat={(prompt) => {
          setIsNotebookOpen(false);
          setNotebookAutoRecord(false);
          openMascot();
          handleSendMessage(prompt);
        }}
        onAddPartToJob={(name) => {
          handleAddPartToJob({ name, price: 0, source: 'manual' });
          showToast(`📝 จด "${name}" ลงเคสแล้ว — ใส่ราคาทีหลังในหน้าบิลได้เลย`, 'success');
        }}
      />

      <ToolMaintenanceModal
        isOpen={isToolMaintenanceOpen}
        onClose={() => setIsToolMaintenanceOpen(false)}
        onAskAI={(prompt) => {
          handleSendMessage(prompt);
          openMascot();
        }}
      />

      <ValveSpecsModal
        isOpen={isValveSpecsOpen}
        onClose={() => setIsValveSpecsOpen(false)}
        onAskAI={(prompt) => handleSendMessage(prompt)}
      />

      <WiringDiagramModal
        isOpen={isWiringDiagramOpen}
        onClose={() => setIsWiringDiagramOpen(false)}
        onAskAI={(prompt) => handleSendMessage(prompt)}
      />

      <EvBikeManualModal
        isOpen={isEvManualOpen}
        onClose={() => setIsEvManualOpen(false)}
        initialTab={evManualTab}
        onAskAI={(prompt) => {
          handleSendMessage(prompt);
          openMascot();
        }}
      />

      <AIMemoryModal
        isOpen={isAIMemoryOpen}
        onClose={() => setIsAIMemoryOpen(false)}
        onToast={showToast}
      />
      </Suspense>
      {/* มาสคอต AI ลอยอิสระ — อยู่เหนือทุกหน้าต่าง พับ/กาง/เต็มจอได้ */}

      <MascotOverlay
        state={mascotOverlayState}
        activity={mascotActivity}
        runtimeSnapshot={mascotRuntimeSnapshot}
        characterSrc={mascotCharacterSrc}
        poses={RCMB_MASCOT_POSES}
        name="RCMB"
        focusTitle={mascotScreen.title}
        message={mascotBubbleMessage}
        accent={mascotAccent}
        accentLabel={chatFailed ? 'ส่งข้อความไม่สำเร็จ' : !isOnline ? 'ออฟไลน์ — ตอบจากความรู้ในเครื่อง' : mascotShowsReply && lastAssistantMsg?.mediaAnalyzed === false ? 'Local-0.1 ยังไม่ได้ตรวจภาพ/เฟรมวิดีโอ' : mascotUsesFallback ? 'ตอบจาก Local-0.1 (ระบบสำรองในเครื่อง)' : undefined}
        sourceNotice={mascotSourceNotice}
        isBusy={loading || (mascotShowsReply && !!lastAssistantMsg && lastAssistantMsg.content === '')}
        isSpeaking={aiSpeaking}
        stats={mascotScreen.stats}
        suggestions={mascotSuggestions}
        onPickSuggestion={(text) => { if (!loading) handleSendMessage(text); }}
        onRefreshSuggestions={() => { setAiSuggestions(null); setSuggestionSeed((n) => n + 1); }}
        onOpenPageMenu={() => {
          const pageRoot = findMascotPageRoot(document);
          const controls = getVisibleMascotPageControls(pageRoot, document);
          const openedOnScreenId = mascotScreenId;
          const menuActions = createMascotPageMenuActions(pageRoot, {
            doc: document,
            isContextCurrent: () => mascotScreenIdRef.current === openedOnScreenId,
            onActionRun: () => setMascotPageMenuActions([]),
          });
          setMascotPageMenuActions(menuActions);
          const focusedControl = document.activeElement instanceof HTMLElement
            ? document.activeElement.closest<HTMLElement>(MASCOT_PAGE_CONTROL_SELECTOR)
            : null;
          const focused = focusedControl && controls.includes(focusedControl) ? focusedControl : null;
          const focusedLabel = focused ? getMascotPageControlLabel(focused) : '';
          const uniqueControls = controls.map((control) => {
            const label = getMascotPageControlLabel(control);
            return label ? `- [พร้อมใช้] ${control.matches('a[href]') ? 'ลิงก์' : 'ปุ่ม'}: ${label.slice(0, 90)}` : '';
          }).filter(Boolean).slice(0, 45);
          handleSendMessage([
            'เปิดโหมด “เมนูหน้านี้” สำหรับ RCMB',
            `หน้าปัจจุบัน: ${mascotScreen.title} (screenId: ${mascotScreenId})`,
            `บริบท: ${mascotScreen.hint}`,
            `ความสามารถและแผนที่ระบบที่ RCMB รู้จัก:\n${mascotScreen.facts.join('\n')}`,
            focusedLabel ? `ส่วนที่กำลังโฟกัส: ${focusedLabel}` : 'ยังไม่มี control ที่กำลังโฟกัสเป็นพิเศษ',
            'รายการด้านล่างอ่านจาก control ที่มองเห็นจริงในหน้าปัจจุบัน ณ เวลาที่กดปุ่ม',
            uniqueControls.length ? uniqueControls.join('\n') : 'ไม่พบ control ที่มองเห็นในพื้นที่หน้าปัจจุบัน',
            'จัดเมนูเป็น “งานหลัก”, “เครื่องมือช่วย” และ “ส่วนที่กำลังโฟกัส” โดยใช้ชื่อจาก control จริงและทะเบียนความสามารถที่ยืนยันแล้วเท่านั้น',
            'RCMB มองเห็นภาพรวมทุกพื้นที่ของระบบได้ แต่ต้องนำเสนอเฉพาะงานและปุ่มที่เกี่ยวข้องกับหน้าปัจจุบันก่อน ห้ามโยนเมนูทุกหน้ามาให้ช่างเลือก',
            'หากผู้ใช้ต้องการทำงานหลายขั้น ให้เสนอทีละขั้นในรูปแบบการ์ดเดียว เก็บบริบทเดิมเมื่อย้อนกลับ และอย่าแสดงขั้นตอนถัดไปก่อนเวลาที่ต้องใช้',
            'อธิบายตำแหน่งและหน้าที่ของแต่ละปุ่มอย่างสั้น ๆ แยกปุ่มที่พร้อมใช้กับปุ่มที่ถูกปิดใช้งาน ห้ามเดาฟังก์ชันที่ไม่มีในรายการ และห้ามอ้างว่ากดแทนผู้ใช้ได้',
            'ตอบภาษาไทย กระชับ และให้ผู้ใช้เลือกคีย์ลัดหรือถามวิธีใช้งานต่อได้'
          ].join('\n\n'));
        }}
        pageMenuActions={mascotPageMenuActions}
        onClosePageMenu={() => setMascotPageMenuActions([])}
        approval={mascotApproval}
        onApprovalPress={handleApprovalPress}
        primaryAction={{
          label: mascotShowsReply && (lastAssistantMsg?.action || lastAssistantMsg?.parts?.length) ? 'ดูรายละเอียดในแชทเต็ม' : 'เปิดแชทเต็ม (รูป / เสียง / ประวัติ)',
          onClick: () => setMascotMode('panel'),
        }}
        inputValue={input}
        onInputChange={setInput}
        onSend={() => { if (!loading) handleSendMessage(); }}
        onSpeak={() => {
          if (aiSpeaking) { speechService.stopSpeaking(); return; }
          speakText(mascotBubbleMessage, mascotShowsReply ? lastAssistantMsg?.id : undefined);
        }}
        muted={!ttsEnabled}
        onToggleMute={() => {
          if (ttsEnabled) speechService.stopSpeaking();
          setTtsEnabled(!ttsEnabled);
        }}
        hasUnread={mascotHasUnread}
        onToggleBubble={mascotUi.toggleBubble}
        onMinimize={mascotUi.minimize}
        onHide={mascotUi.hide}
        onRestore={mascotUi.restore}
      />

      {/* แชทเต็ม — เปิดจากกล่องข้อความ / เมนูล่าง / Ctrl+K */}
      <Suspense fallback={mascotMode === 'closed' ? null : (
        <div role="status" className="fixed inset-0 z-[90] flex items-center justify-center bg-[#0e1119] text-sm text-slate-400">
          กำลังโหลดหน้าต่างแชท…
        </div>
      )}>
      <MascotChatPanel
        mode={mascotMode}
        onModeChange={setMascotMode}
        screen={mascotScreen}
        suggestions={mascotSuggestions}
        suggestionsFromAI={!!aiChipsForScreen}
        approval={mascotApproval}
        onApprovalPress={handleApprovalPress}
        onPickSuggestion={(text) => { if (!loading) handleSendMessage(text); }}
        onRefreshSuggestions={() => { setAiSuggestions(null); setSuggestionSeed((n) => n + 1); }}
        onNewChat={() => {
          if (loading) return;
          clearMascotActivityTimers();
          mascotRequestIdRef.current += 1;
          mascotRequestInFlightRef.current = false;
          resetMascotRuntime('new-chat');
          speechService.stopSpeaking();
          setMessages([]);
          setAiSuggestions(null);
          setLastUserText('');
          setReplyScreenId(null);
          setChatFailed(false);
          setSuggestionSeed((n) => n + 1);
        }}
        busy={loading}
        activity={mascotActivity}
        activityLabel={mascotActivityLabel}
        topSlot={
          (activeJob.partsUsed?.length || 0) + (activeJob.laborItems?.length || 0) > 0 ? (
            <JobPartsTracker
              job={activeJob}
              onAddPart={handleAddPartToJob}
              onRemovePart={handleRemovePartFromJob}
              onAddLabor={handleAddLaborToJob}
              onRemoveLabor={handleRemoveLaborFromJob}
              onOpenInvoice={() => openInvoiceFromActiveJob()}
            />
          ) : null
        }
        chat={
          messages.length === 0 ? (
            <div className="flex-1 min-h-0 overflow-y-auto flex flex-col items-center justify-center text-center px-6 py-6 gap-2">
              <img src={RCMB_MASCOT_AVATAR} alt="" className="w-20 h-20 rounded-full border-2 border-amber-400/70 shadow-xl" />
              <p className="font-kanit-display text-base text-white mt-1">ว่าไงครับลูกพี่</p>
              <p className="text-sm text-slate-300 leading-relaxed max-w-[300px]">{mascotScreen.hint}</p>
              <p className="text-[11px] text-slate-500 max-w-[300px]">
                ตอนนี้ผมโฟกัสที่ <span className="text-amber-300">{mascotScreen.title}</span> แต่ถามเรื่องอื่นได้ทุกเรื่อง พิมพ์ พูด หรือส่งรูปมาได้เลย
              </p>
            </div>
          ) : (
                <AIChatAnalyzer
                messages={messages}
                inventoryItems={inventoryItems}
                loading={loading}
                onSpeak={speakText}
                onAddToInvoice={handleAddPartToInvoice}
                onAddAllToInvoice={handleAddAllPartsToInvoice}
                onPickPartOffer={handlePickPartOffer}
                onSkipPartGroup={handleSkipPartGroup}
                onUndoPartGroup={handleUndoPartGroup}
                addedPartNames={(activeJob.partsUsed || []).map((p) => p.name)}
                onConfirmAction={(action) => {
                  // Execute the action only after user confirms
                  executeGarageAction(action);
                  // Update the message's action status to confirmed
                  setMessages((prev) =>
                    prev.map((msg) =>
                      msg.action?.id === action.id
                        ? { ...msg, action: { ...msg.action, status: 'executed' as const } }
                        : msg
                    )
                  );
                  if (action.type !== 'update_stock') showToast('✅ ดำเนินการเรียบร้อยแล้วครับลูกพี่!', 'success');
                }}
                onCancelAction={(actionId) => {
                  // Update the message's action status to cancelled
                  setMessages((prev) =>
                    prev.map((msg) =>
                      msg.action?.id === actionId
                        ? { ...msg, action: { ...msg.action, status: 'cancelled' as const } }
                        : msg
                    )
                  );
                }}
                undoableActionId={lastActionUndo?.actionId ?? null}
                onUndoAction={handleUndoAction}
                onConfirmAndInvoice={handleConfirmAndInvoice}
                onOpenInvoice={(data) => {
                  const aiLines = data && (Array.isArray(data.lineItems) ? data.lineItems : Array.isArray(data.items) ? data.items : undefined);
                  openInvoiceFromActiveJob(aiLines);
                }}
                onOpenInventory={() => setIsInventoryOpen(true)}
                onOpenCustomers={() => setIsCustomerDatabaseOpen(true)}
                onOpenHistory={() => {
                  setHistoryFilterCustomer(null);
                  openHistoryModal();
                }}
                onUpdateJobStatus={(status) => {
                  setActiveJob(prev => ({ ...prev, status }));
                  showToast(`🔄 อัปเดตสถานะงานเรียบร้อยแล้ว`, 'success');
                }}
                onUpdateMemoryCategory={(memoryId, category) => {
                  aiMemoryService.updateMemory(memoryId, { category });
                  setMessages((prev) =>
                    prev.map((m) =>
                      m.learnedMemory?.id === memoryId
                        ? { ...m, learnedMemory: { ...m.learnedMemory, category } }
                        : m
                    )
                  );
                  showToast('เปลี่ยนหมวดหมู่ในฐานความรู้แล้ว', 'success');
                }}
                onDeleteMemory={(memoryId) => {
                  aiMemoryService.deleteMemory(memoryId);
                  setMessages((prev) =>
                    prev.map((m) =>
                      m.learnedMemory?.id === memoryId ? { ...m, learnedMemory: undefined } : m
                    )
                  );
                  showToast('ลบความจำดังกล่าวออกแล้ว', 'info');
                }}
                onOpenAIMemory={() => setIsAIMemoryOpen(true)}
              />
          )
        }
        inputBar={
          <ChatInputBar
            compact
            input={input}
            setInput={setInput}
            selectedImage={selectedImage}
            setSelectedImage={setSelectedImage}
            selectedAudio={selectedAudio}
            setSelectedAudio={setSelectedAudio}
            selectedVideo={selectedVideo}
            setSelectedVideo={setSelectedVideo}
            preliminaryEstimate={preliminaryEstimate}
            setPreliminaryEstimate={setPreliminaryEstimate}
            onSend={() => { if (!loading) handleSendMessage(); }}
            loading={loading}
            ttsEnabled={ttsEnabled}
            setTtsEnabled={setTtsEnabled}
            partsCost={partsCost}
            setPartsCost={setPartsCost}
            laborFee={laborFee}
            setLaborFee={setLaborFee}
          />
        }
      />
      </Suspense>
    </GarageLayout>
  );
}
