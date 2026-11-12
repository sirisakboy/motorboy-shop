import React, { useState, useEffect } from 'react';
import {
  Brain,
  Sparkles,
  Cloud,
  CheckCircle2,
  Plus,
  Trash2,
  Search,
  Filter,
  RefreshCw,
  X,
  BookOpen,
  Wrench,
  User,
  DollarSign,
  Lightbulb,
  ShieldCheck,
} from 'lucide-react';
import { aiMemoryService, AIMemoryItem, MemoryCategory } from '../services/aiMemoryService';

interface AIMemoryModalProps {
  isOpen: boolean;
  onClose: () => void;
  onToast?: (message: string, type: 'success' | 'info' | 'error') => void;
}

const CATEGORY_CONFIG: Record<
  MemoryCategory,
  { label: string; icon: React.ReactNode; color: string; border: string; bg: string }
> = {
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

export const AIMemoryModal: React.FC<AIMemoryModalProps> = ({ isOpen, onClose, onToast }) => {
  const [memories, setMemories] = useState<AIMemoryItem[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [isSyncing, setIsSyncing] = useState(false);
  const [isTeachingOpen, setIsTeachingOpen] = useState(false);

  // New Memory Form State
  const [newTitle, setNewTitle] = useState('');
  const [newContent, setNewContent] = useState('');
  const [newCategory, setNewCategory] = useState<MemoryCategory>('shop_rule');
  const [newBikeModel, setNewBikeModel] = useState('');
  const [newCustomerName, setNewCustomerName] = useState('');

  const ownerAccount = aiMemoryService.getOwnerAccount();
  const lastSync = aiMemoryService.getLastSyncedAt();
  const levelInfo = aiMemoryService.getLearningLevel();

  const refreshMemories = () => {
    setMemories(aiMemoryService.getMemories());
  };

  useEffect(() => {
    if (isOpen) {
      refreshMemories();
    }
  }, [isOpen]);

  useEffect(() => {
    const unsubscribe = aiMemoryService.subscribe(() => {
      refreshMemories();
    });
    return unsubscribe;
  }, []);

  if (!isOpen) return null;

  const handleSyncToDrive = async () => {
    setIsSyncing(true);
    try {
      const res = await aiMemoryService.syncToGoogleDrive();
      if (res.success) {
        refreshMemories();
        onToast?.(`✅ ซิงค์ความจำ AI ทั้งหมด ${res.syncedCount} รายการ ขึ้น Google Drive ของ ${res.account} สำเร็จ!`, 'success');
      }
    } catch (err) {
      onToast?.('⚠️ ไม่สามารถซิงค์ขึ้น Google Drive ได้ โปรดลองใหม่อีกครั้ง', 'error');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleCreateMemory = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newContent.trim()) {
      onToast?.('กรุณากรอกหัวข้อและเนื้อหาความจำที่ต้องการสอน AI', 'info');
      return;
    }

    aiMemoryService.addMemory({
      category: newCategory,
      title: newTitle,
      content: newContent,
      bikeModel: newBikeModel.trim() || undefined,
      customerName: newCustomerName.trim() || undefined,
      source: 'owner_taught',
    });

    setNewTitle('');
    setNewContent('');
    setNewBikeModel('');
    setNewCustomerName('');
    setIsTeachingOpen(false);
    refreshMemories();
    onToast?.('🧠 บันทึกความจำใหม่ให้ AI และส่งข้อมูลซิงค์เข้า Google Drive เรียบร้อยแล้วจ้า!', 'success');
  };

  const handleDelete = (id: string, title: string) => {
    if (window.confirm(`ยืนยันการลบความจำ "${title}" หรือไม่?`)) {
      aiMemoryService.deleteMemory(id);
      refreshMemories();
      onToast?.('ลบความจำดังกล่าวเรียบร้อยแล้ว', 'info');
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
      (item.customerName && item.customerName.toLowerCase().includes(q));
    return matchesCat && matchText;
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-xs animate-in fade-in duration-200"
      id="ai-memory-modal"
    >
      <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-2xl w-full max-w-3xl max-h-[92dvh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-[var(--color-border)] bg-gradient-to-r from-purple-950/40 via-[var(--color-surface)] to-sky-950/30 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-purple-500/20 border border-purple-500/40 flex items-center justify-center text-purple-400 shrink-0 shadow-xs">
              <Brain className="w-5 h-5 animate-pulse" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base sm:text-lg font-black text-purple-200 tracking-tight">
                  คลังความจำ & การพัฒนาการ AI (Google Drive)
                </h2>
                <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[10px] font-bold flex items-center gap-1">
                  <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                  ซิงค์อัตโนมัติ
                </span>
              </div>
              <p className="text-xs text-[var(--color-text-secondary)] mt-0.5 flex items-center gap-1.5 flex-wrap">
                <span>ฐานข้อมูลคลาวด์เจ้าของร้าน:</span>
                <span className="font-mono text-sky-300 bg-sky-950/50 px-1.5 py-0.2 rounded border border-sky-500/30">
                  {ownerAccount}
                </span>
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--color-text-secondary)] hover:text-white hover:bg-[var(--color-surface-2)] transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* AI Learning & Evolution Status Bar */}
        <div className="px-4 py-3 bg-[var(--color-surface-2)]/60 border-b border-[var(--color-border)] grid grid-cols-1 sm:grid-cols-3 gap-2.5 shrink-0">
          {/* Level */}
          <div className="p-2.5 rounded-xl bg-[var(--color-surface)] border border-[var(--color-border)] flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-400 flex items-center justify-center font-black text-sm shrink-0">
              Lv.{levelInfo.level}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[10px] text-[var(--color-text-secondary)] font-semibold uppercase">ระดับพัฒนาการ AI</div>
              <div className="text-xs font-bold text-amber-200 truncate">{levelInfo.label}</div>
              <div className="w-full bg-[var(--color-surface-2)] h-1.5 rounded-full overflow-hidden mt-1">
                <div className="bg-amber-400 h-full rounded-full transition-all duration-500" style={{ width: `${levelInfo.progress}%` }} />
              </div>
            </div>
          </div>

          {/* Total Knowledge */}
          <div className="p-2.5 rounded-xl bg-[var(--color-surface)] border border-[var(--color-border)] flex items-center justify-between">
            <div>
              <div className="text-[10px] text-[var(--color-text-secondary)] font-semibold uppercase">ความรู้ & ทักษะที่จำได้</div>
              <div className="text-lg font-black text-purple-300">
                {memories.length} <span className="text-xs font-normal text-[var(--color-text-secondary)]">รายการ</span>
              </div>
            </div>
            <div className="w-8 h-8 rounded-lg bg-purple-500/15 border border-purple-500/30 text-purple-400 flex items-center justify-center">
              <BookOpen className="w-4 h-4" />
            </div>
          </div>

          {/* Sync Trigger */}
          <div className="p-2.5 rounded-xl bg-[var(--color-surface)] border border-[var(--color-border)] flex items-center justify-between">
            <div className="min-w-0">
              <div className="text-[10px] text-[var(--color-text-secondary)] font-semibold uppercase">Google Drive Backup</div>
              <div className="text-[11px] font-bold text-emerald-300 truncate">
                {lastSync ? new Date(lastSync).toLocaleTimeString('th-TH') : 'ซิงค์เรียบร้อยแล้ว'}
              </div>
            </div>
            <button
              onClick={handleSyncToDrive}
              disabled={isSyncing}
              className="px-2.5 py-1.5 rounded-lg bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/30 text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              <span>{isSyncing ? 'กำลังซิงค์...' : 'ซิงค์ทันที'}</span>
            </button>
          </div>
        </div>

        {/* Action Bar (Teach AI + Search + Filters) */}
        <div className="p-3 sm:p-4 border-b border-[var(--color-border)] space-y-2.5 shrink-0 bg-[var(--color-surface)]">
          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={() => setIsTeachingOpen(!isTeachingOpen)}
              className="px-3 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-xs"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{isTeachingOpen ? 'ปิดฟอร์มสอน AI' : 'สอนความจำใหม่ให้ AI'}</span>
            </button>

            <div className="relative flex-1 min-w-[160px]">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-text-secondary)]" />
              <input
                type="text"
                placeholder="ค้นหาความจำ, รถ, อะไหล่, หรืออาการ..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-[var(--color-surface-2)] border border-[var(--color-border)] text-xs text-[var(--color-text-primary)] placeholder:text-[var(--color-text-secondary)] focus:outline-none focus:border-purple-500"
              />
            </div>
          </div>

          {/* Category Filter Pills */}
          <div className="flex items-center gap-1.5 overflow-x-auto custom-scrollbar pb-0.5">
            <button
              onClick={() => setSelectedCategory('all')}
              className={`px-2.5 py-1 rounded-lg text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                selectedCategory === 'all'
                  ? 'bg-purple-600 text-white'
                  : 'bg-[var(--color-surface-2)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-3)]'
              }`}
            >
              ทั้งหมด ({memories.length})
            </button>
            {(Object.keys(CATEGORY_CONFIG) as MemoryCategory[]).map((cat) => {
              const cfg = CATEGORY_CONFIG[cat];
              const count = memories.filter((m) => m.category === cat).length;
              return (
                <button
                  key={cat}
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${
                    selectedCategory === cat
                      ? `${cfg.bg} ${cfg.color} border ${cfg.border}`
                      : 'bg-[var(--color-surface-2)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-3)]'
                  }`}
                >
                  {cfg.icon}
                  <span>{cfg.label} ({count})</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Teaching Form (Collapsible) */}
        {isTeachingOpen && (
          <form
            onSubmit={handleCreateMemory}
            className="p-4 bg-purple-950/20 border-b border-purple-500/30 space-y-3 animate-in fade-in slide-in-from-top-2 duration-200 shrink-0"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-black text-purple-300 uppercase tracking-wider flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-purple-400" />
                <span>สอนความจำใหม่ให้ AI (ช่างบอยสั่งจำ)</span>
              </h3>
              <span className="text-[10px] text-purple-300/70">AI จะนำไปปรับใช้ในแชทอัตโนมัติ</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-bold text-[var(--color-text-secondary)] mb-1">หมวดหมู่</label>
                <select
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value as MemoryCategory)}
                  className="w-full px-3 py-1.5 rounded-xl bg-[var(--color-surface-2)] border border-[var(--color-border)] text-xs text-[var(--color-text-primary)] focus:outline-none focus:border-purple-500"
                >
                  {(Object.keys(CATEGORY_CONFIG) as MemoryCategory[]).map((cat) => (
                    <option key={cat} value={cat}>
                      {CATEGORY_CONFIG[cat].label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-[var(--color-text-secondary)] mb-1">หัวข้อความจำ</label>
                <input
                  type="text"
                  placeholder="เช่น สเปกน้ำมันเครื่อง Wave 125i, ราคาค่าแรงปะยาง"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-xl bg-[var(--color-surface-2)] border border-[var(--color-border)] text-xs text-[var(--color-text-primary)] focus:outline-none focus:border-purple-500"
                  required
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-[var(--color-text-secondary)] mb-1">เนื้อหา / ข้อกำหนดที่ต้องการให้ AI จำ</label>
              <textarea
                rows={2}
                placeholder="ระบุข้อความ เช่น ลูกค้านำน้ำมันเครื่องมาเองคิดค่าแรง 40 บาท หรือ Wave 110i เบาดับตอนเช้าให้ตั้งวาล์วไอดี 0.10 ไอเสีย 0.10..."
                value={newContent}
                onChange={(e) => setNewContent(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[var(--color-surface-2)] border border-[var(--color-border)] text-xs text-[var(--color-text-primary)] focus:outline-none focus:border-purple-500"
                required
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-bold text-[var(--color-text-secondary)] mb-1">รุ่นรถ (ถ้ามี)</label>
                <input
                  type="text"
                  placeholder="เช่น Honda Wave 110i, PCX 160"
                  value={newBikeModel}
                  onChange={(e) => setNewBikeModel(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-xl bg-[var(--color-surface-2)] border border-[var(--color-border)] text-xs text-[var(--color-text-primary)] focus:outline-none focus:border-purple-500"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-[var(--color-text-secondary)] mb-1">ชื่อลูกค้า (ถ้ามี)</label>
                <input
                  type="text"
                  placeholder="เช่น คุณสมเกียรติ, คุณวิชัย"
                  value={newCustomerName}
                  onChange={(e) => setNewCustomerName(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-xl bg-[var(--color-surface-2)] border border-[var(--color-border)] text-xs text-[var(--color-text-primary)] focus:outline-none focus:border-purple-500"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setIsTeachingOpen(false)}
                className="px-3 py-1.5 rounded-xl bg-[var(--color-surface-2)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-3)] text-xs font-bold transition cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-xs"
              >
                <Brain className="w-3.5 h-3.5" />
                <span>บันทึกลงความจำ Google Drive</span>
              </button>
            </div>
          </form>
        )}

        {/* Memory Items List */}
        <div className="p-4 overflow-y-auto custom-scrollbar flex-1 space-y-3">
          {filteredMemories.length === 0 ? (
            <div className="py-12 text-center text-[var(--color-text-secondary)] space-y-2">
              <Brain className="w-10 h-10 text-purple-400/40 mx-auto" />
              <p className="text-sm font-bold">ไม่พบรายการความจำที่ค้นหา</p>
              <p className="text-xs text-[var(--color-text-secondary)]/70">
                สามารถคลิกปุ่ม "สอนความจำใหม่ให้ AI" เพื่อเพิ่มข้อมูลให้ AI เรียนรู้ได้เลยจ้า
              </p>
            </div>
          ) : (
            filteredMemories.map((item) => {
              const cfg = CATEGORY_CONFIG[item.category] || CATEGORY_CONFIG.shop_rule;
              return (
                <div
                  key={item.id}
                  className="p-3.5 rounded-xl bg-[var(--color-surface-2)]/60 border border-[var(--color-border)] hover:border-purple-500/40 transition-all space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border flex items-center gap-1 ${cfg.bg} ${cfg.color} ${cfg.border}`}>
                        {cfg.icon}
                        <span>{cfg.label}</span>
                      </span>
                      <h4 className="text-xs sm:text-sm font-bold text-[var(--color-text-primary)]">
                        {item.title}
                      </h4>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {item.syncedToGoogleDrive && (
                        <span className="text-[10px] text-emerald-400 font-semibold flex items-center gap-0.5" title="ซิงค์ลง Google Drive สำเร็จ">
                          <Cloud className="w-3 h-3 text-emerald-400" />
                          <span className="hidden sm:inline">Drive</span>
                        </span>
                      )}
                      <button
                        onClick={() => handleDelete(item.id, item.title)}
                        className="p-1 rounded text-[var(--color-text-secondary)] hover:text-rose-400 hover:bg-rose-500/10 transition cursor-pointer"
                        title="ลบความจำนี้"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <p className="text-xs text-[var(--color-text-primary)]/90 leading-relaxed whitespace-pre-wrap">
                    {item.content}
                  </p>

                  <div className="flex items-center justify-between text-[10px] text-[var(--color-text-secondary)] pt-1 border-t border-[var(--color-border)]/50 flex-wrap gap-2">
                    <div className="flex items-center gap-2">
                      {item.bikeModel && (
                        <span className="px-1.5 py-0.2 rounded bg-amber-500/10 text-amber-300 border border-amber-500/20">
                          🏍️ {item.bikeModel}
                        </span>
                      )}
                      {item.customerName && (
                        <span className="px-1.5 py-0.2 rounded bg-sky-500/10 text-sky-300 border border-sky-500/20">
                          👤 {item.customerName}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="italic">
                        {item.source === 'owner_taught'
                          ? '👑 ลูกพี่สอนไว้'
                          : item.source === 'auto_learned'
                          ? '🤖 เรียนรู้อัตโนมัติ'
                          : '🛠️ จากงานซ่อมจริง'}
                      </span>
                      <span>•</span>
                      <span>{new Date(item.createdAt).toLocaleDateString('th-TH')}</span>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="p-3 sm:p-4 border-t border-[var(--color-border)] bg-[var(--color-surface)] flex items-center justify-between shrink-0 flex-wrap gap-2 text-xs">
          <div className="flex items-center gap-1.5 text-[var(--color-text-secondary)] text-[11px]">
            <Cloud className="w-4 h-4 text-sky-400" />
            <span>ฐานข้อมูล Google Drive เชื่อมโยงบัญชีเจ้าของร้านโดยตรงและพัฒนาการต่อเนื่อง</span>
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
