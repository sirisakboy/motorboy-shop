import React, { useState } from 'react';
import {
  X,
  Users,
  Search,
  Plus,
  Phone,
  Bike,
  FileText,
  Wrench,
  History,
  Sparkles
} from 'lucide-react';
import { Customer } from '../types';

interface CustomerDatabaseProps {
  isOpen: boolean;
  onClose: () => void;
  customers: Customer[];
  onAddCustomer: (customer: Omit<Customer, 'id' | 'totalSpent' | 'repairCount' | 'lastVisit'>) => void;
  onSelectCustomerForNewCase: (customer: Customer) => void;
  onSelectCustomerForInvoice: (customer: Customer) => void;
  onSelectCustomerForHistory: (customer: Customer) => void;
  onOpenGoogleContacts?: () => void;
}

export const CustomerDatabase: React.FC<CustomerDatabaseProps> = ({
  isOpen,
  onClose,
  customers,
  onAddCustomer,
  onSelectCustomerForNewCase,
  onSelectCustomerForInvoice,
  onSelectCustomerForHistory,
  onOpenGoogleContacts,
}) => {
  const [search, setSearch] = useState('');
  const [isAdding, setIsAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newPlate, setNewPlate] = useState('');
  const [newModel, setNewModel] = useState('');
  const [newNotes, setNewNotes] = useState('');

  if (!isOpen) return null;

  const filtered = customers.filter(
    (c) =>
      c.name.toLowerCase().includes(search.toLowerCase()) ||
      c.phone.includes(search) ||
      c.licensePlate.toLowerCase().includes(search.toLowerCase()) ||
      c.bikeModel.toLowerCase().includes(search.toLowerCase())
  );

  const handleAddCustomerSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;

    onAddCustomer({
      name: newName.trim(),
      phone: newPhone.trim(),
      licensePlate: newPlate.trim(),
      bikeModel: newModel.trim() || 'Honda Wave 110i',
      notes: newNotes.trim(),
    });

    setIsAdding(false);
    setNewName('');
    setNewPhone('');
    setNewPlate('');
    setNewModel('');
    setNewNotes('');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-xs">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-4xl max-h-[92dvh] flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="p-4 border-b border-slate-800 flex items-center justify-between bg-slate-950/70">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-purple-500/10 text-purple-400 border border-purple-500/20">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-bold text-base text-white">ฐานข้อมูลลูกค้า & ประวัติทะเบียนรถ</h3>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-purple-500/20 text-purple-300 border border-purple-500/30">
                  {customers.length} ราย
                </span>
              </div>
              <p className="text-xs text-slate-400">
                ค้นหาเบอร์โทร ทะเบียน และคลิกเพื่อเปิดเคสซ่อม ออกบิล หรือตรวจประวัติได้ทันที
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Search & Add button Bar */}
        <div className="p-4 border-b border-slate-800 bg-slate-950/40 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
          <div className="flex-1 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="ค้นหาชื่อลูกค้า, เบอร์โทร, ทะเบียนรถ, หรือรุ่นรถ..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full bg-slate-900 border border-slate-700 rounded-xl pl-9 pr-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-purple-500 transition"
            />
          </div>
          <div className="flex items-center gap-2">
            {onOpenGoogleContacts && (
              <button
                onClick={onOpenGoogleContacts}
                className="px-3 py-2 bg-blue-600/20 hover:bg-blue-600/30 text-blue-300 border border-blue-500/40 text-xs font-semibold rounded-xl flex items-center justify-center gap-1.5 transition cursor-pointer shadow-xs"
                title="เชื่อมต่อและซิงค์รายชื่อกับ Google Contacts"
              >
                <svg className="w-4 h-4 text-blue-400" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm-7 3c1.93 0 3.5 1.57 3.5 3.5S13.93 13 12 13s-3.5-1.57-3.5-3.5S10.07 6 12 6zm7 13H5v-.23c0-.62.28-1.2.76-1.58C7.47 15.82 9.64 15 12 15s4.53.82 6.24 2.19c.48.38.76.97.76 1.58V19z" />
                </svg>
                <span>Google Contacts</span>
              </button>
            )}
            <button
              onClick={() => setIsAdding(!isAdding)}
              className="px-3.5 py-2 bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold rounded-xl flex items-center justify-center gap-1.5 transition cursor-pointer shadow-md"
            >
              <Plus className="w-4 h-4" />
              <span>{isAdding ? 'ยกเลิก' : 'เพิ่มลูกค้าใหม่'}</span>
            </button>
          </div>
        </div>

        {/* Add Customer Form */}
        {isAdding && (
          <form onSubmit={handleAddCustomerSubmit} className="p-4 bg-slate-950 border-b border-purple-500/30 space-y-3">
            <div className="text-xs font-bold text-purple-400 flex items-center gap-1.5">
              <Plus className="w-3.5 h-3.5" />
              <span>กรอกข้อมูลลูกค้ารายใหม่</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="text-[11px] font-semibold text-slate-400 block mb-1">ชื่อลูกค้า *</label>
                <input
                  type="text"
                  required
                  placeholder="เช่น คุณสมศักดิ์ นครราชสีมา"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white focus:outline-none focus:border-purple-500"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-400 block mb-1">เบอร์โทรศัพท์</label>
                <input
                  type="text"
                  placeholder="เช่น 081-xxx-xxxx"
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white focus:outline-none focus:border-purple-500"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-400 block mb-1">ป้ายทะเบียนรถ</label>
                <input
                  type="text"
                  placeholder="เช่น 1กข 1234 กทม."
                  value={newPlate}
                  onChange={(e) => setNewPlate(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white focus:outline-none focus:border-purple-500"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-400 block mb-1">รุ่นรถจักรยานยนต์</label>
                <input
                  type="text"
                  placeholder="เช่น Honda Wave 110i"
                  value={newModel}
                  onChange={(e) => setNewModel(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white focus:outline-none focus:border-purple-500"
                />
              </div>
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-400 block mb-1">หมายเหตุเกี่ยวกับรถหรือลูกค้า</label>
              <input
                type="text"
                placeholder="เช่น เปลี่ยนน้ำมันเครื่องทุก 2,500 กม., มีน็อตแคร้งเกลียวหวาน"
                value={newNotes}
                onChange={(e) => setNewNotes(e.target.value)}
                className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white focus:outline-none focus:border-purple-500"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsAdding(false)}
                className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-xs font-semibold cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 bg-purple-600 hover:bg-purple-500 font-bold text-xs text-white rounded-lg transition cursor-pointer shadow-md"
              >
                บันทึกข้อมูลลูกค้า
              </button>
            </div>
          </form>
        )}

        {/* Customer Cards List */}
        <div className="flex-1 overflow-y-auto custom-scrollbar p-4 space-y-3">
          {filtered.length === 0 ? (
            <div className="text-center py-12 text-slate-500 text-xs space-y-2">
              <Users className="w-8 h-8 mx-auto text-slate-600" />
              <p>ไม่พบข้อมูลลูกค้าที่ค้นหา</p>
            </div>
          ) : (
            filtered.map((c) => (
              <div
                key={c.id}
                className="p-4 rounded-xl bg-slate-950/70 border border-slate-800 hover:border-purple-500/40 transition space-y-3 shadow-xs"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <h4 className="font-bold text-sm text-white">{c.name}</h4>
                      {c.lastVisit && (
                        <span className="text-[10px] text-slate-400 bg-slate-900 px-2 py-0.5 rounded border border-slate-800">
                          มาล่าสุด: {c.lastVisit}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400 mt-1.5">
                      {c.phone && (
                        <span className="flex items-center gap-1 text-slate-300">
                          <Phone className="w-3.5 h-3.5 text-purple-400" />
                          {c.phone}
                        </span>
                      )}
                      {c.bikeModel && (
                        <span className="flex items-center gap-1 text-amber-300 font-medium">
                          <Bike className="w-3.5 h-3.5 text-amber-400" />
                          {c.bikeModel}
                        </span>
                      )}
                      {c.licensePlate && (
                        <span className="px-2 py-0.5 rounded bg-slate-800 border border-slate-700 text-[11px] font-mono text-slate-200">
                          {c.licensePlate}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex sm:flex-col items-center sm:items-end justify-between sm:justify-start gap-1 bg-slate-900/60 p-2 sm:p-0 rounded-lg sm:bg-transparent">
                    <div className="text-xs font-bold text-emerald-400">
                      ยอดสะสม ฿{c.totalSpent.toLocaleString()}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      เข้าซ่อมแล้ว <span className="text-white font-bold">{c.repairCount}</span> ครั้ง
                    </div>
                  </div>
                </div>

                {c.notes && (
                  <div className="text-xs text-slate-300 bg-slate-900/90 p-2.5 rounded-lg border border-slate-800/80 flex items-start gap-2">
                    <span className="text-amber-400 font-bold shrink-0">บันทึก:</span>
                    <span>{c.notes}</span>
                  </div>
                )}

                {/* Seamless Workflow Quick Actions */}
                <div className="pt-2 border-t border-slate-850 flex flex-wrap items-center gap-2 justify-end">
                  <button
                    onClick={() => {
                      onSelectCustomerForNewCase(c);
                      onClose();
                    }}
                    className="px-3 py-1.5 bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/30 rounded-lg text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
                    title="เปิดเคสตรวจเช็ครถคันนี้ พร้อมส่งเข้า Racing MotorBoy (RCMB)"
                  >
                    <Wrench className="w-3.5 h-3.5 text-amber-400" />
                    <span>เปิดเคสตรวจเช็ครถคันนี้</span>
                  </button>

                  <button
                    onClick={() => {
                      onSelectCustomerForInvoice(c);
                      onClose();
                    }}
                    className="px-3 py-1.5 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 rounded-lg text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
                    title="เปิดบิลประเมินราคาพร้อมกรอกชื่อและทะเบียนรถคันนี้ทันที"
                  >
                    <FileText className="w-3.5 h-3.5 text-emerald-400" />
                    <span>สร้างบิล & ประเมินราคา</span>
                  </button>

                  <button
                    onClick={() => {
                      onSelectCustomerForHistory(c);
                      onClose();
                    }}
                    className="px-3 py-1.5 bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 rounded-lg text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
                    title="ดูประวัติงานซ่อมและบิลเก่าของลูกค้ารายนี้"
                  >
                    <History className="w-3.5 h-3.5 text-indigo-400" />
                    <span>ดูประวัติงานซ่อม</span>
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Footer info banner */}
        <div className="p-3 bg-slate-950 border-t border-slate-800 text-[11px] text-slate-400 flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-purple-400" />
            <span>ยอดใช้จ่ายสะสมและครั้งที่ซ่อมจะถูกอัปเดตอัตโนมัติเมื่อมีการบันทึกบิล</span>
          </div>
          <span className="text-slate-500">ร้าน บอย อะไหล่ยนต์</span>
        </div>
      </div>
    </div>
  );
};
