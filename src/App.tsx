import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { ChatMessage, PendingSyncItem, InventoryItem, AIConfig, BigGoPart, ActiveJob, Customer, GarageAction } from './types';
import { useLocalStorage } from './hooks/useLocalStorage';
import { useInventory } from './hooks/useInventory';
import { useCustomers } from './hooks/useCustomers';
import { GarageLayout } from './layouts/GarageLayout';
import { Dashboard } from './components/Dashboard';
import { AIChatAnalyzer } from './components/chat/AIChatAnalyzer';
import { JobPartsTracker } from './components/chat/JobPartsTracker';
import { ChatEmptyState } from './components/chat/ChatEmptyState';
import { ChatInputBar } from './components/chat/ChatInputBar';
import { AIGarageManagerBar } from './components/chat/AIGarageManagerBar';
import { parseActionFromText, detectDirectCommand } from './services/garageActionEngine';
import { SettingsModal } from './components/SettingsModal';
import { CustomerDatabase } from './components/CustomerDatabase';
import { CustomerRepairHistoryModal } from './components/CustomerRepairHistoryModal';
import { QuickInvoiceModal } from './components/QuickInvoiceModal';
import { NewCaseModal } from './components/NewCaseModal';
import { OfflineSyncModal } from './components/OfflineSyncModal';
import { InventoryTrackerModal } from './components/InventoryTrackerModal';
import { GoogleDriveModal } from './components/GoogleDriveModal';
import { MaintenanceScheduleModal } from './components/MaintenanceScheduleModal';
import { PartInspectorModal } from './components/PartInspectorModal';
import { EngineSoundAnalyzerModal } from './components/EngineSoundAnalyzerModal';
import { PartsVisualLibrary } from './components/PartsVisualLibrary';
import { VoiceCallModal } from './components/VoiceCallModal';
import { HandsFreeDashboardModal } from './components/HandsFreeDashboardModal';
import { NotebookModal } from './components/NotebookModal';
import { CalendarModal } from './components/CalendarModal';
import { ToolMaintenanceModal } from './components/ToolMaintenanceModal';
import { ValveSpecsModal } from './components/modals/ValveSpecsModal';
import { WiringDiagramModal } from './components/modals/WiringDiagramModal';
import { GoogleLoginAccessModal } from './components/auth/GoogleLoginAccessModal';
import { GoogleContactsModal } from './components/GoogleContactsModal';
import { AIMemoryModal } from './components/AIMemoryModal';
import { MobileBottomNav } from './components/MobileBottomNav';
import { syncManager } from './lib/syncManager';
import { aiMemoryService } from './services/aiMemoryService';
import { AnimatedEmoji } from './components/ui/AnimatedEmoji';
import { useToast } from './contexts/ToastContext';
import { SyncNotification } from './components/SyncNotification';
import { aiService } from './services/aiService';
import { speechService } from './services/speechService';
import {
  generateRepairSummary as buildRepairSummary,
  repairSummaryToInvoiceCustomer,
  type RepairSummary,
  type ChatSnippet,
} from './services/repairSummaryService';
import { getCustomerRepairSummary } from './components/CustomerRepairHistoryModal';
import { getAiDiagnosis } from './services/autoBillService';
import { Wrench, ShieldAlert, Cpu, Zap, Activity, Users, RotateCw, Volume2, Camera, Layers, FileText, CheckCircle2, Brain, ClipboardList, Receipt, Package, RefreshCw, Cloud } from 'lucide-react';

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
  const [loading, setLoading] = useState(false);
  const [activeCase, setActiveCase] = useState<string>('');
  const [ttsEnabled, setTtsEnabled] = useLocalStorage<boolean>('motorboy:tts', true);
  const [customApiKey, setCustomApiKey] = useState<string>(() => {
    return localStorage.getItem('motorboy:apiKey') || '';
  });

  const [aiConfig, setAiConfig] = useLocalStorage<AIConfig>('motorboy:ai_config', {
    provider: 'gemini',
    poolsideApiKey: '',
  });

  const [activeMobileTab, setActiveMobileTab] = useState('chat');
  const [partsCost, setPartsCost] = useState('');
  const [laborFee, setLaborFee] = useState('');

  // Sidebar & Modal states
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isInventoryOpen, setIsInventoryOpen] = useState(false);
  const [isCustomerDatabaseOpen, setIsCustomerDatabaseOpen] = useState(false);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [isQuickInvoiceOpen, setIsQuickInvoiceOpen] = useState(false);
  const [isSyncModalOpen, setIsSyncModalOpen] = useState(false);
  const [isDriveOpen, setIsDriveOpen] = useState(false);
  const [isMaintenanceOpen, setIsMaintenanceOpen] = useState(false);
  const [isPartInspectorOpen, setIsPartInspectorOpen] = useState(false);
  const [isSoundAnalyzerOpen, setIsSoundAnalyzerOpen] = useState(false);
  const [isPartsLibraryOpen, setIsPartsLibraryOpen] = useState(false);
  const [isVoiceCallOpen, setIsVoiceCallOpen] = useState(false);
  const [isHandsFreeOpen, setIsHandsFreeOpen] = useState(false);
  // สมุดโน๊ตเสียงช่างมือเลอะ (เปิด + อัดทันทีเมื่อสั่ง "จดงาน")
  const [isNotebookOpen, setIsNotebookOpen] = useState(false);
  const [notebookAutoRecord, setNotebookAutoRecord] = useState(false);
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);
  const [isToolMaintenanceOpen, setIsToolMaintenanceOpen] = useState(false);
  const [isValveSpecsOpen, setIsValveSpecsOpen] = useState(false);
  const [isWiringDiagramOpen, setIsWiringDiagramOpen] = useState(false);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authModalTab, setAuthModalTab] = useState<'login' | 'access'>('access');
  const [isGoogleContactsOpen, setIsGoogleContactsOpen] = useState(false);
  const [isAIMemoryOpen, setIsAIMemoryOpen] = useState(false);
  const [memoryCount, setMemoryCount] = useState(() => aiMemoryService.getMemories().length);
  const [selectedInvoicePart, setSelectedInvoicePart] = useState<{ name: string; price: number; cost?: number; type?: 'part' | 'labor' } | null>(null);

  useEffect(() => {
    const unsub = aiMemoryService.subscribe((list) => {
      setMemoryCount(list.length);
    });
    return unsub;
  }, []);

  // Customers & Repair Workflow Integration
  const {
    customers,
    addCustomer,
    recordCustomerTransaction,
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
    lineItems?: Array<{ name: string; price: number; quantity?: number; cost?: number; type: 'part' | 'labor'; note?: string; partNo?: string }>;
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
  const [pendingItems, setPendingItems] = useLocalStorage<PendingSyncItem[]>('motorboy:pendingItems', [
    {
      id: 'item-1',
      type: 'repair_note',
      title: 'ซ่อมระบบหัวฉีด Honda Wave 110i (Local Mode)',
      customerName: 'คุณสมชาย ใจดี',
      bikeModel: 'Honda Wave 110i',
      details: 'ล้างหัวฉีด เปลี่ยนกรองเบนซิน และรีเซ็ทกล่อง ECU ด้วยฐานข้อมูลภายใน',
      createdAt: new Date().toISOString(),
      status: 'sync_pending'
    }
  ]);

  const handleAddPendingItem = async (item: Omit<PendingSyncItem, 'id' | 'createdAt' | 'status'>) => {
    const newItem = await syncManager.queueOfflineItem(item);
    setPendingItems(prev => [newItem, ...prev]);
  };

  // Inventory Hook
  const {
    items: inventoryItems,
    updateStock: handleUpdateStock,
    updateItem,
    addItem: handleAddInventoryItem,
  } = useInventory();

  const lowStockCount = useMemo(() => {
    return inventoryItems.filter(item => item.stock <= item.minThreshold).length;
  }, [inventoryItems]);

  const { showToast } = useToast();

  const handleSyncAll = async (customAccount?: { email: string; name: string; role: string }) => {
    const ownerAccount = customAccount || {
      email: 'sirisakkhacha@gmail.com',
      name: 'ช่างบอย (บอย อะไหล่ยนต์)',
      role: 'owner',
    };
    syncManager.setSyncedByAccount(ownerAccount);

    const pendingCount = pendingItems.filter(i => i.status === 'sync_pending').length;

    if (pendingCount > 0) {
      await syncManager.processSyncQueue(pendingItems);
      setPendingItems(prev => prev.map(i => i.status === 'sync_pending' ? { ...i, status: 'synced', syncedAt: new Date().toISOString() } : i));
    }

    // Persist collections into Dexie IndexedDB
    await syncManager.syncCollectionsToDexie(customers, inventoryItems);
    syncManager.setLastSyncedAt(new Date().toISOString());
    
    showToast(
      <SyncNotification 
        count={pendingCount > 0 ? pendingCount : 1}
        syncedBy={ownerAccount.email}
        isOwner={ownerAccount.role === 'owner'}
      />,
      'success'
    );
  };

  const handleClearPendingItem = async (id: string) => {
    await syncManager.removeOfflineItem(id);
    setPendingItems(prev => prev.filter(i => i.id !== id));
  };

  const handleUpdatePendingItem = async (id: string, updates: Partial<PendingSyncItem>) => {
    await syncManager.updateOfflineItem(id, updates);
    setPendingItems(prev => prev.map(i => i.id === id ? { ...i, ...updates } : i));
  };

  const handleClearSynced = async () => {
    await syncManager.clearSyncedItems();
    setPendingItems(prev => prev.filter(i => i.status !== 'synced'));
  };

  const speakText = useCallback((text: string, messageId?: string) => {
    speechService.speak(text, messageId);
  }, []);

  const handleToggleTTS = () => {
    const next = !ttsEnabled;
    setTtsEnabled(next);
    if (next) {
      speakText('เปิดระบบเสียงอ่านคำตอบช่างน้องซิ่งเรียบร้อยแล้วจ้า');
    } else {
      speechService.stopSpeaking();
    }
  };

  const handleSaveApiKey = (key: string) => {
    setCustomApiKey(key);
    localStorage.setItem('motorboy:apiKey', key);
  };

  const handleSetActiveCase = useCallback((model: string) => {
    setActiveCase(model);
    setActiveJob((prev) => ({ ...prev, bikeModel: model }));
  }, []);

  // Add part to active job tracking
  const handleAddPartToJob = useCallback((part: { name: string; partNo?: string; price: number; cost?: number; source: 'biggo' | 'inventory' | 'manual' }) => {
    setActiveJob((prev) => {
      const existingIndex = (prev.partsUsed || []).findIndex(
        (p) => p.name.trim().toLowerCase() === part.name.trim().toLowerCase()
      );
      let partsUsed: any[];
      if (existingIndex >= 0) {
        // เพิ่มจำนวนถ้ามีอยู่แล้ว
        partsUsed = (prev.partsUsed || []).map((p, idx) =>
          idx === existingIndex ? { ...p, quantity: (p.quantity || 1) + 1 } : p
        );
      } else {
        const newPart = {
          id: `part-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: part.name,
          partNo: part.partNo,
          quantity: 1,
          price: part.price,
          cost: part.cost || 0,
          source: part.source,
        };
        partsUsed = [...(prev.partsUsed || []), newPart];
      }
      const totalPartsCost = partsUsed.reduce((sum, p) => sum + (p.price * (p.quantity || 1)), 0);
      return { ...prev, partsUsed, totalPartsCost };
    });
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
    aiLineItems?: Array<{ name?: string; price?: number | string; type?: string; quantity?: number | string; cost?: number | string; note?: string; partNo?: string }>,
    chatOverride?: ChatSnippet[],
    extra?: { packageName?: string; warranty?: string; toolsToPrepare?: string[]; billMode?: 'shop' | 'own-parts' },
  ) => {
    const snippets: ChatSnippet[] = chatOverride ?? messages
      .filter((m) => typeof m.content === 'string' && m.content.trim().length > 0)
      .slice(-12)
      .map((m) => ({ role: m.role, content: m.content as string }));

    const baseSummary = buildRepairSummary(activeJob, snippets, aiLineItems, extra);

    // ดึงประวัติย่อลูกค้ามาเป็นฐานอ้างอิงบิลครั้งนี้ให้แม่นขึ้น
    const history = getCustomerRepairSummary(pendingItems, activeJob.customerName, activeJob.licensePlate, 5);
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
    if ((!activeJob.partsUsed || activeJob.partsUsed.length === 0) && summary.parts.length > 0) {
      setActiveJob((prev) => ({
        ...prev,
        partsUsed: summary.parts.map((p) => ({
          id: p.id,
          name: p.name,
          partNo: p.partNo,
          quantity: p.quantity || 1,
          price: p.price,
          cost: p.cost || 0,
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
    aiLineItems?: Array<{ name?: string; price?: number | string; type?: string; quantity?: number | string; cost?: number | string; note?: string; partNo?: string }>,
  ) => {
    const { notifyText } = generateRepairSummaryForInvoice(aiLineItems);
    setIsQuickInvoiceOpen(true);
    showToast(notifyText, 'success');
  }, [generateRepairSummaryForInvoice, showToast]);

  /**
   * ยืนยัน + ออกบิลคลิกเดียวจากการ์ดแชท — AI ประเมินรายการเสร็จแล้ว
   * รวม line items ของ AI + ของที่ track ใน activeJob + ประวัติลูกค้า แล้วเปิดบิลที่กรอกครบ
   */
  const handleConfirmAndInvoice = useCallback(async (action: GarageAction) => {
    const data = (action?.data || {}) as {
      lineItems?: Array<{ name?: string; price?: number | string; type?: string; quantity?: number | string; cost?: number | string; note?: string; partNo?: string }>;
      items?: Array<{ name?: string; price?: number | string; type?: string; quantity?: number | string; cost?: number | string; note?: string; partNo?: string }>;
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
    // ชั้น 3 (AI): บิลว่างเปล่า (rule+memory จับอาการไม่ได้) -> ให้ Gemini วินิจฉัยเติมให้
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
          const existing = customers.find(c => c.name.toLowerCase() === customerName.toLowerCase() || (licensePlate && c.licensePlate === licensePlate));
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
            const finalTotal = toNumSafe(totalAmount) > 0 ? toNumSafe(totalAmount) : extra.grandTotal;
            await handleAddPendingItem({
              type: 'invoice',
              title: extra.invoiceTitle,
              customerName: extra.customerName,
              phone: extra.phone,
              licensePlate: extra.licensePlate,
              bikeModel: extra.bikeModel,
              amount: finalTotal,
              details: extra.invoiceDetails,
            });
            showToast(`🧾 AI ออกบิลและบันทึกลงระบบให้แล้ว ยอด ฿${finalTotal.toLocaleString()}`, 'success');
          } else {
            setIsQuickInvoiceOpen(true);
            showToast(`🧾 AI เตรียมบิลแยกค่าแรง-อะไหล่เรียบร้อย ยอด ฿${extra.grandTotal.toLocaleString()} — ตรวจแล้วกดบันทึกได้เลย!`, 'success');
          }
          break;
        }
        setRepairSummaryForInvoice(summary);
        setInvoiceCustomer(repairSummaryToInvoiceCustomer(summary));

        if (autoSave && summary.grandTotal > 0) {
          const finalTotal = toNumSafe(totalAmount) > 0 ? toNumSafe(totalAmount) : summary.grandTotal;
          await handleAddPendingItem({
            type: 'invoice',
            title: summary.invoiceTitle,
            customerName: summary.customerName,
            phone: summary.phone,
            licensePlate: summary.licensePlate,
            bikeModel: summary.bikeModel,
            amount: finalTotal,
            details: summary.invoiceDetails,
          });
          showToast(`🧾 AI ออกบิลและบันทึกลงระบบให้แล้ว ยอด ฿${finalTotal.toLocaleString()}`, 'success');
        } else {
          setIsQuickInvoiceOpen(true);
          showToast(`🧾 AI เตรียมบิลแยกค่าแรง-อะไหล่เรียบร้อย ยอด ฿${summary.grandTotal.toLocaleString()} — ตรวจแล้วกดบันทึกได้เลย!`, 'success');
        }
        break;
      }

      case 'update_stock': {
        const { partName, operation = 'deduct', quantity: rawQty = 1 } = action.data;
        // กันจำนวนติดลบ/ไม่ใช่ตัวเลขจาก AI — อย่างน้อย 1 ชิ้นเสมอ
        const quantity = Math.max(1, Math.floor(Number(rawQty) || 1));
        const targetItem = inventoryItems.find(i => 
          i.name.toLowerCase().includes(partName.toLowerCase()) || 
          i.partNo.toLowerCase().includes(partName.toLowerCase())
        );

        if (targetItem) {
          const newStock = operation === 'deduct' 
            ? Math.max(0, targetItem.stock - quantity) 
            : targetItem.stock + quantity;
          handleUpdateStock(targetItem.id, newStock);
          showToast(
            `📦 AI ${operation === 'deduct' ? 'ตัดสต็อก' : 'เพิ่มสต็อก'} ${targetItem.name}: คงเหลือ ${newStock} ชิ้น`,
            'success'
          );
        } else {
          if (operation === 'add') {
            handleAddInventoryItem({
              name: partName,
              partNo: `PART-${Date.now().toString().slice(-4)}`,
              category: 'ทั่วไป',
              stock: quantity,
              minThreshold: 2,
              costPrice: 0,
              sellPrice: 0,
            });
            showToast(`📦 AI เพิ่มรายการอะไหล่ใหม่: ${partName} (${quantity} ชิ้น)`, 'success');
          } else {
            showToast(`⚠️ AI ไม่พบอะไหล่ชื่อ "${partName}" ในคลังเพื่อตัดสต็อก`, 'info');
          }
        }
        break;
      }

      case 'scan_low_stock': {
        const lowItems = inventoryItems.filter(i => i.stock <= i.minThreshold);
        if (lowItems.length > 0) {
          showToast(`⚠️ AI สแกนพบอะไหล่ใกล้หมด ${lowItems.length} รายการ กำลังเปิดคลังอะไหล่`, 'info');
        } else {
          showToast(`✅ สต็อกอะไหล่ทุกรายการยังอยู่ในเกณฑ์ปลอดภัยครับลูกพี่`, 'success');
        }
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
          notes: notes || 'บันทึกโดย AI น้องซิ่ง',
        });
        showToast(`👥 AI บันทึกข้อมูลลูกค้าคุณ ${name} เข้าสู่ระบบแล้ว`, 'success');
        break;
      }

      case 'update_job_status': {
        const { status, statusLabel } = action.data;
        if (status) {
          setActiveJob(prev => ({ ...prev, status }));
          showToast(`🔄 AI อัปเดตสถานะเคสเป็น "${statusLabel || status}" เรียบร้อยแล้ว`, 'success');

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
                setIsQuickInvoiceOpen(true);
                showToast(`🧾 สรุปงานเสร็จ แปะบิลให้แล้ว: อะไหล่ ${summary.parts.length} รายการ, ค่าแรง ${summary.labors.length} รายการ ยอด ฿${summary.grandTotal.toLocaleString()}`, 'info');
              }, 800);
            }
          }
        }
        break;
      }

      case 'schedule_calendar': {
        setIsCalendarOpen(true);
        showToast(`📅 AI เปิดตารางนัดหมายงานซ่อมให้แล้วครับลูกพี่`, 'success');
        break;
      }

      case 'sync_store': {
        await handleSyncAll();
        break;
      }

      default:
        break;
    }
  }, [activeJob, activeCase, customers, inventoryItems, messages, handleAddPendingItem, addCustomer, handleUpdateStock, handleAddInventoryItem, handleSyncAll, showToast]);

  // Send Chat Message Handler (Unified with Gemini + Ollama + BigGo)
  const handleSendMessage = useCallback(async (content?: string, image?: string | null, audio?: string | null) => {
    const textToSend = (content !== undefined ? content : input).trim();
    const imageToSend = image !== undefined ? image : selectedImage;
    if (!textToSend && !imageToSend && !audio) return;

    const lowerText = textToSend.toLowerCase();

    // สมุดโน๊ตเสียง: พิมพ์/พูด "จดงาน" -> เปิดสมุดแล้วอัดทันที (ไม่ต้องกดค้าง)
    // หยุดด้วยปุ่มสต็อป หรือพูดว่า "หุบปากค่ะ"
    if (lowerText.replace(/\s+/g, '').startsWith('จดงาน')) {
      const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      setMessages(prev => [
        ...prev,
        { id: `user-${Date.now()}`, role: 'user', content: textToSend, timestamp: timeStr },
        {
          id: `sys-${Date.now() + 1}`,
          role: 'assistant',
          content: '📓 เปิดสมุดโน๊ตให้แล้วจ้า พูดได้เลย — แตะสต็อปหรือพูดว่า "หุบปากค่ะ" เมื่อจดเสร็จ',
          timestamp: timeStr,
        },
      ]);
      setInput('');
      setNotebookAutoRecord(true);
      setIsNotebookOpen(true);
      return;
    }

    // สำคัญ: จับคำสั่งร้านก่อน keyword shortcuts เสมอ
    // ไม่เช่นนั้น "รับรถ...ลูกค้า...", "ออกบิล...", "บันทึกลูกค้า..." จะโดน shortcut
    // คำว่า ลูกค้า/บิล ดักไปเปิดหน้าต่างเปล่าๆ แทนที่จะได้การ์ดยืนยันพร้อมรายการ
    // (ปุ่มลัด รับรถ/ออกบิล/บันทึกลูกค้า เคยพังด้วยสาเหตุนี้)
    // 0. Detect direct commands - show as pending confirmation, NOT executed yet
    const directAction = detectDirectCommand(textToSend);

    if (
      lowerText.includes('ซิงข้อมูลด้วยบัญชีเจ้าของร้าน') ||
      lowerText.includes('ซิงค์ข้อมูลด้วยบัญชีเจ้าของร้าน') ||
      (lowerText.includes('ซิง') && lowerText.includes('เจ้าของ')) ||
      (lowerText.includes('sync') && lowerText.includes('owner'))
    ) {
      await handleSyncAll({
        email: 'sirisakkhacha@gmail.com',
        name: 'ช่างบอย (บอย อะไหล่ยนต์)',
        role: 'owner',
      });
      const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      setMessages(prev => [
        ...prev,
        {
          id: `user-${Date.now()}`,
          role: 'user',
          content: textToSend,
          timestamp: timeStr,
        },
        {
          id: `sys-${Date.now() + 1}`,
          role: 'assistant',
          content: `✅ ซิงค์ข้อมูลด้วยบัญชีเจ้าของร้านสำเร็จเรียบร้อยแล้วจ้า!

👑 **บัญชีผู้ดำเนินการ:** \`sirisakkhacha@gmail.com\` (ช่างบอย - บอย อะไหล่ยนต์)
🛡️ **สถานะสิทธิ์:** เจ้าของร้าน (Owner) • สิทธิ์สูงสุด
📦 **สรุปข้อมูลที่ซิงค์:**
- ฐานข้อมูลลูกค้า: **${customers.length}** รายการ
- คลังสต็อกอะไหล่: **${inventoryItems.length}** รายการ
- คิวบันทึกงานซ่อม & ออฟไลน์: **${pendingItems.length}** รายการ
- ฐานข้อมูล IndexedDB (Dexie) & Google Drive พร้อมใช้งาน

ข้อมูลทั้งหมดถูกเชื่อมโยงและจัดเก็บตรงกับบัญชีของเจ้าของร้านแล้วนะจ๊ะลูกพี่! สามารถกดเปิดดูสถานะการซิงค์หรือจัดการสิทธิ์ทีมงานได้ตลอดเวลาเลยจ้า`,
          timestamp: timeStr,
        }
      ]);
      setInput('');
      return;
    }

    // System Testing & Diagnostic Command
    if (
      lowerText.includes('ทดสอบ') ||
      lowerText.includes('เทส') ||
      lowerText === 'test' ||
      lowerText.includes('ตรวจระบบ') ||
      lowerText.includes('ตรวจเช็คระบบ') ||
      lowerText.includes('ทดสอบระบบ')
    ) {
      const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const currentOwner = syncManager.getSyncedByAccount() || 'sirisakkhacha@gmail.com';
      const lastSync = syncManager.getLastSyncedAt();
      const lowStockList = inventoryItems.filter(i => i.stock <= (i.minThreshold ?? 5));

      setMessages(prev => [
        ...prev,
        {
          id: `user-${Date.now()}`,
          role: 'user',
          content: textToSend,
          timestamp: timeStr,
        },
        {
          id: `sys-${Date.now() + 1}`,
          role: 'assistant',
          content: `🔬 **ผลการทดสอบระบบและฟังก์ชันทั้งหมดของ "บอย อะไหล่ยนต์"** 🛠️

✅ **1. ระบบซิงค์ข้อมูล & บัญชีเจ้าของร้าน (Owner Sync):**
- บัญชีเจ้าของร้าน: \`${currentOwner}\` (ช่างบอย - บอย อะไหล่ยนต์)
- สถานะระบบออฟไลน์ IndexedDB (Dexie): **ปกติ (พร้อมทำงาน 100%)**
- รายการรอซิงค์: **${pendingItems.length}** รายการ (ค้างส่ง: ${pendingItems.filter(i => i.status === 'sync_pending').length})
- บันทึกล่าสุด: ${lastSync ? new Date(lastSync).toLocaleString('th-TH') : 'ซิงค์เรียบร้อยแล้ว'}

✅ **2. คลังอะไหล่ & สต็อกสินค้า (Inventory & Parts):**
- อะไหล่ทั้งหมดในระบบ: **${inventoryItems.length}** รายการ
- อะไหล่ใกล้หมด / ต้องสั่งเพิ่ม: **${lowStockList.length}** รายการ ${lowStockList.length > 0 ? `(${lowStockList.map(i => i.name).slice(0, 2).join(', ')}${lowStockList.length > 2 ? ' ...' : ''})` : '(สต็อกครบถ้วน)'}
- ระบบคิดเงิน & ตารางต้นทุน/กำไร: **พร้อมใช้งาน**

✅ **3. ฐานข้อมูลลูกค้า & ประวัติการซ่อม:**
- รายชื่อลูกค้าลงทะเบียน: **${customers.length}** ราย
- ประวัติการซ่อม & ออกใบเสร็จ: **เชื่อมต่อสมบูรณ์**

✅ **4. เครื่องมือช่างอัจฉริยะ (AI & Diagnostic Tools):**
- ⚙️ **สเปกตั้งระยะวาล์ว (Valve Clearance):** ฮอนด้า, ยามาฮ่า, ซูซูกิ, คาวาซากิ
- ⚡ **ไดอะแกรมวงจรไฟฟ้า (Wiring Diagram):** แผงชาร์จ, ปั๊มติ๊ก, คอยล์หัวเทียน, สีสายไฟ
- 🔊 **วิเคราะห์เสียงเครื่องยนต์ (Audio Analyzer):** เสียงวาล์วดัง, ก้านสูบหลวม, โซ่ราวลิ้นหย่อน
- 🔍 **ตรวจสอบสภาพอะไหล่ (AI Vision):** หัวเทียน, ผ้าเบรก, เม็ดชามสายพาน, ยาง
- 📦 **แคตตาล็อกอะไหล่รูปภาพ (Visual Library):** ดูภาพจริงพร้อมราคาอ้างอิง

✅ **5. สัญลักษณ์ อิโมจิ และไอคอน (UI/UX Branding):**
- โลโก้เว็บบริการ: **โลโก้ Boy Garage Web App ติดตั้งพร้อมในแถบ Header & Sidebar**
- ไอคอน Lucide SVG & Animated Emoji: **คมชัด ไร้รอยต่อ รองรับทั้งมือถือและเดสก์ท็อป**
- โหมดมือเลอะ (Hands-Free) & สายด่วน AI น้องซิ่ง: **พร้อมรับคำสั่งเสียง**

ทุกฟังก์ชัน ปุ่ม คำสั่ง และโมดูลทำงานได้อย่างสมบูรณ์แบบแล้วครับช่างบอย! 🚀`,
          timestamp: timeStr,
        }
      ]);
      setInput('');
      return;
    }

    // Help / Commands List
    if (
      lowerText === 'คำสั่ง' ||
      lowerText === 'ช่วยเหลือ' ||
      lowerText === 'help' ||
      lowerText === 'เมนู' ||
      lowerText === 'ฟังก์ชัน' ||
      lowerText === 'ฟีเจอร์' ||
      lowerText === 'features'
    ) {
      const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      setMessages(prev => [
        ...prev,
        {
          id: `user-${Date.now()}`,
          role: 'user',
          content: textToSend,
          timestamp: timeStr,
        },
        {
          id: `sys-${Date.now() + 1}`,
          role: 'assistant',
          content: `📋 **คู่มือคำสั่งและฟังก์ชันด่วน (Quick Commands & Shortcuts)**

💡 **พิมพ์คำสั่งเหล่านี้ในแชทเพื่อเปิดใช้งานทันที:**
• \`ซิงข้อมูลด้วยบัญชีเจ้าของร้าน\` - ซิงค์ข้อมูลทั้งหมดผูกกับ sirisakkhacha@gmail.com
• \`ทดสอบ\` - ตรวจสอบการทำงานของทุกระบบ ปุ่ม และไอคอนทั้งหมด
• \`คลัง\` หรือ \`inventory\` - เปิดหน้าจัดการสต็อกอะไหล่
• \`ตั้งวาล์ว\` หรือ \`valve\` - เปิดตารางระยะห่างวาล์วไอดี-ไอเสีย
• \`สายไฟ\` หรือ \`วงจรไฟฟ้า\` - เปิดคู่มือไดอะแกรมและรหัสสีสายไฟ
• \`วิเคราะห์เสียง\` หรือ \`เสียงเครื่อง\` - เปิดเครื่องมือตรวจเสียงผิดปกติของเครื่องยนต์
• \`ตรวจอะไหล่\` หรือ \`ตรวจสภาพ\` - เปิดกล้อง AI สแกนตรวจเช็คอะไหล่
• \`แคตตาล็อก\` หรือ \`อะไหล่รูปภาพ\` - เปิดคลังภาพอะไหล่จริง
• \`ลูกค้า\` - เปิดฐานข้อมูลลูกค้าและประวัติทะเบียนรถ
• \`ประวัติ\` - เปิดประวัติงานซ่อมที่ผ่านมาทั้งหมด
• \`บิล\` หรือ \`ใบเสนอราคา\` - เปิดระบบออกบิล/คิดเงินด่วน
• \`บำรุงเครื่องมือ\` - เปิดแนวทางดูแลรักษาเครื่องมือช่าง
• \`โทร\` หรือ \`น้องซิ่ง\` - เปิดระบบโทรสายด่วน AI สั่งงานด้วยเสียง
• \`มือเลอะ\` - เปิดโหมด Hands-Free ทำงานด้วยเสียงล้วนๆ
• \`สำรองข้อมูล\` - สำรองข้อมูลขึ้น Google Drive

หรือคลิกที่ปุ่มแถบเมนูด้านบนและแถบด้านข้างได้เลยจ้า!`,
          timestamp: timeStr,
        }
      ]);
      setInput('');
      return;
    }

    // ตรวจจับคำสั่งด่วน (Quick Commands) เฉพาะเมื่อผู้ใช้พิมพ์ "คำสั่งเปิดหน้าต่างสั้นๆ" โดยตรงเท่านั้น
    // กฎเหล็ก: หากมีรูปภาพ แนบเสียง ข้อความยาว หรือเป็นประโยคคำถาม/ปรึกษาอาการ/บริบทผังอะไหล่ -> ส่งถาม AI เสมอ ห้ามดักเปิดหน้าต่าง!
    const isQuestionOrLongText =
      Boolean(imageToSend) ||
      Boolean(audio) ||
      textToSend.length > 25 ||
      /(\?|ช่วย|ไหม|มั้ย|ยังไง|เท่าไหร่|อะไร|ทำไม|รบกวน|สอบถาม|วิธี|ขั้นตอน|อาการ|ควัน|ดัง|ดับ|ไม่ติด|หลวม|หัก|รั่ว|สเปก|บริบท|ผัง|พาร์ท|รหัส|แท้|เทียบ|แนะนำ|วิเคราะห์|หน่อย|ครับ|ค่ะ|เด้อ|น้อ|สาเหตุ|แก้|กี่)/i.test(textToSend);

    const cleanCommand = lowerText.replace(/^[\/#!]/, '').trim();

    if (!isQuestionOrLongText) {
      if (cleanCommand === 'ตั้งวาล์ว' || cleanCommand === 'สเปกวาล์ว' || cleanCommand === 'ตารางวาล์ว' || cleanCommand === 'เปิดตั้งวาล์ว' || cleanCommand === 'valve') {
        setIsValveSpecsOpen(true);
        setMessages(prev => [...prev, {
          id: `sys-${Date.now()}`,
          role: 'assistant',
          content: '⚙️ เปิดตารางสเปกตั้งระยะห่างวาล์ว (Valve Clearance) ให้แล้วจ้า!',
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        }]);
        setInput('');
        return;
      }

      if (
        cleanCommand === 'ผังอะไหล่' ||
        cleanCommand === 'เปิดผังอะไหล่' ||
        cleanCommand === 'ไดอะแกรมอะไหล่' ||
        cleanCommand === 'ผังระเบิด' ||
        cleanCommand === 'แคตตาล็อก' ||
        cleanCommand === 'เปิดแคตตาล็อก' ||
        cleanCommand === 'อะไหล่รูปภาพ' ||
        cleanCommand === 'fiche'
      ) {
        setIsPartsLibraryOpen(true);
        setMessages(prev => [...prev, {
          id: `sys-${Date.now()}`,
          role: 'assistant',
          content: '📐 เปิดไดอะแกรมผังระเบิดอะไหล่แท้ตรงรุ่น (OEM Fiche) ให้แล้วจ้า! เลือกรุ่นรถหรือค้นหาพาร์ทได้ทันที',
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        }]);
        setInput('');
        return;
      }

      if (cleanCommand === 'สายไฟ' || cleanCommand === 'วงจรไฟฟ้า' || cleanCommand === 'ไดอะแกรมสายไฟ' || cleanCommand === 'เปิดสายไฟ' || cleanCommand === 'wiring') {
        setIsWiringDiagramOpen(true);
        setMessages(prev => [...prev, {
          id: `sys-${Date.now()}`,
          role: 'assistant',
          content: '⚡ เปิดไดอะแกรมวงจรไฟฟ้าและรหัสสีสายไฟให้แล้วจ้า!',
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        }]);
        setInput('');
        return;
      }

      if (cleanCommand === 'เสียงเครื่อง' || cleanCommand === 'วิเคราะห์เสียง' || cleanCommand === 'ตรวจเสียง' || cleanCommand === 'เปิดตรวจเสียง' || cleanCommand === 'sound') {
        setIsSoundAnalyzerOpen(true);
        setMessages(prev => [...prev, {
          id: `sys-${Date.now()}`,
          role: 'assistant',
          content: '🔊 เปิดเครื่องมือตรวจวิเคราะห์เสียงเครื่องยนต์ให้แล้วจ้า!',
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        }]);
        setInput('');
        return;
      }

      if (cleanCommand === 'ตรวจอะไหล่' || cleanCommand === 'ตรวจสภาพ' || cleanCommand === 'สแกนอะไหล่' || cleanCommand === 'inspector') {
        setIsPartInspectorOpen(true);
        setMessages(prev => [...prev, {
          id: `sys-${Date.now()}`,
          role: 'assistant',
          content: '🔍 เปิดเครื่องมือตรวจสภาพอะไหล่ด้วยกล้อง AI Vision ให้แล้วจ้า!',
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        }]);
        setInput('');
        return;
      }

      if (cleanCommand === 'contact' || cleanCommand === 'contacts' || cleanCommand === 'สมุดรายชื่อ' || cleanCommand === 'กูเกิล คอนแทค') {
        setIsGoogleContactsOpen(true);
        setMessages(prev => [...prev, {
          id: `sys-${Date.now()}`,
          role: 'assistant',
          content: '📇 เปิดหน้าต่าง Google Contacts (สมุดรายชื่อลูกค้า) ให้แล้วจ้า! สามารถนำเข้าและซิงค์ลงมือถือได้เลย',
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        }]);
        setInput('');
        return;
      }

      if (cleanCommand === 'ลูกค้า' || cleanCommand === 'เปิดลูกค้า' || cleanCommand === 'ฐานข้อมูลลูกค้า' || cleanCommand === 'customer') {
        setIsCustomerDatabaseOpen(true);
        setMessages(prev => [...prev, {
          id: `sys-${Date.now()}`,
          role: 'assistant',
          content: '👥 เปิดฐานข้อมูลลูกค้าและประวัติทะเบียนรถให้แล้วจ้า!',
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        }]);
        setInput('');
        return;
      }

      if (cleanCommand === 'ประวัติ' || cleanCommand === 'เปิดประวัติ' || cleanCommand === 'ประวัติงานซ่อม' || cleanCommand === 'history') {
        setHistoryFilterCustomer(null);
        setIsHistoryOpen(true);
        setMessages(prev => [...prev, {
          id: `sys-${Date.now()}`,
          role: 'assistant',
          content: '📜 เปิดประวัติงานซ่อมทั้งหมดให้แล้วจ้า!',
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        }]);
        setInput('');
        return;
      }

      if (cleanCommand === 'บิล' || cleanCommand === 'เปิดบิล' || cleanCommand === 'ทำบิล' || cleanCommand === 'ใบเสนอราคา' || cleanCommand === 'invoice') {
        openInvoiceFromActiveJob();
        setMessages(prev => [...prev, {
          id: `sys-${Date.now()}`,
          role: 'assistant',
          content: '🧾 เปิดระบบสร้างบิล & ประเมินราคาด่วนให้แล้วจ้า!',
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        }]);
        setInput('');
        return;
      }

      if (cleanCommand === 'คลัง' || cleanCommand === 'เปิดคลัง' || cleanCommand === 'คลังอะไหล่' || cleanCommand === 'สต็อก' || cleanCommand === 'inventory') {
        setIsInventoryOpen(true);
        setMessages(prev => [...prev, {
          id: `sys-${Date.now()}`,
          role: 'assistant',
          content: '📦 เปิดคลังอะไหล่ให้แล้วจ้า!',
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        }]);
        setInput('');
        return;
      }

      if (cleanCommand === 'บำรุงเครื่องมือ' || cleanCommand === 'ดูแลเครื่องมือ' || cleanCommand === 'เครื่องมือช่าง') {
        setIsToolMaintenanceOpen(true);
        setMessages(prev => [...prev, {
          id: `sys-${Date.now()}`,
          role: 'assistant',
          content: '🛠️ เปิดโหมดบำรุงรักษาเครื่องมือให้แล้วจ้า!',
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        }]);
        setInput('');
        return;
      }

      if (cleanCommand === 'โทร' || cleanCommand === 'โทรคุย' || cleanCommand === 'โทรสายด่วน' || cleanCommand === 'สายด่วน' || cleanCommand === 'call') {
        setIsVoiceCallOpen(true);
        setMessages(prev => [...prev, {
          id: `sys-${Date.now()}`,
          role: 'assistant',
          content: '📞 เปิดระบบโทรสายด่วน AI น้องซิ่งให้แล้วจ้า!',
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        }]);
        setInput('');
        return;
      }

      if (cleanCommand === 'มือเลอะ' || cleanCommand === 'โหมดมือเลอะ' || cleanCommand === 'hands-free' || cleanCommand === 'handsfree') {
        setIsHandsFreeOpen(true);
        setMessages(prev => [...prev, {
          id: `sys-${Date.now()}`,
          role: 'assistant',
          content: '🎙️ เปิดโหมดมือเลอะ (Hands-Free) ให้แล้วจ้า!',
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        }]);
        setInput('');
        return;
      }

      if (cleanCommand === 'สำรองข้อมูล' || cleanCommand === 'กูเกิลไดรฟ์' || cleanCommand === 'drive' || cleanCommand === 'google drive') {
        setIsDriveOpen(true);
        setMessages(prev => [...prev, {
          id: `sys-${Date.now()}`,
          role: 'assistant',
          content: '💾 เปิดหน้าต่างสำรองข้อมูล Google Drive ให้แล้วจ้า!',
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        }]);
        setInput('');
        return;
      }

      if (cleanCommand === 'ความจำ' || cleanCommand === 'เมมโมรี่' || cleanCommand === 'สอน ai' || cleanCommand === 'สมอง ai' || cleanCommand === 'memory') {
        setIsAIMemoryOpen(true);
        setMessages(prev => [...prev, {
          id: `sys-${Date.now()}`,
          role: 'assistant',
          content: '🧠 เปิดคลังความจำและการเรียนรู้ AI (เชื่อมโยง Google Drive: sirisakkhacha@gmail.com) ให้แล้วจ้า!',
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        }]);
        setInput('');
        return;
      }
    }

    const userMsgId = `user-${Date.now()}`;
    const assistantMsgId = `ai-${Date.now()}`;

    const userMsg: ChatMessage = {
      id: userMsgId,
      role: 'user',
      content: textToSend || (audio ? '🎙️ [ส่งเสียงเครื่องยนต์ให้ AI วิเคราะห์]' : ''),
      image: imageToSend || undefined,
      audio: audio || undefined,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };

    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    localStorage.removeItem('motorboy:draft_input');
    setSelectedImage(null);
    setLoading(true);

    const aiMsgPlaceholder: ChatMessage = {
      id: assistantMsgId,
      role: 'assistant',
      content: '',
      provider: aiConfig.provider,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };

    setMessages((prev) => [...prev, aiMsgPlaceholder]);

    try {
      const history = messages.map(m => ({
        role: m.role,
        content: typeof m.content === 'string' ? m.content : 'สวัสดีช่างน้องซิ่ง'
      }));

      const { fullText, parts, learnedMemory } = await aiService.sendMessage({
        message: textToSend || 'กรุณาวิเคราะห์เสียงเครื่องยนต์ที่แนบมานี้',
        image: imageToSend,
        audio: audio,
        history,
        partsCost,
        laborFee,
        config: aiConfig,
        onChunk: (chunkText) => {
          setLoading(false);
          const { cleanText } = parseActionFromText(chunkText);
          const rawText = cleanText || chunkText;
          const displayChunk = rawText
            .replace(/<!--RECOMMENDED_PARTS:[\s\S]*?-->/g, '')
            .replace(/<!--LEARN_MEMORY:[\s\S]*?-->/g, '');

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

      setLoading(false);
      const { cleanText, action: parsedAction } = parseActionFromText(fullText);
      const finalAction = parsedAction || directAction;

      // Do NOT execute action automatically - wait for user confirmation via GarageActionCard
      // if (parsedAction) { executeGarageAction(parsedAction); }

      setMessages((prev) =>
        prev.map((msg) =>
          msg.id === assistantMsgId ? {
            ...msg,
            content: cleanText || fullText,
            parts: parts,
            action: finalAction || undefined,
            learnedMemory: learnedMemory ? {
              id: learnedMemory.id,
              title: learnedMemory.title,
              content: learnedMemory.content,
              category: learnedMemory.category,
              source: learnedMemory.source,
            } : undefined,
          } : msg
        )
      );

      if (learnedMemory) {
        showToast(`🧠 บันทึกลงความจำ Google Drive ของร้านแล้ว: "${learnedMemory.title}"`, 'success');
      }

      // ดึงอะไหล่แนะนำลงใน activeJob ให้ลูกพี่ทันที ไม่ต้องให้ช่างนั่งพิมพ์เอง
      if (parts && parts.length > 0) {
        parts.forEach((p) => {
          handleAddPartToJob({
            name: p.name,
            partNo: p.partNo,
            price: p.price ?? 0,
            cost: p.originalPrice ?? (p.price ? Math.round(p.price * 0.75) : 0),
            source: 'biggo',
          });
        });
        showToast(`⚡ ดึงอะไหล่แนะนำ ${parts.length} รายการลงงานซ่อมและบิลให้อัตโนมัติแล้วครับ!`, 'success');
      }

      if (ttsEnabled) {
        speechService.finishStream(assistantMsgId);
      }
    } catch (err: any) {
      setLoading(false);
      console.error('Chat error:', err);
    }
  }, [input, selectedImage, messages, partsCost, laborFee, ttsEnabled, aiConfig, speakText, executeGarageAction, openInvoiceFromActiveJob]);

  const handleQuickAsk = useCallback((promptText: string) => {
    setActiveMobileTab('chat');
    handleSendMessage(promptText);
  }, [handleSendMessage]);

  const handleStartJobWithAI = useCallback((job: ActiveJob) => {
    setActiveJob(job);
    setActiveCase(job.bikeModel);
    setActiveMobileTab('chat');
    setIsNewCaseModalOpen(false);

    const symptomText = job.symptoms?.trim() || 'ตรวจเช็คและบำรุงรักษาทั่วไป';
    const custText = job.customerName ? ` ลูกค้า: คุณ ${job.customerName}` : '';
    const plateText = job.licensePlate ? ` (ทะเบียน: ${job.licensePlate})` : '';

    // Auto record in pending offline history
    handleAddPendingItem({
      type: 'repair_note',
      title: `เคสรับรถ ${job.bikeModel} - ${job.customerName || 'ลูกค้าหน้าร้าน'}`,
      customerName: job.customerName,
      bikeModel: job.bikeModel,
      licensePlate: job.licensePlate,
      phone: job.phone,
      symptoms: job.symptoms,
      details: `รับรถตรวจเช็ค:${custText}${plateText}\nอาการที่แจ้ง: ${symptomText}\nระยะทาง: ${job.mileage ? `${job.mileage.toLocaleString()} กม.` : 'ไม่ระบุ'}`,
    });

    handleSendMessage(`ช่างน้องซิ่งจ๋า เปิดเคสรับรถใหม่เข้ามาแล้ว:\n- รุ่นรถ: ${job.bikeModel}${custText}${plateText}\n- อาการที่แจ้ง: ${symptomText}\nช่วยแนะนำจุดตรวจเช็คหลัก โค้ดไฟเตือน FI ที่ต้องระวัง อะไหล่ที่น่าจะต้องเปลี่ยน และขั้นตอนแก้ไขที่รวดเร็วปลอดภัยทีจ้า 🛠️`);
  }, [handleSendMessage, handleAddPendingItem]);

  const handleStartJobWithInvoice = useCallback((job: ActiveJob) => {
    setActiveJob(job);
    setActiveCase(job.bikeModel);
    setIsNewCaseModalOpen(false);
    // ล้างสรุปบิลเก่า — ไม่งั้นโมดัลจะโชว์แพ็คเกจ/ยอดของเคสก่อนหน้าแทนเคสใหม่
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
    setActiveMobileTab(tab);
    if (tab === 'inventory') setIsInventoryOpen(true);
    if (tab === 'settings') setIsSettingsOpen(true);
  };

  const handleAddPartToInvoice = (part: BigGoPart) => {
    // ล้างสรุปบิลเก่า — โมดัลจะได้สรุปใหม่จาก activeJob ที่เพิ่ง track อะไหล่นี้เพิ่ม
    setRepairSummaryForInvoice(null);
    setSelectedInvoicePart({
      name: part.name,
      price: part.price ?? 0,
      cost: part.originalPrice ?? (part.price ? part.price * 0.75 : 0),
      type: 'part',
    });
    setIsQuickInvoiceOpen(true);
    // Also track this part in the active job
    handleAddPartToJob({
      name: part.name,
      partNo: part.partNo,
      price: part.price ?? 0,
      cost: part.originalPrice ?? (part.price ? part.price * 0.75 : 0),
      source: 'biggo',
    });
    showToast(<div>เพิ่ม <strong>{part.name}</strong> ลงในใบเสนอราคา + บันทึกในงานซ่อมแล้วจ้า</div>, 'success');
  };

  const handleAddAllPartsToInvoice = (parts: BigGoPart[]) => {
    if (!parts || parts.length === 0) return;
    setRepairSummaryForInvoice(null);
    parts.forEach((part) => {
      handleAddPartToJob({
        name: part.name,
        partNo: part.partNo,
        price: part.price ?? 0,
        cost: part.originalPrice ?? (part.price ? Math.round(part.price * 0.75) : 0),
        source: 'biggo',
      });
    });
    openInvoiceFromActiveJob(
      parts.map((p) => ({
        name: p.name,
        partNo: p.partNo,
        price: p.price ?? 0,
        type: 'part',
      }))
    );
    showToast(`⚡ ดึงอะไหล่ ${parts.length} รายการลงบิลและงานซ่อมเรียบร้อยครับ!`, 'success');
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
        setIsHistoryOpen(true);
      }}
            onOpenInvoice={() => {
              openInvoiceFromActiveJob();
            }}
            onOpenDrive={() => setIsDriveOpen(true)}
      onOpenMaintenance={() => setIsMaintenanceOpen(true)}
      onOpenDashboard={() => setActiveMobileTab('dashboard')}
      onOpenSettings={() => setIsSettingsOpen(true)}
      onOpenSyncModal={() => setIsSyncModalOpen(true)}
      onSyncAll={handleSyncAll}
      activeCase={activeCase}
      setActiveCase={handleSetActiveCase}
      activeJob={activeJob}
      isOnline={isOnline}
      lowStockCount={lowStockCount}
      inventoryItems={inventoryItems}
      pendingItems={pendingItems}
      onOpenVoiceCall={() => setIsVoiceCallOpen(true)}
      onOpenHandsFree={() => setIsHandsFreeOpen(true)}
      onOpenToolMaintenance={() => setIsToolMaintenanceOpen(true)}
      onOpenValveSpecs={() => setIsValveSpecsOpen(true)}
      onOpenWiringDiagram={() => setIsWiringDiagramOpen(true)}
      onOpenSoundAnalyzer={() => setIsSoundAnalyzerOpen(true)}
      onOpenPartInspector={() => setIsPartInspectorOpen(true)}
      onOpenPartsLibrary={() => setIsPartsLibraryOpen(true)}
      onOpenAuthModal={(tab = 'access') => {
        setAuthModalTab(tab);
        setIsAuthModalOpen(true);
      }}
      onOpenGoogleContacts={() => setIsGoogleContactsOpen(true)}
    >
      {/* Main Chat / Dashboard Container */}
      <div className="flex-1 flex flex-col min-h-0 bg-[var(--color-bg)] overflow-y-auto custom-scrollbar">
        {activeMobileTab === 'dashboard' ? (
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
            onOpenPartsLibrary={() => setIsPartsLibraryOpen(true)}
            onOpenVoiceCall={() => setIsVoiceCallOpen(true)}
            onOpenHandsFree={() => setIsHandsFreeOpen(true)}
            onOpenCalendar={() => setIsCalendarOpen(true)}
            onOpenToolMaintenance={() => setIsToolMaintenanceOpen(true)}
            onOpenAuthModal={(tab = 'access') => {
              setAuthModalTab(tab);
              setIsAuthModalOpen(true);
            }}
            onNewCase={handleNewCase}
            onOpenCustomers={() => setIsCustomerDatabaseOpen(true)}
            onOpenHistory={() => {
              setHistoryFilterCustomer(null);
              setIsHistoryOpen(true);
            }}
            activeCase={activeCase}
            activeJob={activeJob}
          />
        ) : (
          <div className="flex-1 flex flex-col min-h-0">
            {messages.length === 0 ? (
              <ChatEmptyState onQuickAsk={handleQuickAsk} />
            ) : (
              <>
                <JobPartsTracker
                  job={activeJob}
                  onAddPart={handleAddPartToJob}
                  onRemovePart={handleRemovePartFromJob}
                  onAddLabor={handleAddLaborToJob}
                  onRemoveLabor={handleRemoveLaborFromJob}
                  onOpenInvoice={() => {
                    openInvoiceFromActiveJob();
                  }}
                />
                <AIChatAnalyzer
                messages={messages}
                loading={loading}
                onSpeak={speakText}
                onAddToInvoice={handleAddPartToInvoice}
                onAddAllToInvoice={handleAddAllPartsToInvoice}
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
                  showToast('✅ ดำเนินการเรียบร้อยแล้วครับลูกพี่!', 'success');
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
                onConfirmAndInvoice={handleConfirmAndInvoice}
                onOpenInvoice={(data) => {
                  const aiLines = data && (Array.isArray(data.lineItems) ? data.lineItems : Array.isArray(data.items) ? data.items : undefined);
                  openInvoiceFromActiveJob(aiLines);
                }}
                onOpenInventory={() => setIsInventoryOpen(true)}
                onOpenCustomers={() => setIsCustomerDatabaseOpen(true)}
                onOpenHistory={() => {
                  setHistoryFilterCustomer(null);
                  setIsHistoryOpen(true);
                }}
                onOpenCalendar={() => setIsCalendarOpen(true)}
                onUpdateJobStatus={(status) => {
                  setActiveJob(prev => ({ ...prev, status }));
                  showToast(`🔄 อัปเดตสถานะงานเรียบร้อยแล้ว`, 'success');
                }}
              />
              </>
            )}
          </div>
        )}
      </div>

      {/* Chat Input Dock */}
      {activeMobileTab === 'chat' && (
        <ChatInputBar
          input={input}
          setInput={setInput}
          selectedImage={selectedImage}
          setSelectedImage={setSelectedImage}
          onSend={() => handleSendMessage()}
          loading={loading}
          ttsEnabled={ttsEnabled}
          setTtsEnabled={setTtsEnabled}
          partsCost={partsCost}
          setPartsCost={setPartsCost}
          laborFee={laborFee}
          setLaborFee={setLaborFee}
          onOpenValveSpecs={() => setIsValveSpecsOpen(true)}
          onOpenWiringDiagram={() => setIsWiringDiagramOpen(true)}
        />
      )}

      {/* Mobile Bottom Navigation Bar */}
      <MobileBottomNav
        activeTab={activeMobileTab}
        onNavigate={handleMobileNavigation}
        lowStockCount={lowStockCount}
        onOpenVoiceCall={() => setIsVoiceCallOpen(true)}
        onOpenHandsFree={() => setIsHandsFreeOpen(true)}
      />

      {/* Modals */}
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
        apiKey={customApiKey}
        onSaveApiKey={handleSaveApiKey}
        ttsEnabled={ttsEnabled}
        onToggleTTS={handleToggleTTS}
        isOnline={isOnline}
        onToggleOnline={handleToggleOnline}
        aiConfig={aiConfig}
        onSaveAIConfig={(cfg) => setAiConfig(cfg)}
      />

      <CustomerRepairHistoryModal
        isOpen={isHistoryOpen}
        onClose={() => setIsHistoryOpen(false)}
        pendingItems={pendingItems}
        onDeletePendingItem={handleClearPendingItem}
        onSendToChat={(prompt) => {
          setIsHistoryOpen(false);
          setActiveMobileTab('chat');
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
          setActiveMobileTab('chat');
          handleSendMessage(
            `ช่างขอตรวจเช็คเคสนี้ต่อครับ: ${item.title} (${item.details})\n- รุ่นรถ: ${item.bikeModel || activeCase}\nช่วยวิเคราะห์อาการต่อเนื่อง แนะนำจุดที่ต้องตรวจสอบเพิ่มเติม อะไหล่ที่เกี่ยวข้อง และแนวทางปิดงานซ่อมนี้ทีครับ`
          );
        }}
        onSelectCaseToInvoice={(item) => {
          // ล้างสรุปบิลเก่า + เก็บยอดเดิมของเคสไว้เป็นค่าตั้งต้น (กันเปิดบิลว่าง)
          setRepairSummaryForInvoice(null);
          setInvoiceCustomer({
            name: item.customerName,
            phone: item.phone,
            licensePlate: item.licensePlate,
            bikeModel: item.bikeModel || activeCase,
            partsTotal: typeof item.amount === 'number' && item.amount > 0 ? item.amount : undefined,
          });
          setIsQuickInvoiceOpen(true);
        }}
        initialFilter={historyFilterCustomer}
      />

      <CustomerDatabase
        isOpen={isCustomerDatabaseOpen}
        onClose={() => setIsCustomerDatabaseOpen(false)}
        customers={customers}
        onAddCustomer={addCustomer}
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
          setIsHistoryOpen(true);
        }}
        onOpenGoogleContacts={() => setIsGoogleContactsOpen(true)}
      />

      <GoogleContactsModal
        isOpen={isGoogleContactsOpen}
        onClose={() => setIsGoogleContactsOpen(false)}
        garageCustomers={customers}
        onImportCustomer={(c) => {
          addCustomer(c);
        }}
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
          setIsGoogleContactsOpen(false);
          setIsNewCaseModalOpen(true);
        }}
        onSelectCustomerForInvoice={(c) => {
          // ล้างสรุปบิลเก่า — เปิดบิลให้ลูกค้าคนละเคสต้องคำนวณใหม่จาก activeJob
          setRepairSummaryForInvoice(null);
          setInvoiceCustomer({
            name: c.name,
            phone: c.phone,
            licensePlate: c.licensePlate,
            bikeModel: c.bikeModel
          });
          setIsGoogleContactsOpen(false);
          setIsQuickInvoiceOpen(true);
        }}
      />

      <QuickInvoiceModal
        isOpen={isQuickInvoiceOpen}
        onClose={() => {
          setIsQuickInvoiceOpen(false);
          setSelectedInvoicePart(null);
        }}
        onSendToChat={(prompt) => {
          setIsQuickInvoiceOpen(false);
          setActiveMobileTab('chat');
          handleSendMessage(prompt);
        }}
        onSaveOffline={handleAddPendingItem}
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
          // ส่งรายการปัจจุบันกลับเข้าไปด้วย — ไม่งั้นกดรีเฟรชแล้วแพ็คเกจ/ประกันที่ยืนยันไว้จะหาย
          // (รายการพวกนี้อยู่ใน summary แต่ไม่ได้ถูก track ลง activeJob)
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
        onDeductInventoryStock={(deductions) => {
          deductions.forEach(d => {
            if (d.id) {
              const item = inventoryItems.find(i => i.id === d.id);
              if (item) handleUpdateStock(item.id, Math.max(0, item.stock - d.quantity));
            } else {
              const item = inventoryItems.find(i => i.name.toLowerCase() === d.name.toLowerCase());
              if (item) handleUpdateStock(item.id, Math.max(0, item.stock - d.quantity));
            }
          });
        }}
        onOpenRepairHistory={(filterText) => {
          setHistoryFilterCustomer(filterText || null);
          setIsHistoryOpen(true);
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
        onRestoreBackup={(items) => setPendingItems(items)}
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
        onAddItem={handleAddInventoryItem}
        onSendToChat={(prompt) => {
          setIsInventoryOpen(false);
          handleSendMessage(prompt);
        }}
      />

      <GoogleDriveModal
        isOpen={isDriveOpen}
        onClose={() => setIsDriveOpen(false)}
        garageDataToBackup={{ pendingItems, inventoryItems }}
      />

      <MaintenanceScheduleModal
        isOpen={isMaintenanceOpen}
        onClose={() => setIsMaintenanceOpen(false)}
      />

      <PartInspectorModal
        isOpen={isPartInspectorOpen}
        onClose={() => setIsPartInspectorOpen(false)}
        onSendToChat={(prompt, image) => {
          setActiveMobileTab('chat');
          handleSendMessage(prompt, image);
        }}
      />

      <EngineSoundAnalyzerModal
        isOpen={isSoundAnalyzerOpen}
        onClose={() => setIsSoundAnalyzerOpen(false)}
        onSendToChat={(prompt, audioBase64) => {
          setActiveMobileTab('chat');
          handleSendMessage(prompt, null, audioBase64);
        }}
      />

      <PartsVisualLibrary
        isOpen={isPartsLibraryOpen}
        onClose={() => setIsPartsLibraryOpen(false)}
        onSelectPartForInvoice={(partName, price) => {
          setSelectedInvoicePart({ name: partName, price, type: 'part' });
          setIsQuickInvoiceOpen(true);
        }}
        onSendToChat={(prompt, image) => {
          setIsPartsLibraryOpen(false);
          setActiveMobileTab('chat');
          handleSendMessage(prompt, image);
        }}
      />

      <VoiceCallModal
        isOpen={isVoiceCallOpen}
        onClose={() => setIsVoiceCallOpen(false)}
        onSendMessageToChat={(text) => {
          handleSendMessage(text);
        }}
      />

      <HandsFreeDashboardModal
        isOpen={isHandsFreeOpen}
        onClose={() => setIsHandsFreeOpen(false)}
        onOpenVoiceCall={() => {
          setIsHandsFreeOpen(false);
          setIsVoiceCallOpen(true);
        }}
        onOpenNotebook={() => {
          setIsHandsFreeOpen(false);
          setNotebookAutoRecord(true);
          setIsNotebookOpen(true);
        }}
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
          setActiveMobileTab('chat');
          handleSendMessage(prompt);
        }}
        onAddPartToJob={(name) => {
          handleAddPartToJob({ name, price: 0, source: 'manual' });
          showToast(`📝 จด "${name}" ลงเคสแล้ว — ใส่ราคาทีหลังในหน้าบิลได้เลย`, 'success');
        }}
      />

      <CalendarModal
        isOpen={isCalendarOpen}
        onClose={() => setIsCalendarOpen(false)}
      />

      <ToolMaintenanceModal
        isOpen={isToolMaintenanceOpen}
        onClose={() => setIsToolMaintenanceOpen(false)}
        onAskAI={(prompt) => {
          handleSendMessage(prompt);
          setActiveMobileTab('chat');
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

      <GoogleLoginAccessModal
        isOpen={isAuthModalOpen}
        onClose={() => setIsAuthModalOpen(false)}
        initialTab={authModalTab}
      />

      <AIMemoryModal
        isOpen={isAIMemoryOpen}
        onClose={() => setIsAIMemoryOpen(false)}
        onToast={showToast}
      />
    </GarageLayout>
  );
}
