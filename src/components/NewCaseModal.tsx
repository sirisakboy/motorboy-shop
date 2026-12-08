import React, { useState, useEffect } from 'react';
import {
  X,
  Wrench,
  Search,
  Bike,
  User,
  FileText,
  Sparkles,
  Tag,
  ArrowRight,
  ChevronLeft
} from 'lucide-react';
import { Customer, ActiveJob, PendingSyncItem } from '../types';
import { aiService } from '../services/aiService';
import { getJobPrecautions, getSuggestedTools } from '../services/toolSuggestionEngine';
import { EV_QUICK_SYMPTOMS, isEvBikeQuery } from '../data/evBikeDatabase';

interface NewCaseModalProps {
  isOpen: boolean;
  onClose: () => void;
  customers: Customer[];
  activeCase: string;
  repairHistory: PendingSyncItem[]; // Added this
  onStartJobWithAI: (job: ActiveJob, promptText?: string) => void;
  onStartJobWithInvoice: (job: ActiveJob) => void;
  onAddPendingItem: (item: Omit<PendingSyncItem, 'id' | 'createdAt' | 'status'>) => void;
  onRecordCustomer: (
    name: string,
    amount: number,
    plate?: string,
    model?: string,
    phone?: string,
    notes?: string,
    options?: { incrementCount?: boolean; customerId?: string },
  ) => void;
  prefillCustomer?: Customer | null;
}

const COMMON_BIKE_MODELS = [
  'Honda Wave 110i',
  'Honda Wave 125i',
  'Honda Wave 100',
  'Honda Dream 110i',
  'Honda PCX 160',
  'Honda Click 160',
  'Honda Scoopy-i',
  'Yamaha NMAX 155',
  'Yamaha Grand Filano',
  'Yamaha Aerox 155',
  'Yamaha Finn 115',
  'จักรยานไฟฟ้า 350W 48V (รุ่นทั่วไป)',
  'จักรยานไฟฟ้า 350W 36V (รุ่นทั่วไป)',
  'รถมอเตอร์ไซค์ไฟฟ้า (E-Bike)',
  'สกู๊ตเตอร์ไฟฟ้า 60V-72V',
  'จักรยาน',
];

const QUICK_SYMPTOMS = [
  { label: '⚡ สตาร์ทไม่ติด / ไฟไม่ออก', text: 'เครื่องสตาร์ทไม่ติด ไม่มีไฟออกหัวเทียน เช็คระบบไฟและคอยล์' },
  { label: '🔴 ไฟหัวฉีด PGM-FI กระพริบ', text: 'ไฟเตือนเครื่องยนต์กระพริบ ต้องการถอดรหัสโค้ดเซนเซอร์และวิธีแก้ไข' },
  { label: '🛢️ เปลี่ยนถ่ายของเหลว', text: 'เปลี่ยนถ่ายน้ำมันเครื่อง น้ำมันเฟืองท้าย ตรวจเช็คไส้กรองอากาศ' },
  { label: '⚙️ ระบบสายพาน/ชามคลัตช์', text: 'ออกตัวสั่น สายพานมีเสียงดัง เช็คชามหน้า เม็ดแรงเหวี่ยง และผ้าคลัตช์' },
  { label: '🛑 ผ้าเบรก / จานเบรก', text: 'เบรกหน้าจม เบรกหลังติด มีเสียงดังเวลาเบรก เปลี่ยนผ้าเบรกและไล่น้ำมันเบรก' },
  { label: '💨 ควันขาว / กินน้ำมันเครื่อง', text: 'ท่อไอเสียมีควันขาวผิดปกติ กำลังอัดตก วาล์วยัน หรือแหวนลูกสูบหลวม' },
  { label: '🔋 แบตเตอรี่ / ระบบชาร์จ', text: 'สตาร์ทมือไม่ติด แบตเตอรี่เสื่อม ตรวจเช็คแผ่นชาร์จและฟิวส์เมน' },
];

export const NewCaseModal: React.FC<NewCaseModalProps> = ({
  isOpen,
  onClose,
  customers,
  activeCase,
  repairHistory,
  onStartJobWithAI,
  onStartJobWithInvoice,
  onAddPendingItem,
  onRecordCustomer,
  prefillCustomer,
}) => {
  const [customerSearch, setCustomerSearch] = useState('');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [customerName, setCustomerName] = useState('');
  const [insights, setInsights] = useState<string | null>(null);
  const [loadingInsights, setLoadingInsights] = useState(false);

  useEffect(() => {
    if (selectedCustomerId) {
      const history = repairHistory.filter(i => i.customerName === customerName);
      if (history.length > 0) {
        setLoadingInsights(true);
        aiService.getRepairInsights(history).then(res => {
          setInsights(res);
          setLoadingInsights(false);
        });
      }
    } else {
      setInsights(null);
    }
  }, [selectedCustomerId, customerName, repairHistory]);

  const [phone, setPhone] = useState('');
  const [licensePlate, setLicensePlate] = useState('');
  const [bikeModel, setBikeModel] = useState(activeCase || 'Honda Wave 110i');
  const [mileage, setMileage] = useState('');
  const [symptoms, setSymptoms] = useState('');
  const [status, setStatus] = useState<ActiveJob['status']>('pending');
  const [intakeStep, setIntakeStep] = useState<1 | 2 | 3 | 4>(1);

  // Handle prefill if opened from Customer Database
  useEffect(() => {
    if (isOpen) {
      // ทุกครั้งที่เริ่มรับรถใหม่ ให้เริ่มจากการ์ดแรกและล้างข้อมูลชั่วคราวของงานก่อนหน้า
      setIntakeStep(1);
      setStatus('pending');
      setCustomerSearch('');
      setMileage('');
      setSymptoms('');
      setInsights(null);
      setLoadingInsights(false);
      if (prefillCustomer) {
        setSelectedCustomerId(prefillCustomer.id);
        setCustomerName(prefillCustomer.name);
        setPhone(prefillCustomer.phone || '');
        setLicensePlate(prefillCustomer.licensePlate || '');
        setBikeModel(prefillCustomer.bikeModel || activeCase || 'Honda Wave 110i');
      } else {
        // เปิดเคสใหม่เปล่า — ล้างข้อมูลลูกค้าเดิม กันข้อมูลคนก่อนหน้าติดมาผิดเคส
        setSelectedCustomerId(null);
        setCustomerName('');
        setPhone('');
        setLicensePlate('');
        setBikeModel(activeCase || 'Honda Wave 110i');
      }
    }
  }, [isOpen, prefillCustomer, activeCase]);

  if (!isOpen) return null;

  // Filtered customer suggestions
  const customerMatches = customerSearch.trim()
    ? customers.filter(
        (c) =>
          c.name.toLowerCase().includes(customerSearch.toLowerCase()) ||
          c.phone.includes(customerSearch) ||
          c.licensePlate.toLowerCase().includes(customerSearch.toLowerCase())
      ).slice(0, 4)
    : [];

  const handleSelectCustomer = (c: Customer) => {
    setSelectedCustomerId(c.id);
    setCustomerName(c.name);
    setPhone(c.phone || '');
    setLicensePlate(c.licensePlate || '');
    if (c.bikeModel) {
      setBikeModel(c.bikeModel);
    }
    setCustomerSearch('');
  };

  const handleAddSymptomTag = (text: string) => {
    if (!symptoms) {
      setSymptoms(text);
    } else if (!symptoms.includes(text)) {
      setSymptoms((prev) => `${prev}, ${text}`);
    }
  };

  const suggestedTools = getSuggestedTools(bikeModel, symptoms);
  const isEvJob = isEvBikeQuery(`${bikeModel} ${symptoms}`);
  const safetyNotes = getJobPrecautions(bikeModel, symptoms);
  const quickSymptoms = isEvJob ? EV_QUICK_SYMPTOMS : QUICK_SYMPTOMS;
  const intakeSteps = [
    { id: 1, title: 'เลือกรุ่นรถ', description: 'ระบุรถและเลขไมล์ที่เข้ารับบริการ' },
    { id: 2, title: 'ข้อมูลลูกค้า', description: 'ค้นหาลูกค้าเดิมหรือกรอกข้อมูลใหม่' },
    { id: 3, title: 'อาการและจุดตรวจ', description: 'บันทึกอาการที่ลูกค้าแจ้ง' },
    { id: 4, title: 'ตรวจทานและเริ่มงาน', description: 'ตรวจข้อมูล เลือกสถานะ แล้วส่งต่องาน' },
  ] as const;

  const buildActiveJob = (): ActiveJob => {
    return {
      id: `job-${Date.now()}`,
      customerName: customerName.trim() || 'ลูกค้าหน้าร้าน',
      phone: phone.trim(),
      licensePlate: licensePlate.trim(),
      bikeModel: bikeModel.trim() || activeCase || 'Honda Wave 110i',
      mileage: mileage.trim(),
      symptoms: symptoms.trim() || 'ตรวจเช็คตามระยะและบำรุงรักษาทั่วไป',
      startedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      status,
      requiredTools: suggestedTools,
      safetyNotes: safetyNotes.length > 0 ? safetyNotes : undefined,
    };
  };

  const saveJobIntake = (job: ActiveJob) => {
    // 1. Record job intake in repair history
    onAddPendingItem({
      type: 'repair_note',
      title: `รับรถซ่อม: ${job.bikeModel} - ${job.customerName}`,
      customerName: job.customerName,
      phone: job.phone,
      licensePlate: job.licensePlate,
      bikeModel: job.bikeModel,
      symptoms: job.symptoms,
      details: `อาการ/สิ่งที่ต้องทำ: ${job.symptoms}${job.mileage ? ` (เลขไมล์: ${job.mileage} กม.)` : ''}\nเวลารับรถ: ${job.startedAt}`,
      amount: 0,
      requiredTools: suggestedTools,
    });

    // 2. Ensure customer profile exists/updated without double-counting repairCount (count increments when invoice is finalized)
    if (job.customerName && job.customerName !== 'ลูกค้าหน้าร้าน') {
      onRecordCustomer(
        job.customerName,
        0,
        job.licensePlate,
        job.bikeModel,
        job.phone,
        `รับรถตรวจเช็ค: ${job.symptoms}`,
        { incrementCount: false, customerId: selectedCustomerId || undefined }
      );
    }
  };

  const handleStartWithAI = () => {
    const job = buildActiveJob();
    saveJobIntake(job);

    const evNoticeText = isEvJob
      ? `\n- ประเภทรถ: จักรยานไฟฟ้า/รถไฟฟ้า (E-Bike) — ห้ามแนะนำสเปกเครื่องยนต์สันดาป เช่น ระยะห่างวาล์ว เบอร์หัวเทียน น้ำมันเครื่อง หรือสายพาน CVT ให้ตอบเป็นเรื่องมอเตอร์ดุม คอนโทรลเลอร์ แบตเตอรี่ มือเร่ง ฮอลล์เซนเซอร์ และสวิตช์ตัดไฟเบรก พร้อมค่าที่ต้องวัดด้วยมิเตอร์และข้อควรระวังความปลอดภัยงานไฟฟ้า`
      : '';

    const toolSummaryText =
      suggestedTools.length > 0
        ? `\n- เครื่องมือแนะนำสำหรับเคสนี้: ${suggestedTools
            .map((t) => `${t.name}${t.spec ? ` (${t.spec})` : ''}`)
            .join(', ')}`
        : '';

    const prompt = `น้อง Racing MotorBoy (RCMB) ครับ เปิดเคสรับรถเข้ามาตรวจซ่อมใหม่ครับ:
- รุ่นรถ: ${job.bikeModel}
- ลูกค้า: ${job.customerName || 'ลูกค้าหน้าร้าน'} ${job.licensePlate ? `(ทะเบียน: ${job.licensePlate})` : ''}
${job.mileage ? `- เลขไมล์: ${job.mileage.toLocaleString()} กม.\n` : ''}- อาการที่แจ้ง: ${job.symptoms}${toolSummaryText}${evNoticeText}

ช่วยวิเคราะห์หาสาเหตุหลัก ลำดับจุดตรวจเช็คก่อน-หลัง รายการอะไหล่ที่คาดว่าจะต้องเปลี่ยน และเทคนิคการซ่อมที่รวดเร็วปลอดภัยให้หน่อยครับ! 🛠️`;

    onStartJobWithAI(job, prompt);
    onClose();
  };

  const handleStartWithInvoice = () => {
    const job = buildActiveJob();
    saveJobIntake(job);
    onStartJobWithInvoice(job);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-xs">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-2xl h-[min(92dvh,900px)] max-h-[92dvh] min-h-0 flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        
        {/* Modal Header */}
        <div className="p-4 border-b border-slate-800 flex items-center justify-between bg-slate-950/60">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-amber-500/10 text-amber-400 border border-amber-500/20">
              <Wrench className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-bold text-base text-white">เปิดเคสรับรถเข้าซ่อมใหม่</h3>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30">
                  New Job Intake
                </span>
              </div>
              <p className="hidden sm:block text-xs text-slate-400">บันทึกข้อมูลรถและอาการ เชื่อมต่อฐานข้อมูลลูกค้า และส่งต่อ AI วิเคราะห์</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Step progress — เห็นเฉพาะขั้นตอนปัจจุบัน */}
        <div className="shrink-0 px-4 pt-3 pb-2 border-b border-slate-800/80">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[10px] font-bold tracking-wide text-amber-400">ขั้นตอน {intakeStep} / 4</div>
              <div className="text-sm font-bold text-white truncate">{intakeSteps[intakeStep - 1].title}</div>
              <div className="text-[11px] text-slate-400 truncate">{intakeSteps[intakeStep - 1].description}</div>
            </div>
            <div className="flex gap-1 shrink-0" aria-label={`ขั้นตอนที่ ${intakeStep} จาก 4`}>
              {intakeSteps.map((step) => (
                <span key={step.id} className={`w-5 sm:w-7 h-1.5 rounded-full ${step.id <= intakeStep ? 'bg-amber-400' : 'bg-slate-700'}`} />
              ))}
            </div>
          </div>
        </div>

        {/* แสดงเนื้อหาทีละการ์ด ไม่ต่อยาวหลายส่วน */}
        <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar p-3 sm:p-5 space-y-3">
          
          {/* Quick Customer Search Section */}
          {intakeStep === 2 && (
          <div data-intake-step="2">
          <div className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                <User className="w-3.5 h-3.5 text-purple-400" />
                <span>ค้นหาลูกค้าเดิมในระบบ (หรือกรอกใหม่ด้านล่าง)</span>
              </label>
              {selectedCustomerId && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCustomerId(null);
                    setCustomerName('');
                    setPhone('');
                    setLicensePlate('');
                  }}
                  className="text-[11px] text-purple-400 hover:underline cursor-pointer"
                >
                  ล้างข้อมูลลูกค้า
                </button>
              )}
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="พิมพ์ชื่อลูกค้า, เบอร์โทร, หรือทะเบียนเพื่อดึงประวัติด่วน..."
                value={customerSearch}
                onChange={(e) => setCustomerSearch(e.target.value)}
                className="w-full min-h-12 bg-slate-900 border border-slate-700 rounded-xl pl-9 pr-3 py-3 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-purple-500 transition"
              />
            </div>

            {/* AI Insights display */}
            {selectedCustomerId && (
              <div className="mt-4 p-3.5 rounded-xl bg-indigo-950/40 border border-indigo-900/50 text-indigo-200 text-xs animate-fadeIn space-y-2">
                <div className="flex items-center justify-between font-bold text-indigo-300">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-indigo-400" />
                    <span>AI Repair Insights & Tool Preparation:</span>
                  </div>
                  {loadingInsights && (
                    <span className="text-[10px] text-amber-400 animate-pulse">กำลังวิเคราะห์...</span>
                  )}
                </div>
                {loadingInsights ? (
                  <p className="text-slate-400 italic">กำลังสแกนประวัติการซ่อมและเครื่องมือที่ต้องใช้...</p>
                ) : insights ? (
                  <div className="text-xs text-slate-300 leading-relaxed whitespace-pre-line bg-slate-900/80 p-3 rounded-lg border border-indigo-900/30">
                    {insights}
                  </div>
                ) : (
                  <p className="text-slate-400">ยังไม่มีประวัติการซ่อมเดิมของลูกค้ารายนี้</p>
                )}
              </div>
            )}

            {/* Quick Match Chips */}
            {customerMatches.length > 0 && (
              <div className="space-y-1.5 pt-1">
                <div className="text-[10px] text-slate-400">เลือกลูกค้าที่ตรงกัน:</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {customerMatches.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => handleSelectCustomer(c)}
                      className="min-h-12 p-3 rounded-lg bg-slate-900 hover:bg-purple-950/40 border border-slate-800 hover:border-purple-500/50 text-left transition cursor-pointer flex items-center justify-between"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-xs text-white truncate">{c.name}</div>
                        <div className="text-[10px] text-slate-400 truncate">
                          {c.phone} {c.licensePlate ? `• ${c.licensePlate}` : ''}
                        </div>
                      </div>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-300 font-bold shrink-0 ml-1">
                        เลือก
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Customer Inputs */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
              <div>
                <label className="text-[11px] font-medium text-slate-400 block mb-1">ชื่อลูกค้า / ผู้ติดต่อ</label>
                <input
                  type="text"
                  placeholder="เช่น คุณสมชาย ใจดี"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="w-full min-h-11 bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <label className="text-[11px] font-medium text-slate-400 block mb-1">เบอร์โทรศัพท์</label>
                <input
                  type="text"
                  placeholder="เช่น 081-234-5678"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full min-h-11 bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <label className="text-[11px] font-medium text-slate-400 block mb-1">ป้ายทะเบียนรถ</label>
                <input
                  type="text"
                  placeholder="เช่น 1กข 4567 กทม."
                  value={licensePlate}
                  onChange={(e) => setLicensePlate(e.target.value)}
                  className="w-full min-h-11 bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-amber-500"
                />
              </div>
            </div>
          </div>

          </div>
          )}

          {/* Vehicle Model & Specs Section */}
          {intakeStep === 1 && (
          <div data-intake-step="1">
          <div className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800 space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                <Bike className="w-3.5 h-3.5 text-amber-400" />
                <span>เลือกรุ่นรถที่กำลังตรวจเช็ค</span>
              </label>
              <span className="text-[10px] text-amber-400 font-bold bg-amber-500/10 px-2 py-0.5 rounded-full border border-amber-500/20">
                ปัจจุบัน: {bikeModel}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="sm:col-span-2">
                <input
                  type="text"
                  value={bikeModel}
                  onChange={(e) => setBikeModel(e.target.value)}
                  placeholder="ระบุรุ่นรถ เช่น Honda Wave 110i, PCX 160..."
                  className="w-full min-h-12 bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-amber-300 font-bold focus:outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <input
                  type="text"
                  value={mileage}
                  onChange={(e) => setMileage(e.target.value)}
                  placeholder="เลขไมล์ (เช่น 25,400 กม.)"
                  className="w-full min-h-11 bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-amber-500"
                />
              </div>
            </div>

            {/* Quick model pills */}
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              {COMMON_BIKE_MODELS.map((model) => (
                <button
                  key={model}
                  type="button"
                  onClick={() => setBikeModel(model)}
                  className={`min-h-11 text-xs px-3 py-2 rounded-lg border transition cursor-pointer ${
                    bikeModel === model
                      ? 'bg-amber-500/20 border-amber-500 text-amber-300 font-bold'
                      : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white hover:bg-slate-800'
                  }`}
                >
                  {model}
                </button>
              ))}
            </div>
          </div>

          </div>
          )}

          {/* Symptoms & Issues Section */}
          {intakeStep === 3 && (
          <div data-intake-step="3">
          <div className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                <Tag className="w-3.5 h-3.5 text-rose-400" />
                <span>ระบุอาการเบื้องต้น / สาเหตุที่นำรถมา</span>
              </label>
              <span className="text-[10px] text-slate-400">แตะเพื่อเพิ่มอาการด่วน</span>
            </div>

            <textarea
              rows={2}
              placeholder="เช่น สตาร์ทไม่ติด ไฟหน้าปัดกระพริบ 7 ครั้ง, ออกตัวกระตุก, ขอถ่ายน้ำมันเครื่องและเปลี่ยนผ้าเบรกหลัง..."
              value={symptoms}
              onChange={(e) => setSymptoms(e.target.value)}
              className="w-full min-h-24 bg-slate-900 border border-slate-700 rounded-xl p-3 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-amber-500 leading-relaxed"
            />

            {/* Quick symptoms tag buttons */}
            <div className="flex flex-wrap gap-1.5">
              {quickSymptoms.map((qs) => (
                <button
                  key={qs.label}
                  type="button"
                  onClick={() => handleAddSymptomTag(qs.text)}
                  className="min-h-11 text-xs px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 hover:border-slate-700 text-slate-300 transition cursor-pointer"
                >
                  {qs.label}
                </button>
              ))}
            </div>

            {/* EV safety banner — งานรถไฟฟ้ามีข้อห้ามที่ต่างจากรถน้ำมันโดยสิ้นเชิง */}
            {isEvJob && safetyNotes.length > 0 && (
              <div className="pt-2 border-t border-slate-800/80 space-y-1">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-red-300">
                  <span>⚠️</span>
                  <span>งานรถไฟฟ้า (EV) — ข้อควรระวังความปลอดภัย:</span>
                </div>
                <ul className="space-y-0.5">
                  {safetyNotes.slice(1, 7).map((n, idx) => (
                    <li key={idx} className="text-[10px] text-red-200/90 leading-snug pl-1 flex gap-1">
                      <span className="text-red-400 shrink-0">•</span>
                      <span>{n}</span>
                    </li>
                  ))}
                </ul>
                <p className="text-[10px] text-slate-400">
                  {safetyNotes[0]} — รถไฟฟ้าไม่มีวาล์ว/หัวเทียน/น้ำมันเครื่อง ค่าทั้งหมดต้องวัดด้วยมิเตอร์ยืนยันก่อนฟันธง
                </p>
              </div>
            )}

            {/* Live Suggested Tools Preview */}
            {suggestedTools.length > 0 && (
              <div className="pt-2 border-t border-slate-800/80 space-y-1.5">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-amber-300">
                  <Wrench className="w-3 h-3 text-amber-400" />
                  <span>เครื่องมือแนะนำสำหรับเคสนี้ ({suggestedTools.length} รายการ):</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {suggestedTools.map((t, idx) => (
                    <span
                      key={idx}
                      className="text-[10px] px-2 py-0.5 rounded-md bg-slate-900 border border-slate-800 text-slate-200 flex items-center gap-1"
                      title={t.tip}
                    >
                      <span className="font-medium text-slate-100">{t.name}</span>
                      {t.spec && <span className="text-amber-400 font-mono">({t.spec})</span>}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          </div>
          )}

          {/* Status Selection */}
          {intakeStep === 4 && (
          <div data-intake-step="4">
          <div className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800 space-y-2.5">
            <div className="rounded-xl bg-slate-900/80 border border-slate-800 p-3 space-y-2">
              <div className="text-xs font-bold text-white">ตรวจทานข้อมูลรับรถ</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                <div><span className="text-slate-500">รถ:</span> <span className="text-slate-200">{bikeModel || 'ยังไม่ระบุ'}</span></div>
                <div><span className="text-slate-500">เลขไมล์:</span> <span className="text-slate-200">{mileage || 'ไม่ระบุ'}</span></div>
                <div><span className="text-slate-500">ลูกค้า:</span> <span className="text-slate-200">{customerName || 'ลูกค้าหน้าร้าน'}</span></div>
                <div><span className="text-slate-500">เบอร์โทร:</span> <span className="text-slate-200">{phone || 'ไม่ระบุ'}</span></div>
                <div><span className="text-slate-500">ทะเบียน:</span> <span className="text-slate-200">{licensePlate || 'ไม่ระบุ'}</span></div>
              </div>
              <div className="text-[11px] leading-relaxed text-slate-300 border-t border-slate-800 pt-2">
                <span className="text-slate-500">อาการ:</span> {symptoms || 'ตรวจเช็คตามระยะและบำรุงรักษาทั่วไป'}
              </div>
            </div>

            <label className="text-xs font-bold text-slate-300">สถานะงานปัจจุบัน</label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {[
                { id: 'pending', label: 'ว่าง' },
                { id: 'repairing', label: 'กำลังซ่อม' },
                { id: 'waiting_for_parts', label: 'รออะไหล่' },
                { id: 'completed', label: 'ซ่อมเสร็จ' },
              ].map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setStatus(s.id as ActiveJob['status'])}
                  className={`min-h-12 text-sm px-3 py-2 rounded-lg border font-semibold transition cursor-pointer ${
                    status === s.id
                      ? 'bg-blue-600/20 border-blue-500 text-blue-300'
                      : 'bg-slate-900 border-slate-800 text-slate-400 hover:bg-slate-800'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          </div>
          )}
        </div>

        {/* Action Footer — ปุ่มนำทางอยู่ตำแหน่งเดิมทุกขั้น */}
        <div className="shrink-0 p-3 sm:p-4 bg-slate-950 border-t border-slate-800 flex flex-col gap-2">
          <div className="text-[10px] sm:text-[11px] text-slate-400 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span>ข้อมูลจะเชื่อมกับฐานลูกค้าและประวัติงานซ่อมเมื่อเริ่มงาน</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => intakeStep === 1 ? onClose() : setIntakeStep((step) => (Math.max(1, step - 1) as 1 | 2 | 3 | 4))}
              className="min-h-12 min-w-24 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-bold text-sm inline-flex items-center justify-center gap-1.5 transition cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
              {intakeStep === 1 ? 'ยกเลิก' : 'ย้อนกลับ'}
            </button>
            {intakeStep < 4 ? (
              <button
                type="button"
                onClick={() => setIntakeStep((step) => (Math.min(4, step + 1) as 1 | 2 | 3 | 4))}
                className="min-h-12 flex-1 max-w-[220px] px-5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-sm inline-flex items-center justify-center gap-2 shadow-md shadow-amber-500/15 transition cursor-pointer"
              >
                ถัดไป <ArrowRight className="w-4 h-4" />
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button type="button" onClick={handleStartWithInvoice} className="min-h-12 px-3 sm:px-4 rounded-xl bg-slate-800 hover:bg-slate-700 border border-emerald-500/30 text-emerald-300 font-bold text-xs sm:text-sm transition cursor-pointer">
                  สร้างบิลทันที
                </button>
                <button type="button" onClick={handleStartWithAI} className="min-h-12 px-3 sm:px-4 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-extrabold text-xs sm:text-sm inline-flex items-center gap-1.5 shadow-md shadow-amber-500/20 transition cursor-pointer">
                  เริ่มงานกับ RCMB <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
