import React, { useState, useEffect, useRef } from 'react';
import {
  Brain,
  Sparkles,
  Cloud,
  CheckCircle2,
  Plus,
  Trash2,
  Search,
  RefreshCw,
  X,
  BookOpen,
  Wrench,
  User,
  DollarSign,
  Lightbulb,
  ShieldCheck,
  Award,
  Pencil,
  HardDrive,
  Download,
  Upload,
  Link2,
  Layers,
  Tag,
} from 'lucide-react';
import { aiMemoryService, AIMemoryItem, MemoryCategory } from '../services/aiMemoryService';
import type { AdapterSyncResult, CloudStorageProviderId } from '../services/memoryAdapters';

interface AIMemoryModalProps {
  isOpen: boolean;
  onClose: () => void;
  onToast?: (message: string, type: 'success' | 'info' | 'error') => void;
}

const CATEGORY_CONFIG: Record<
  MemoryCategory,
  { label: string; icon: React.ReactNode; color: string; border: string; bg: string }
> = {
  repair_style: {
    label: 'สไตล์งานช่างบอย',
    icon: <Award className="w-3.5 h-3.5 text-orange-400" />,
    color: 'text-orange-300',
    border: 'border-orange-500/30',
    bg: 'bg-orange-500/10',
  },
  shop_rule: {
    label: 'กฎ & นโยบายร้าน',
    icon: <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />,
    color: 'text-emerald-300',
    border: 'border-emerald-500/30',
    bg: 'bg-emerald-500/10',
  },
  learned_solution: {
    label: 'วิธีซ่อม & สเปกที่แก้จบ',
    icon: <Wrench className="w-3.5 h-3.5 text-amber-400" />,
    color: 'text-amber-300',
    border: 'border-amber-500/30',
    bg: 'bg-amber-500/10',
  },
  customer_bike: {
    label: 'สเปกรถลูกค้าประจำ',
    icon: <User className="w-3.5 h-3.5 text-sky-400" />,
    color: 'text-sky-300',
    border: 'border-sky-500/30',
    bg: 'bg-sky-500/10',
  },
  part_pricing: {
    label: 'ราคา & ค่าแรงร้าน',
    icon: <DollarSign className="w-3.5 h-3.5 text-rose-400" />,
    color: 'text-rose-300',
    border: 'border-rose-500/30',
    bg: 'bg-rose-500/10',
  },
  technician_tip: {
    label: 'ทริคช่าง & ข้อควรระวัง',
    icon: <Lightbulb className="w-3.5 h-3.5 text-purple-400" />,
    color: 'text-purple-300',
    border: 'border-purple-500/30',
    bg: 'bg-purple-500/10',
  },
};

const ADAPTER_STATUS_STYLE: Record<
  'active' | 'ready' | 'configurable' | 'planned_adapter',
  { label: string; className: string }
> = {
  active: {
    label: 'ใช้งานหลัก',
    className: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  },
  ready: {
    label: 'พร้อมเชื่อมต่อ',
    className: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  },
  configurable: {
    label: 'ตั้งค่า URL ได้',
    className: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  },
  planned_adapter: {
    label: 'ยังไม่พร้อมใช้',
    className: 'bg-slate-500/15 text-slate-300 border-slate-500/30',
  },
};

export const AIMemoryModal: React.FC<AIMemoryModalProps> = ({ isOpen, onClose, onToast }) => {
  const [activeTab, setActiveTab] = useState<'map' | 'adapters'>('map');
  const [memories, setMemories] = useState<AIMemoryItem[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [isSyncing, setIsSyncing] = useState(false);
  const [isTeachingOpen, setIsTeachingOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Create / Edit Form State
  const [newTitle, setNewTitle] = useState('');
  const [newContent, setNewContent] = useState('');
  const [newCategory, setNewCategory] = useState<MemoryCategory>('repair_style');
  const [newBikeModel, setNewBikeModel] = useState('');
  const [newCustomerName, setNewCustomerName] = useState('');
  const [newTags, setNewTags] = useState('');
  const [newStyleSignature, setNewStyleSignature] = useState('');

  // Cloud Adapter State
  const [activeCloudProvider, setActiveCloudProvider] = useState<CloudStorageProviderId>(() =>
    aiMemoryService.getActiveCloudProvider()
  );
  const [webhookUrl, setWebhookUrl] = useState<string>(() => aiMemoryService.getCustomWebhookUrl());
  const [adapterResults, setAdapterResults] = useState<AdapterSyncResult[]>([]);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const lastSync = aiMemoryService.getLastSyncedAt();
  const levelInfo = aiMemoryService.getLearningLevel();
  const categoryCounts = aiMemoryService.getCategoryCounts();
  const adapters = aiMemoryService.getAdaptersStatus();

  const refreshMemories = () => {
    setMemories(aiMemoryService.getMemories());
  };

  useEffect(() => {
    if (isOpen) {
      refreshMemories();
      setActiveCloudProvider(aiMemoryService.getActiveCloudProvider());
      setWebhookUrl(aiMemoryService.getCustomWebhookUrl());
    }
  }, [isOpen]);

  useEffect(() => {
    const unsubscribe = aiMemoryService.subscribe(() => {
      refreshMemories();
    });
    return unsubscribe;
  }, []);

  if (!isOpen) return null;

  const resetForm = () => {
    setEditingId(null);
    setNewTitle('');
    setNewContent('');
    setNewCategory('repair_style');
    setNewBikeModel('');
    setNewCustomerName('');
    setNewTags('');
    setNewStyleSignature('');
    setIsTeachingOpen(false);
  };

  const startEditMemory = (item: AIMemoryItem) => {
    setEditingId(item.id);
    setNewCategory(item.category);
    setNewTitle(item.title);
    setNewContent(item.content);
    setNewBikeModel(item.bikeModel || '');
    setNewCustomerName(item.customerName || '');
    setNewTags((item.tags || []).join(', '));
    setNewStyleSignature(item.styleSignature || '');
    setIsTeachingOpen(true);
    setActiveTab('map');
  };

  const handleSyncWithAdapters = async (explicitProviders?: CloudStorageProviderId[]) => {
    setIsSyncing(true);
    try {
      const targets: CloudStorageProviderId[] = explicitProviders || [
        'local_dexie',
        activeCloudProvider,
      ];
      const remoteRequested = targets.some((providerId) => providerId !== 'local_dexie');
      const res = await aiMemoryService.syncWithAdapters(targets);
      setAdapterResults(res.results);
      refreshMemories();
      const remoteSucceeded = res.results.some((r) => r.providerId !== 'local_dexie' && r.success);
      const localSaved = res.results.some((r) => r.providerId === 'local_dexie' && r.success);
      if (remoteSucceeded && localSaved) {
        onToast?.(`✅ สำรองความจำ ${res.totalCount} รายการไปยังปลายทางแล้ว`, 'success');
      } else if (remoteSucceeded) {
        onToast?.('ส่งสำเนาไปปลายทางแล้ว แต่บันทึกในเครื่องไม่สำเร็จ', 'info');
      } else if (localSaved && remoteRequested) {
        onToast?.('บันทึกในเครื่องแล้ว แต่ส่งสำเนาไปปลายทางไม่สำเร็จ — ตรวจการตั้งค่า', 'info');
      } else if (localSaved) {
        onToast?.('บันทึกความจำในเครื่องแล้ว', 'success');
      } else {
        onToast?.('ไม่สามารถบันทึกหรือสำรองข้อมูลได้ โปรดลองใหม่อีกครั้ง', 'error');
      }
    } catch {
      onToast?.('ไม่สามารถบันทึกหรือสำรองข้อมูลได้ โปรดลองใหม่อีกครั้ง', 'error');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleSaveMemory = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newContent.trim()) {
      onToast?.('กรุณากรอกหัวข้อและเนื้อหาความจำที่ต้องการสอน AI', 'info');
      return;
    }

    const parsedTags = newTags
      .split(',')
      .map((t) => t.trim())
      .filter((t) => t.length > 0)
      .slice(0, 6);

    if (editingId) {
      aiMemoryService.updateMemory(editingId, {
        category: newCategory,
        title: newTitle.trim(),
        content: newContent.trim(),
        bikeModel: newBikeModel.trim() || undefined,
        customerName: newCustomerName.trim() || undefined,
        tags: parsedTags.length > 0 ? parsedTags : undefined,
        styleSignature:
          newCategory === 'repair_style' ? newStyleSignature.trim() || undefined : undefined,
      });
      onToast?.('✏️ อัปเดตความจำแล้ว', 'success');
    } else {
      aiMemoryService.addMemory({
        category: newCategory,
        title: newTitle.trim(),
        content: newContent.trim(),
        bikeModel: newBikeModel.trim() || undefined,
        customerName: newCustomerName.trim() || undefined,
        tags: parsedTags.length > 0 ? parsedTags : undefined,
        styleSignature:
          newCategory === 'repair_style' ? newStyleSignature.trim() || undefined : undefined,
        source: 'owner_taught',
      });
      onToast?.('🧠 จัดหมวดหมู่และบันทึกความจำแล้ว', 'success');
    }

    resetForm();
    refreshMemories();
  };

  const handleDelete = (id: string) => {
    aiMemoryService.deleteMemory(id);
    setConfirmDeleteId(null);
    if (editingId === id) resetForm();
    refreshMemories();
    onToast?.('ลบความจำดังกล่าวเรียบร้อยแล้ว', 'info');
  };

  const handleChangeCloudProvider = (providerId: CloudStorageProviderId) => {
    setActiveCloudProvider(providerId);
    aiMemoryService.setActiveCloudProvider(providerId);
    onToast?.(
      providerId === 'local_dexie' ? 'ตั้งค่าให้เก็บข้อมูลในเครื่องเท่านั้นแล้ว' : 'เลือกปลายทางสำรองแล้ว',
      'success'
    );
  };

  const handleSaveWebhook = () => {
    const trimmed = webhookUrl.trim();
    if (trimmed && !/^https?:\/\//i.test(trimmed)) {
      onToast?.('กรุณาระบุ URL ที่ขึ้นต้นด้วย http:// หรือ https://', 'error');
      return;
    }
    aiMemoryService.setCustomWebhookUrl(trimmed);
    onToast?.(
      trimmed ? 'บันทึก URL สำรองแล้ว' : 'ล้าง URL สำรองแล้ว',
      'success'
    );
  };

  const handleExportJson = () => {
    const json = aiMemoryService.exportBundleJson();
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const dateStr = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `motorboy_ai_memory_map_${dateStr}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onToast?.('ส่งออกไฟล์สำรอง JSON แล้ว', 'success');
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const result = aiMemoryService.importBundleJson(text);
      refreshMemories();
      onToast?.(
        `นำเข้าสำเร็จ: เพิ่มใหม่ ${result.added} | อัปเดต ${result.updated} (รวม ${result.total} รายการ)`,
        'success'
      );
    } catch (err: any) {
      onToast?.(err?.message || 'ไฟล์ JSON ไม่ถูกต้อง', 'error');
    } finally {
      e.target.value = '';
    }
  };

  const filteredMemories = memories.filter((item) => {
    const matchesCat = selectedCategory === 'all' || item.category === selectedCategory;
    const q = searchQuery.toLowerCase().trim();
    if (!q) return matchesCat;
    const matchText =
      item.title.toLowerCase().includes(q) ||
      item.content.toLowerCase().includes(q) ||
      (item.bikeModel && item.bikeModel.toLowerCase().includes(q)) ||
      (item.customerName && item.customerName.toLowerCase().includes(q)) ||
      (item.styleSignature && item.styleSignature.toLowerCase().includes(q)) ||
      (item.tags && item.tags.some((t) => t.toLowerCase().includes(q)));
    return matchesCat && matchText;
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-xs animate-in fade-in duration-200"
      id="ai-memory-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ai-memory-title"
    >
      <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-2xl w-full max-w-3xl max-h-[92dvh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-[var(--color-border)] bg-gradient-to-r from-amber-950/30 via-[var(--color-surface)] to-purple-950/30 flex items-center justify-between shrink-0 gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/35 flex items-center justify-center text-amber-300 shrink-0">
              <Brain className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 id="ai-memory-title" className="text-base sm:text-lg font-black text-amber-100 tracking-tight truncate">
                  ความจำ AI ของร้าน
                </h2>
                <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[10px] font-bold flex items-center gap-1 shrink-0">
                  <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                  <span>ข้อมูลหลักอยู่ในเครื่อง</span>
                </span>
              </div>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--color-text-secondary)] hover:text-white hover:bg-[var(--color-surface-2)] transition cursor-pointer shrink-0"
            aria-label="ปิดหน้าต่าง"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Status Bar + Category Distribution */}
        <div className="px-4 py-3 bg-[var(--color-surface-2)]/60 border-b border-[var(--color-border)] space-y-2.5 shrink-0">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {/* Level */}
            <div className="p-2.5 rounded-xl bg-[var(--color-surface)] border border-[var(--color-border)] flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-300 flex items-center justify-center font-black text-xs tabular-nums shrink-0">
                Lv.{levelInfo.level}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[10px] text-[var(--color-text-secondary)] font-semibold uppercase">
                  ระดับคลังความจำ
                </div>
                <div className="text-xs font-bold text-amber-200 truncate">{levelInfo.label}</div>
                <div className="w-full bg-[var(--color-surface-2)] h-1.5 rounded-full overflow-hidden mt-1">
                  <div
                    className="bg-amber-400 h-full rounded-full transition-all duration-500"
                    style={{ width: `${levelInfo.progress}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Total Local Memory */}
            <div className="p-2.5 rounded-xl bg-[var(--color-surface)] border border-[var(--color-border)] flex items-center justify-between">
              <div>
                <div className="text-[10px] text-[var(--color-text-secondary)] font-semibold uppercase">
                  ความจำที่บันทึก
                </div>
                <div className="text-lg font-black text-amber-200 tabular-nums">
                  {memories.length}{' '}
                  <span className="text-xs font-normal text-[var(--color-text-secondary)]">รายการ</span>
                </div>
              </div>
              <div className="w-8 h-8 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-300 flex items-center justify-center">
                <BookOpen className="w-4 h-4" />
              </div>
            </div>

            {/* Adapter Sync Trigger */}
            <div className="p-2.5 rounded-xl bg-[var(--color-surface)] border border-[var(--color-border)] flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[10px] text-[var(--color-text-secondary)] font-semibold uppercase">
                  ลองบันทึก/สำรองล่าสุด
                </div>
                <div className="text-[11px] font-bold text-emerald-300 truncate tabular-nums">
                  {lastSync ? new Date(lastSync).toLocaleTimeString('th-TH') : 'ยังไม่มีรายการ'}
                </div>
              </div>
              <button
                onClick={() => handleSyncWithAdapters()}
                disabled={isSyncing}
                className="px-2.5 py-1.5 rounded-lg bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/30 text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                <span>
                  {isSyncing
                    ? 'กำลังดำเนินการ...'
                    : activeCloudProvider === 'local_dexie'
                    ? 'บันทึกในเครื่อง'
                    : 'สำรองตอนนี้'}
                </span>
              </button>
            </div>
          </div>

          {/* 2-Tab Navigation + Mini Category Map Summary */}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="inline-flex rounded-xl bg-[var(--color-surface)] border border-[var(--color-border)] p-0.5">
              <button
                type="button"
                onClick={() => setActiveTab('map')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                  activeTab === 'map'
                    ? 'bg-amber-500/20 text-amber-200 border border-amber-500/30'
                    : 'text-[var(--color-text-secondary)] hover:text-white'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>รายการความจำ</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('adapters')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                  activeTab === 'adapters'
                    ? 'bg-sky-500/20 text-sky-200 border border-sky-500/30'
                    : 'text-[var(--color-text-secondary)] hover:text-white'
                }`}
              >
                <Cloud className="w-3.5 h-3.5" />
                <span>สำรองข้อมูล</span>
              </button>
            </div>

            <div className="flex items-center gap-1.5 text-[10px] text-[var(--color-text-secondary)] flex-wrap tabular-nums">
              <span>สไตล์ร้าน: {categoryCounts.repair_style}</span>
              <span>•</span>
              <span>กฎร้าน: {categoryCounts.shop_rule}</span>
              <span>•</span>
              <span>งานซ่อม: {categoryCounts.learned_solution}</span>
              <span>•</span>
              <span>ทริค: {categoryCounts.technician_tip}</span>
            </div>
          </div>
        </div>

        {/* TAB 1: Memory Mapping List & Form */}
        {activeTab === 'map' ? (
          <>
            {/* Action Bar (Teach AI + Search + Filters) */}
            <div className="p-3 sm:p-4 border-b border-[var(--color-border)] space-y-2.5 shrink-0 bg-[var(--color-surface)]">
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  onClick={() => {
                    if (isTeachingOpen) {
                      resetForm();
                    } else {
                      setEditingId(null);
                      setIsTeachingOpen(true);
                    }
                  }}
                  className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-xs"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{isTeachingOpen ? 'ปิดฟอร์ม' : 'สอนความจำให้ AI'}</span>
                </button>

                <div className="relative flex-1 min-w-[160px]">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-text-secondary)]" />
                  <input
                    type="text"
                    placeholder="ค้นหาความจำ รุ่นรถ ลูกค้า หรือแท็ก..."
                    aria-label="ค้นหาความจำ"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-[var(--color-surface-2)] border border-[var(--color-border)] text-xs text-[var(--color-text-primary)] placeholder:text-[var(--color-text-secondary)] focus:outline-none focus:border-amber-500"
                  />
                </div>
              </div>

              {/* Category Filter Buttons */}
              <div className="flex items-center gap-1.5 overflow-x-auto custom-scrollbar pb-0.5">
                <button
                  onClick={() => setSelectedCategory('all')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition whitespace-nowrap cursor-pointer tabular-nums ${
                    selectedCategory === 'all'
                      ? 'bg-amber-600 text-white'
                      : 'bg-[var(--color-surface-2)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-3)]'
                  }`}
                >
                  ทั้งหมด ({memories.length})
                </button>
                {(Object.keys(CATEGORY_CONFIG) as MemoryCategory[]).map((cat) => {
                  const cfg = CATEGORY_CONFIG[cat];
                  const count = categoryCounts[cat] || 0;
                  return (
                    <button
                      key={cat}
                      onClick={() => setSelectedCategory(cat)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold transition whitespace-nowrap cursor-pointer flex items-center gap-1.5 tabular-nums ${
                        selectedCategory === cat
                          ? `${cfg.bg} ${cfg.color} border ${cfg.border}`
                          : 'bg-[var(--color-surface-2)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-3)]'
                      }`}
                    >
                      {cfg.icon}
                      <span>
                        {cfg.label} ({count})
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Teaching / Editing Form (Collapsible) */}
            {isTeachingOpen && (
              <form
                onSubmit={handleSaveMemory}
                className="p-4 bg-amber-950/15 border-b border-amber-500/30 space-y-3 animate-in fade-in slide-in-from-top-2 duration-200 shrink-0 overflow-y-auto max-h-[45dvh]"
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-black text-amber-300 uppercase tracking-wider flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                    <span>
                      {editingId ? 'แก้ไขความจำ' : 'สอนความจำให้ AI'}
                    </span>
                  </h3>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label htmlFor="memory-category" className="block text-[11px] font-bold text-[var(--color-text-secondary)] mb-1">
                      หมวดหมู่
                    </label>
                    <select
                      id="memory-category"
                      value={newCategory}
                      onChange={(e) => setNewCategory(e.target.value as MemoryCategory)}
                      className="w-full px-3 py-1.5 rounded-xl bg-[var(--color-surface-2)] border border-[var(--color-border)] text-xs text-[var(--color-text-primary)] focus:outline-none focus:border-amber-500"
                    >
                      {(Object.keys(CATEGORY_CONFIG) as MemoryCategory[]).map((cat) => (
                        <option key={cat} value={cat}>
                          {CATEGORY_CONFIG[cat].label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="memory-title" className="block text-[11px] font-bold text-[var(--color-text-secondary)] mb-1">
                      หัวข้อความจำ
                    </label>
                    <input
                      id="memory-title"
                      type="text"
                      placeholder="เช่น สไตล์ตั้งวาล์ว Wave, สูตรไล่เม็ด PCX 160"
                      value={newTitle}
                      onChange={(e) => setNewTitle(e.target.value)}
                      className="w-full px-3 py-1.5 rounded-xl bg-[var(--color-surface-2)] border border-[var(--color-border)] text-xs text-[var(--color-text-primary)] focus:outline-none focus:border-amber-500"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="memory-content" className="block text-[11px] font-bold text-[var(--color-text-secondary)] mb-1">
                    เนื้อหา / ขั้นตอน / สไตล์เฉพาะของร้านบอย
                  </label>
                  <textarea
                    id="memory-content"
                    rows={2}
                    placeholder="รายละเอียดที่ต้องการให้ AI จำ"
                    value={newContent}
                    onChange={(e) => setNewContent(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[var(--color-surface-2)] border border-[var(--color-border)] text-xs text-[var(--color-text-primary)] focus:outline-none focus:border-amber-500"
                    required
                  />
                </div>

                {newCategory === 'repair_style' && (
                  <div>
                    <label htmlFor="memory-style-signature" className="block text-[11px] font-bold text-orange-300 mb-1">
                      จุดเด่นสไตล์ร้าน
                    </label>
                    <input
                      id="memory-style-signature"
                      type="text"
                      placeholder="เช่น ใช้ของแท้เป็นหลัก • เช็กซ้ำ 2 รอบ • แจ้งราคาก่อนทำ"
                      value={newStyleSignature}
                      onChange={(e) => setNewStyleSignature(e.target.value)}
                      className="w-full px-3 py-1.5 rounded-xl bg-[var(--color-surface-2)] border border-orange-500/30 text-xs text-[var(--color-text-primary)] focus:outline-none focus:border-orange-400"
                    />
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label htmlFor="memory-bike-model" className="block text-[11px] font-bold text-[var(--color-text-secondary)] mb-1">
                      รุ่นรถ (ถ้ามี)
                    </label>
                    <input
                      id="memory-bike-model"
                      type="text"
                      placeholder="เช่น Wave 110i, PCX 160"
                      value={newBikeModel}
                      onChange={(e) => setNewBikeModel(e.target.value)}
                      className="w-full px-3 py-1.5 rounded-xl bg-[var(--color-surface-2)] border border-[var(--color-border)] text-xs text-[var(--color-text-primary)] focus:outline-none focus:border-amber-500"
                    />
                  </div>
                  <div>
                    <label htmlFor="memory-customer-name" className="block text-[11px] font-bold text-[var(--color-text-secondary)] mb-1">
                      ชื่อลูกค้า (ถ้ามี)
                    </label>
                    <input
                      id="memory-customer-name"
                      type="text"
                      placeholder="เช่น คุณสมเกียรติ"
                      value={newCustomerName}
                      onChange={(e) => setNewCustomerName(e.target.value)}
                      className="w-full px-3 py-1.5 rounded-xl bg-[var(--color-surface-2)] border border-[var(--color-border)] text-xs text-[var(--color-text-primary)] focus:outline-none focus:border-amber-500"
                    />
                  </div>
                  <div>
                    <label htmlFor="memory-tags" className="block text-[11px] font-bold text-[var(--color-text-secondary)] mb-1">
                      แท็กคำค้น (คั่นด้วยจุลภาค)
                    </label>
                    <input
                      id="memory-tags"
                      type="text"
                      placeholder="เช่น วาล์ว, แท้ศูนย์, ค่าแรง"
                      value={newTags}
                      onChange={(e) => setNewTags(e.target.value)}
                      className="w-full px-3 py-1.5 rounded-xl bg-[var(--color-surface-2)] border border-[var(--color-border)] text-xs text-[var(--color-text-primary)] focus:outline-none focus:border-amber-500"
                    />
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={resetForm}
                    className="px-3 py-1.5 rounded-xl bg-[var(--color-surface-2)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-3)] text-xs font-bold transition cursor-pointer"
                  >
                    ยกเลิก
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-xs"
                  >
                    <Brain className="w-3.5 h-3.5" />
                    <span>{editingId ? 'บันทึกการแก้ไข' : 'บันทึกความจำ'}</span>
                  </button>
                </div>
              </form>
            )}

            {/* Memory Items List */}
            <div className="p-4 overflow-y-auto custom-scrollbar flex-1 space-y-3">
              {filteredMemories.length === 0 ? (
                <div className="py-12 text-center text-[var(--color-text-secondary)] space-y-2">
                  <Brain className="w-10 h-10 text-amber-400/40 mx-auto" />
                  <p className="text-sm font-bold">
                    {memories.length === 0 ? 'ยังไม่มีความจำ' : 'ไม่พบรายการที่ตรงกัน'}
                  </p>
                </div>
              ) : (
                filteredMemories.map((item) => {
                  const cfg = CATEGORY_CONFIG[item.category] || CATEGORY_CONFIG.shop_rule;
                  const isConfirmingDelete = confirmDeleteId === item.id;
                  return (
                    <div
                      key={item.id}
                      className="p-3.5 rounded-xl bg-[var(--color-surface-2)]/60 border border-[var(--color-border)] hover:border-amber-500/40 transition-all space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold border flex items-center gap-1 ${cfg.bg} ${cfg.color} ${cfg.border}`}
                          >
                            {cfg.icon}
                            <span>{cfg.label}</span>
                          </span>
                          <h4 className="text-xs sm:text-sm font-bold text-[var(--color-text-primary)]">
                            {item.title}
                          </h4>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => startEditMemory(item)}
                            className="p-1 rounded text-[var(--color-text-secondary)] hover:text-amber-300 hover:bg-amber-500/10 transition cursor-pointer"
                            aria-label={`แก้ไขความจำ ${item.title}`}
                            title="แก้ไข / เปลี่ยนหมวดหมู่"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>

                          {isConfirmingDelete ? (
                            <div role="alert" className="flex items-center gap-2 bg-rose-950/70 border-2 border-rose-500/60 rounded-lg px-2 py-1">
                              <span className="text-xs font-extrabold text-rose-200">ลบความจำนี้?</span>
                              <button
                                type="button"
                                onClick={() => handleDelete(item.id)}
                                className="text-xs font-extrabold text-rose-100 hover:text-white cursor-pointer"
                              >
                                ยืนยัน
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="text-xs font-bold text-amber-200 hover:text-white cursor-pointer"
                              >
                                ยกเลิก
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(item.id)}
                              className="p-1 rounded text-[var(--color-text-secondary)] hover:text-rose-400 hover:bg-rose-500/10 transition cursor-pointer"
                              aria-label={`ลบความจำ ${item.title}`}
                              title="ลบความจำนี้"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      <p className="text-xs text-[var(--color-text-primary)]/90 leading-relaxed whitespace-pre-wrap">
                        {item.content}
                      </p>

                      {item.styleSignature && (
                        <div className="text-[11px] text-orange-300 bg-orange-500/10 border border-orange-500/20 rounded-lg px-2.5 py-1">
                          สไตล์ร้าน: {item.styleSignature}
                        </div>
                      )}

                      <div className="flex items-center justify-between text-[10px] text-[var(--color-text-secondary)] pt-1.5 border-t border-[var(--color-border)]/50 flex-wrap gap-2">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {item.bikeModel && (
                            <span className="px-1.5 py-px rounded bg-amber-500/10 text-amber-300 border border-amber-500/20">
                              🏍️ {item.bikeModel}
                            </span>
                          )}
                          {item.customerName && (
                            <span className="px-1.5 py-px rounded bg-sky-500/10 text-sky-300 border border-sky-500/20">
                              👤 {item.customerName}
                            </span>
                          )}
                          {item.tags?.map((tag, idx) => (
                            <span
                              key={idx}
                              className="inline-flex items-center gap-0.5 px-1.5 py-px rounded bg-[var(--color-surface)] text-slate-300 border border-[var(--color-border)]"
                            >
                              <Tag className="w-2.5 h-2.5 text-slate-400" />
                              {tag}
                            </span>
                          ))}
                        </div>

                        <div className="flex items-center gap-2 tabular-nums">
                          <span className="italic">
                            {item.source === 'owner_taught'
                              ? '👑 ลูกพี่สอนไว้'
                              : item.source === 'auto_learned'
                              ? '🤖 เรียนรู้จากแชท'
                              : '🛠️ จากงานซ่อมจริง'}
                          </span>
                          <span>•</span>
                          <span>{new Date(item.updatedAt || item.createdAt).toLocaleDateString('th-TH')}</span>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </>
        ) : (
          /* TAB 2: Extensible Cloud Drive & Platform Adapters */
          <div className="p-4 overflow-y-auto custom-scrollbar flex-1 space-y-4">
            {/* JSON Portable Backup & Import */}
            <div className="p-3.5 rounded-xl bg-[var(--color-surface-2)]/70 border border-[var(--color-border)] flex items-center justify-between flex-wrap gap-3">
              <div className="space-y-0.5">
                <div className="text-xs font-bold text-[var(--color-text-primary)] flex items-center gap-1.5">
                  <HardDrive className="w-4 h-4 text-amber-300" />
                  <span>สำรองหรือย้ายความจำ (JSON)</span>
                </div>
                <p className="text-[11px] text-[var(--color-text-secondary)]">ดาวน์โหลดไฟล์ไว้ใช้กับเครื่องหรือบริการอื่น</p>
                <p role="note" className="text-[11px] text-amber-200 leading-relaxed">
                  ไฟล์อาจมีชื่อลูกค้าและข้อมูลรถ — เก็บไว้ในที่ปลอดภัย
                </p>
                <p role="note" className="p-2 rounded-lg bg-amber-950/40 border border-amber-500/40 text-sm font-semibold text-amber-100 leading-relaxed">
                  ⚠️ นำเข้าอาจเพิ่มหรืออัปเดตรายการที่ตรงกัน และไม่ลบรายการเดิม — ส่งออกไฟล์สำรองก่อน
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportJson}
                  className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>ส่งออก JSON</span>
                </button>
                <button
                  type="button"
                  onClick={() => importInputRef.current?.click()}
                  className="px-3 py-1.5 rounded-xl bg-[var(--color-surface)] border border-[var(--color-border)] hover:border-sky-400/50 text-sky-200 text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>นำเข้า JSON</span>
                </button>
                <input
                  ref={importInputRef}
                  type="file"
                  accept="application/json,.json"
                  onChange={handleImportJson}
                  className="hidden"
                />
              </div>
            </div>

            {/* Active Cloud Target & Webhook Config */}
            <div className="p-3.5 rounded-xl bg-[var(--color-surface-2)]/50 border border-[var(--color-border)] space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <h3 className="text-xs font-bold text-sky-200 flex items-center gap-1.5">
                  <Link2 className="w-3.5 h-3.5 text-sky-400" />
                  <span>เลือกที่เก็บและสำรองความจำ</span>
                </h3>

              </div>

              <div className="grid grid-cols-1 gap-2">
                {adapters.map((adapter) => {
                  const statusMeta = ADAPTER_STATUS_STYLE[adapter.status];
                  const isSelected = activeCloudProvider === adapter.id;
                  const canSelectTarget = adapter.status !== 'planned_adapter';
                  return (
                    <div
                      key={adapter.id}
                      className={`p-3 rounded-xl border transition flex items-start justify-between gap-3 ${
                        isSelected
                          ? 'bg-sky-950/25 border-sky-500/40'
                          : 'bg-[var(--color-surface)] border-[var(--color-border)]'
                      }`}
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-bold text-[var(--color-text-primary)]">
                            {adapter.name}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${statusMeta.className}`}
                          >
                            {statusMeta.label}
                          </span>
                        </div>
                        <p className="text-[11px] text-[var(--color-text-secondary)] leading-relaxed">
                          {adapter.description}
                        </p>
                      </div>

                      {canSelectTarget && (
                        <button
                          type="button"
                          onClick={() => handleChangeCloudProvider(adapter.id)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition shrink-0 cursor-pointer border ${
                            isSelected
                              ? 'bg-sky-500/20 text-sky-200 border-sky-400/50'
                              : 'bg-[var(--color-surface-2)] text-[var(--color-text-secondary)] border-[var(--color-border)] hover:text-white'
                          }`}
                        >
                          {isSelected
                            ? 'เลือกอยู่'
                            : adapter.id === 'local_dexie'
                            ? 'ใช้ในเครื่องเท่านั้น'
                            : 'ตั้งเป็นสำรอง'}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Custom Webhook URL Field */}
              <div className="pt-2 border-t border-[var(--color-border)]/60 space-y-1.5">
                <label htmlFor="memory-webhook-url" className="block text-[11px] font-bold text-amber-200">
                  Webhook URL สำรอง (NAS / Server ร้าน)
                </label>
                <p role="note" className="text-[11px] text-amber-200 leading-relaxed">
                  ความจำอาจมีชื่อลูกค้าหรือข้อมูลรถ — ใช้เฉพาะปลายทางที่เชื่อถือได้ และใช้ HTTPS เมื่อเชื่อมผ่านอินเทอร์เน็ต
                </p>
                <p className="text-[11px] text-[var(--color-text-secondary)] leading-relaxed">
                  ปลายทางต้องรับข้อมูล JSON ผ่าน POST และอนุญาตให้เว็บแอปนี้เชื่อมต่อ
                </p>
                <div className="flex items-center gap-2">
                  <input
                    id="memory-webhook-url"
                    type="url"
                    placeholder="https://backup.example.com/memory-sync"
                    value={webhookUrl}
                    onChange={(e) => setWebhookUrl(e.target.value)}
                    className="flex-1 px-3 py-1.5 rounded-xl bg-[var(--color-surface)] border border-[var(--color-border)] text-xs text-[var(--color-text-primary)] placeholder:text-[var(--color-text-secondary)] focus:outline-none focus:border-amber-500"
                  />
                  <button
                    type="button"
                    onClick={handleSaveWebhook}
                    className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold transition cursor-pointer shrink-0"
                  >
                    บันทึก URL
                  </button>
                </div>
              </div>

              {adapterResults.length > 0 && (
                <div className="pt-2 border-t border-[var(--color-border)]/60 space-y-1.5">
                  <div className="text-[11px] font-bold text-[var(--color-text-secondary)]">
                    ผลการบันทึก/สำรองล่าสุด:
                  </div>
                  {adapterResults.map((res) => (
                    <div
                      key={res.providerId}
                      className={`text-[11px] px-2.5 py-1.5 rounded-lg border flex items-center justify-between gap-2 ${
                        res.success
                          ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-200'
                          : 'bg-amber-500/10 border-amber-500/25 text-amber-200'
                      }`}
                    >
                      <span>
                        <strong>{adapters.find((adapter) => adapter.id === res.providerId)?.shortLabel || res.providerId}</strong>: {res.detail}
                      </span>
                      <span className="text-[10px] opacity-75 tabular-nums shrink-0">
                        {new Date(res.syncedAt).toLocaleTimeString('th-TH')}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Footer */}
        <div className="p-3 sm:p-4 border-t border-[var(--color-border)] bg-[var(--color-surface)] flex items-center justify-between shrink-0 flex-wrap gap-2 text-xs">
          <div className="flex items-center gap-1.5 text-amber-200 text-xs">
            <HardDrive className="w-4 h-4 text-amber-300" />
            <span>ข้อมูลหลักอยู่ในเครื่อง · ส่งสำเนาไป Cloud ได้เมื่อเลือกและตั้งค่าปลายทางที่พร้อมใช้</span>
          </div>

          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-xl bg-[var(--color-surface-2)] text-[var(--color-text-primary)] hover:bg-[var(--color-surface-3)] font-bold transition cursor-pointer"
          >
            ปิดหน้าต่าง
          </button>
        </div>
      </div>
    </div>
  );
};

