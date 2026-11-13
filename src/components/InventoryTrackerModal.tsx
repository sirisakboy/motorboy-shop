import React, { useState, useEffect } from 'react';
import { X, Package, Search, Plus, Minus, AlertTriangle, Send, ShoppingCart, CheckCircle2, ExternalLink, Sparkles } from 'lucide-react';
import { InventoryItem } from '../types';
import { getPendingPurchaseOrders, markPurchaseOrderDone } from '../services/autoBillService';

interface InventoryTrackerModalProps {
  isOpen: boolean;
  onClose: () => void;
  items: InventoryItem[];
  onUpdateStock: (id: string, newStock: number) => void;
  onUpdateItem: (id: string, updates: Partial<InventoryItem>) => void;
  onAddItem: (item: Omit<InventoryItem, 'id' | 'updatedAt'>) => void;
  onSendToChat: (prompt: string) => void;
}

export const InventoryTrackerModal: React.FC<InventoryTrackerModalProps> = ({
  isOpen,
  onClose,
  items,
  onUpdateStock,
  onAddItem,
  onSendToChat,
}) => {
  const [search, setSearch] = useState('');
  const [isAdding, setIsAdding] = useState(false);
  const [name, setName] = useState('');
  const [partNo, setPartNo] = useState('');
  const [category, setCategory] = useState('อะไหล่ทั่วไป');
  const [stock, setStock] = useState(5);
  const [minThreshold, setMinThreshold] = useState(2);
  const [costPrice, setCostPrice] = useState(100);
  const [sellPrice, setSellPrice] = useState(150);
  const [location, setLocation] = useState('');

  // ใบสั่งซื้อค้าง (สร้างอัตโนมัติตอนออกบิลแล้วของหมด — ก่อนหน้านี้ไม่มีที่ดู)
  const [pendingPOs, setPendingPOs] = useState<Awaited<ReturnType<typeof getPendingPurchaseOrders>>>([]);
  const [showPOs, setShowPOs] = useState(false);

  useEffect(() => {
    if (isOpen) {
      getPendingPurchaseOrders().then(setPendingPOs).catch(() => setPendingPOs([]));
    }
  }, [isOpen]);

  const handleReceivePO = async (id: number) => {
    await markPurchaseOrderDone(id);
    setPendingPOs((prev) => prev.filter((p) => p.id !== id));
  };

  if (!isOpen) return null;

  const filtered = items.filter(
    (i) =>
      i.name.toLowerCase().includes(search.toLowerCase()) ||
      i.partNo.toLowerCase().includes(search.toLowerCase()) ||
      i.category.toLowerCase().includes(search.toLowerCase())
  );

  const handleAddNew = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    onAddItem({
      name,
      partNo: partNo || `PN-${Date.now().toString().slice(-4)}`,
      category,
      stock,
      minThreshold,
      costPrice,
      sellPrice,
      location,
    });

    setIsAdding(false);
    setName('');
    setPartNo('');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/70 backdrop-blur-xs">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-3xl max-h-[90dvh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="p-4 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-sky-500/10 text-sky-400 border border-sky-500/20">
              <Package className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-base text-white">คลังอะไหล่และสต็อกสินค้า</h3>
              <p className="text-xs text-slate-400">ควบคุมสต็อก จุดสั่งซื้อขั้นต่ำ และคำนวณกำไร</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Search & Action bar */}
        <div className="p-3 border-b border-slate-800 bg-slate-950/40 flex gap-2">
          <div className="flex-1 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="ค้นหาชื่ออะไหล่, รหัสพาร์ท (Part No.), หมวดหมู่..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full bg-slate-900 border border-slate-700 rounded-xl pl-9 pr-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-sky-500"
            />
          </div>
          <button
            onClick={() => {
              const lowStockItems = items.filter(i => i.stock <= i.minThreshold);
              const lowSummary = lowStockItems.length > 0
                ? lowStockItems.map(i => `- ${i.name} (คงเหลือ ${i.stock} ชิ้น, จุดสั่งซื้อขั้นต่ำ ${i.minThreshold} ชิ้น | ทุน ~${i.costPrice || 0}฿)`).join('\n')
                : 'ขณะนี้อะไหล่ทุกรายการในสต็อกยังอยู่ในระดับปกติ';
              onSendToChat(
                `วิเคราะห์สต็อกอะไหล่และวางแผนสั่งซื้อของเข้าร้าน:\n- รายการอะไหล่ที่ต่ำกว่าเกณฑ์ (${lowStockItems.length} รายการ):\n${lowSummary}\n\nกรุณาช่วยดำเนินการ:
1) จัดลำดับความเร่งด่วนในการสั่งซื้อ (รายการไหนควรสั่งด่วนที่สุดเพื่อไม่ให้เสียโอกาสงานซ่อม)
2) คำนวณจำนวนชิ้นที่ควรสั่งเติมให้พอดีกับความต้องการของอู่
3) ประเมินงบประมาณจัดซื้อรวมโดยประมาณ และแนะนำแหล่งซื้อ/ยี่ห้อที่คุ้มค่า
4) แนบ action card \`\`\`garage_action สำหรับการจัดการสต็อกหรือบันทึกบิลที่เกี่ยวข้องเพื่อให้กดยืนยันได้ทันทีครับ`
              );
              onClose();
            }}
            className="px-3 py-2 bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/30 text-xs font-bold rounded-xl flex items-center gap-1.5 transition cursor-pointer shrink-0"
            title="ให้ AI วิเคราะห์สต็อกและวางแผนสั่งของ"
          >
            <Sparkles className="w-4 h-4 text-amber-400" />
            <span className="hidden sm:inline">ให้ AI แพลนสั่งของ</span>
          </button>
          <button
            onClick={() => setIsAdding(!isAdding)}
            className="px-3.5 py-2 bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 transition cursor-pointer shadow-md shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>{isAdding ? 'ยกเลิก' : 'เพิ่มอะไหล่'}</span>
          </button>
        </div>

        {/* Add form */}
        {isAdding && (
          <form onSubmit={handleAddNew} className="p-4 bg-slate-850 border-b border-slate-700 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="text-[11px] font-semibold text-slate-400 block mb-1">ชื่ออะไหล่ *</label>
                <input
                  type="text"
                  required
                  placeholder="เช่น ผ้าเบรกหน้า Wave 110i"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-sky-500"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-400 block mb-1">รหัสพาร์ท (Part No.)</label>
                <input
                  type="text"
                  placeholder="เช่น 06455-KWB-601"
                  value={partNo}
                  onChange={(e) => setPartNo(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-sky-500"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-400 block mb-1">จำนวนคงเหลือ</label>
                <input
                  type="number"
                  min={0}
                  value={stock}
                  onChange={(e) => setStock(parseInt(e.target.value) || 0)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-400 block mb-1">จุดสั่งซื้อขั้นต่ำ</label>
                <input
                  type="number"
                  min={0}
                  value={minThreshold}
                  onChange={(e) => setMinThreshold(parseInt(e.target.value) || 0)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-400 block mb-1">ราคาต้นทุน (บาท)</label>
                <input
                  type="number"
                  min={0}
                  value={costPrice}
                  onChange={(e) => setCostPrice(parseFloat(e.target.value) || 0)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-400 block mb-1">ราคาขายหน้าร้าน (บาท)</label>
                <input
                  type="number"
                  min={0}
                  value={sellPrice}
                  onChange={(e) => setSellPrice(parseFloat(e.target.value) || 0)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-400 block mb-1">ตำแหน่งจัดเก็บ</label>
                <input
                  type="text"
                  placeholder="เช่น ชั้น A2"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
                />
              </div>
            </div>
            <button
              type="submit"
              className="w-full py-2 bg-sky-600 hover:bg-sky-500 font-bold text-xs text-white rounded-lg transition"
            >
              บันทึกอะไหล่เข้าคลัง
            </button>
          </form>
        )}

        {/* Item List */}
        <div className="flex-1 overflow-y-auto custom-scrollbar p-4 space-y-2.5">
          {/* ใบสั่งซื้อค้าง — กดดู/สั่ง/ปิดงานได้ตรงนี้ */}
          <button
            type="button"
            onClick={() => setShowPOs(!showPOs)}
            className="w-full p-3 rounded-xl bg-amber-950/40 border border-amber-500/30 flex items-center justify-between hover:bg-amber-950/60 transition cursor-pointer"
          >
            <span className="flex items-center gap-2 text-xs font-bold text-amber-300">
              <ShoppingCart className="w-4 h-4" />
              <span>ใบสั่งซื้ออะไหล่ค้าง ({pendingPOs.length})</span>
            </span>
            <span className="text-[11px] text-amber-400/80">{showPOs ? 'ซ่อน ▲' : 'ดู ▼'}</span>
          </button>
          {showPOs && (
            <div className="space-y-1.5">
              {pendingPOs.length === 0 ? (
                <div className="text-center py-3 text-slate-500 text-xs">ไม่มีใบสั่งซื้อค้าง — ของครบดีครับลูกพี่ 👍</div>
              ) : (
                pendingPOs.map((po) => (
                  <div key={po.id ?? po.partName} className="p-2.5 rounded-xl bg-slate-950/70 border border-slate-800 text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-white truncate">{po.partName}</span>
                      {typeof po.price === 'number' && po.price > 0 && (
                        <span className="font-mono font-bold text-emerald-400 shrink-0">฿{po.price.toLocaleString()}</span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400 truncate">
                      {po.supplier || 'ร้านออนไลน์'} {po.billTitle ? `• บิล ${po.billTitle}` : ''}
                    </div>
                    <div className="flex items-center gap-2 pt-0.5">
                      {po.affiliateUrl && (
                        <a
                          href={po.affiliateUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex-1 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 text-[11px] font-bold flex items-center justify-center gap-1 transition"
                        >
                          <ExternalLink className="w-3 h-3" />
                          <span>เปิดร้านสั่งของ</span>
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => po.id !== undefined && handleReceivePO(po.id)}
                        className="flex-1 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/30 text-[11px] font-bold flex items-center justify-center gap-1 transition cursor-pointer"
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        <span>รับของแล้ว</span>
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
          {filtered.map((item) => {
            const isLow = item.stock <= item.minThreshold;
            return (
              <div
                key={item.id}
                className="p-3.5 bg-slate-950/60 border border-slate-800 rounded-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <h4 className="font-bold text-sm text-white">{item.name}</h4>
                    {isLow && (
                      <span className="flex items-center gap-1 px-2 py-px rounded-full text-[10px] font-bold bg-yellow-400/15 text-yellow-400 border border-yellow-400/30">
                        <AlertTriangle className="w-3 h-3" /> ใกล้หมด
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
                    <span>รหัส: <strong className="text-slate-200 font-mono">{item.partNo}</strong></span>
                    {item.location && <span>ตำแหน่ง: {item.location}</span>}
                    <span>ทุน ฿{item.costPrice} | ขาย ฿{item.sellPrice}</span>
                  </div>
                </div>

                <div className="flex items-center gap-3 w-full sm:w-auto justify-between sm:justify-end">
                  <div className="flex items-center gap-1.5 bg-slate-900 border border-slate-700 rounded-xl p-1">
                    <button
                      onClick={() => onUpdateStock(item.id, item.stock - 1)}
                      className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="w-8 text-center font-bold text-sm text-amber-300">
                      {item.stock}
                    </span>
                    <button
                      onClick={() => onUpdateStock(item.id, item.stock + 1)}
                      className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <button
                    onClick={() => {
                      onSendToChat(
                        `ขอข้อมูลเจาะจงสำหรับอะไหล่ในสต็อกร้าน: "${item.name}"\n- รหัสพาร์ท OEM: ${item.partNo || 'ไม่มีรหัส'}\n- หมวดหมู่: ${item.category || 'ทั่วไป'}\n- สต็อกคงเหลือ: ${item.stock} ชิ้น (จุดสั่งซื้อขั้นต่ำ: ${item.minThreshold})\n- ราคาต้นทุน: ฿${item.costPrice || 0} | ราคาขายหน้าร้าน: ฿${item.sellPrice || 0}\n\nกรุณาช่วยวิเคราะห์:\n1) รถรุ่นที่สามารถนำชิ้นส่วนนี้ไปใช้ร่วมกันได้ (Cross-reference models)\n2) ราคาตลาดเปรียบเทียบในไทย (แท้ศูนย์ vs เทียบเกรด A) และกำไรของร้านเหมาะสมหรือไม่\n3) จุดระวังพิเศษในการติดตั้งและสเปกแรงขันปอนด์ที่เกี่ยวข้อง\n4) หากต้องการเปิดดูผังหรือสร้างบิล แนะนำ action card \`\`\`garage_action ให้ด้วยครับ`
                      );
                      onClose();
                    }}
                    className="p-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-sky-400 border border-slate-700 transition cursor-pointer"
                    title="ถาม AI เช็คราคาและอะไหล่เทียบเคียง"
                  >
                    <Send className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
