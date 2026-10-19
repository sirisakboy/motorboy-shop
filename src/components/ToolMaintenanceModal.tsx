import React, { useState, useEffect } from 'react';
import {
  X,
  Wrench,
  CheckCircle2,
  AlertTriangle,
  Clock,
  RotateCcw,
  Sparkles,
  ShieldCheck,
  Search,
  Filter,
  Info,
  Calendar,
  Layers,
  ChevronRight,
  HelpCircle,
  Plus
} from 'lucide-react';

export interface ToolItem {
  id: string;
  name: string;
  category: 'pneumatic' | 'precision' | 'electronic' | 'hydraulic' | 'engine_test';
  categoryName: string;
  interval: string;
  priority: 'high' | 'medium' | 'normal';
  description: string;
  checkSteps: string[];
  precautions: string;
  lastCheckedDate?: string;
  recommendedOilOrSpec?: string;
}

const DEFAULT_TOOLS: ToolItem[] = [
  {
    id: 'tool-1',
    name: 'ปั๊มลมสายพาน / โรตารี่ (Air Compressor)',
    category: 'pneumatic',
    categoryName: 'ระบบลม & ปั๊มลม',
    interval: 'ทุกวัน / ทุกสัปดาห์',
    priority: 'high',
    description: 'หัวใจหลักของอู่ซ่อม ใช้ขับเคลื่อนบล็อกลม กาพ่นสี และเติมลมยาง',
    checkSteps: [
      'เปิดวาล์วเดรนน้ำก้นถังลมทิ้งทุกวันหลังปิดอู่ (ป้องกันถังเป็นสนิมผุและน้ำปนสายลม)',
      'ตรวจระดับน้ำมันหล่อลื่นคอมเพรสเซอร์ (ตาแมวให้อยู่กึ่งกลางสีแดง ใช้น้ำมัน ISO VG 68/100)',
      'เป่าทำความสะอาดไส้กรองอากาศเข้าปั๊มลมทุก 2 สัปดาห์',
      'ตรวจเช็คความตึงสายพานพูเล่ย์ และเช็ควาล์วลมกันย้อน (Check Valve)'
    ],
    precautions: 'ห้ามปล่อยให้น้ำขังในถังจนเต็ม เพราะจะทำให้บล็อกลมพังเร็วและถังลมระเบิดได้',
    recommendedOilOrSpec: 'น้ำมันเครื่องปั๊มลมเบอร์ 68 หรือ 100 ห้ามใช้น้ำมันเครื่องรถมอเตอร์ไซค์แทน',
    lastCheckedDate: undefined,
  },
  {
    id: 'tool-2',
    name: 'ประแจปอนด์ / ด้ามขันปอนด์ (Torque Wrench)',
    category: 'precision',
    categoryName: 'เครื่องมือวัดละเอียด',
    interval: 'ทุกครั้งหลังใช้งาน & ทุก 6 เดือน',
    priority: 'high',
    description: 'เครื่องมือกำหนดแรงขันน็อตฝาสูบ ชามหน้า-หลัง และแกนล้อให้ตรงสเปกโรงงาน',
    checkSteps: [
      'ปรับสเกลตั้งค่ากลับสู่ตำแหน่งต่ำสุด (Zero Reset / Lowest setting) ทุกครั้งหลังใช้งานเสร็จ',
      'เก็บในกล่องโฟมกันกระแทก ห้ามวางกระแทกพื้นหรือทำหล่นเด็ดขาด',
      'ตรวจเช็คความคล่องตัวของหัวฟรี (Ratchet Head) และชโลมน้ำมันกันสนิมบางๆ',
      'ส่งตรวจเช็คสอบเทียบค่าความเที่ยงตรง (Calibration) ทุก 6-12 เดือน หรือทุก 5,000 ครั้ง'
    ],
    precautions: 'ห้ามใช้ประแจปอนด์ขันคลายน็อตที่แน่นตาย และห้ามใช้เคาะแทนค้อน เพราะสปริงภายในจะเสียความแม่นยำ',
    recommendedOilOrSpec: 'ความแม่นยำมาตรฐาน ±4% ตาม ISO 6789',
    lastCheckedDate: undefined,
  },
  {
    id: 'tool-3',
    name: 'บล็อกลม & ปืนลม 1/2 นิ้ว (Pneumatic Impact Wrench)',
    category: 'pneumatic',
    categoryName: 'ระบบลม & ปั๊มลม',
    interval: 'ก่อนเริ่มงานทุกเช้า',
    priority: 'high',
    description: 'ใช้สำหรับถอดน็อตล้อ ชามคลัตช์ และจุดยึดช่วงล่าง',
    checkSteps: [
      'หยอดน้ำมันเครื่องมือลม (Air Tool Oil) 3-5 หยด เข้าที่ข้อต่อลมสวมเร็วทุกเช้าก่อนเสียบสายลม',
      'กดปืนลมยิงไล่น้ำมันสั้นๆ 2-3 วินาที เพื่อให้น้ำมันเคลือบใบพัดโรเตอร์และห้องตีกระแทก',
      'ตรวจเช็คโอริงและสลักล็อกลูกบล็อกที่แกนหน้า ไม่ให้หลวมหรือบิ่นแตก',
      'อัดจาระบีทนความร้อนสูงที่ชุดกระแทก Twin Hammer ทุก 3 เดือน'
    ],
    precautions: 'หลีกเลี่ยงการใช้แรงดันลมเกิน 90-100 PSI เพราะจะทำให้โครงสร้างด้านในแตกร้าว',
    recommendedOilOrSpec: 'น้ำมันปืนลมเฉพาะทาง ISO VG 32 หรือ Turbine Oil 32 (ห้ามใช้น้ำมันเบรกหรือโซเน็กซ์)',
    lastCheckedDate: undefined,
  },
  {
    id: 'tool-4',
    name: 'สแกนเนอร์ลบโค้ด & วิเคราะห์ระบบ FI (OBD / Smart Diagnostic)',
    category: 'electronic',
    categoryName: 'ระบบไฟ & วินิจฉัย',
    interval: 'ทุกสัปดาห์ & ทุก 3 เดือน',
    priority: 'medium',
    description: 'เครื่องมือเสียบสาย DLC สำหรับอ่านโค้ดความผิดปกติ ดู Data List และรีเซ็ตกล่อง ECU',
    checkSteps: [
      'ตรวจเช็คพินขั้วต่อสายแปลง DLC (Honda 4-pin, Yamaha 3/4-pin, Euro 5 6-pin) ไม่ให้งอหัก',
      'เช็คระดับแบตเตอรี่เครื่องสแกนเนอร์ และทำความสะอาดคราบฝุ่นหน้าจอสัมผัส',
      'เชื่อมต่อ Wi-Fi เพื่ออัปเดตซอฟต์แวร์เวอร์ชันล่าสุดและฐานข้อมูลรถรุ่นใหม่ๆ ทุก 3 เดือน',
      'เก็บในกระเป๋าพร้อมซองดูดความชื้น ไม่วางทิ้งตากแดดหรือใกล้ถังน้ำมันเบนซิน'
    ],
    precautions: 'ห้ามเสียบสายกลับขั้วหรือเสียบขณะระบบไฟรถมีแรงดันไฟกระชาก (เช่น ไดชาร์จจ่ายไฟเกิน 16V)',
    recommendedOilOrSpec: 'รองรับโปรโตคอล K-Line, CAN-Bus และ ISO 14230',
    lastCheckedDate: undefined,
  },
  {
    id: 'tool-5',
    name: 'เครื่องชาร์จ & ฟื้นฟูแบตเตอรี่อัจฉริยะ (Smart Battery Charger)',
    category: 'electronic',
    categoryName: 'ระบบไฟ & วินิจฉัย',
    interval: 'ทุกสัปดาห์',
    priority: 'medium',
    description: 'ใช้สำหรับชาร์จไฟ ฟื้นฟูสลายซัลเฟต และทดสอบค่า CCA แบตเตอรี่มอเตอร์ไซค์',
    checkSteps: [
      'ทำความสะอาดปากคีบขั้วบวก-ลบ (แดง/ดำ) ขัดคราบขี้เกลือและสนิมออกด้วยแปรงทองเหลือง',
      'เป่าทำความสะอาดฝุ่นที่ช่องระบายความร้อนและตรวจเช็คพัดลมระบายความร้อนว่าหมุนคล่อง',
      'ทดสอบฟังก์ชันระบบตัดไฟอัตโนมัติเมื่อชาร์จเต็ม และระบบป้องกันคีบสลับขั้ว',
      'ตรวจเช็คสายไฟ AC และสายไฟ DC ไม่ให้มีรอยฉีกขาดหรือหักงอ'
    ],
    precautions: 'อย่าวางเครื่องชาร์จบนแบตเตอรี่ขณะชาร์จ เพราะไอระเหยกรดซัลฟิวริกจะกัดแผงวงจรด้านใน',
    recommendedOilOrSpec: 'กระแสชาร์จมาตรฐาน 10% ของความจุแบต (เช่น แบต 5Ah ชาร์จที่ 0.5A - 1.0A)',
    lastCheckedDate: undefined,
  },
  {
    id: 'tool-6',
    name: 'แท่นยกลิฟท์มอเตอร์ไซค์ & สแตนด์ตั้งรถ (Hydraulic Motorcycle Lift)',
    category: 'hydraulic',
    categoryName: 'ไฮดรอลิก & โครงสร้าง',
    interval: 'ทุกสัปดาห์ / ทุกเดือน',
    priority: 'high',
    description: 'แท่นยกสำหรับยกรถจักรยานยนต์เพื่อความสะดวกและปลอดภัยในการซ่อมใต้ท้องเครื่อง',
    checkSteps: [
      'ทดสอบระบบสลักล็อคนิรภัย (Mechanical Safety Lock) ต้องลงล็อกแน่นหนาก่อนมุดทำงานเสมอ',
      'ตรวจเช็ครอยรั่วซึมของน้ำมันไฮดรอลิกบริเวณกระบอกสูบ ข้อต่อสาย และปั๊มเท้าเหยียบ',
      'อัดจาระบีที่จุดหมุนขากรรไกร แกนล้อเลื่อน และแผ่นรองล้อล็อกหน้า',
      'เช็คระดับน้ำมันไฮดรอลิกในกระบอก (เติมน้ำมันไฮดรอลิกเบอร์ 32/46 เมื่อแท่นยกลงสุด)'
    ],
    precautions: 'ห้ามทำงานใต้ท้องรถโดยไม่ใส่สลักล็อกกลไกนิรภัยเด็ดขาด เพราะแรงดันน้ำมันไฮดรอลิกอาจตกได้',
    recommendedOilOrSpec: 'น้ำมันไฮดรอลิกมาตรฐาน ISO VG 32 หรือ 46 (ห้ามใช้น้ำมันเบรกเด็ดขาด)',
    lastCheckedDate: undefined,
  },
  {
    id: 'tool-7',
    name: 'เกจวัดแรงดันน้ำมันเชื้อเพลิง (Fuel Pressure Gauge)',
    category: 'engine_test',
    categoryName: 'เครื่องมือทดสอบเครื่องยนต์',
    interval: 'ทุกครั้งก่อนและหลังใช้งาน',
    priority: 'high',
    description: 'ใช้ต่อคร่อมสายน้ำมันระหว่างถังกับหัวฉีดเพื่อวัดแรงดันปั๊มติ๊ก (มาตรฐาน 2.94 - 3.0 bar)',
    checkSteps: [
      'ตรวจเช็คโอริงยางทนน้ำมันเบนซินที่ข้อต่อสวมเร็ว ไม่ให้บวม เปื่อย หรือฉีกขาด',
      'ทดสอบกดปุ่มวาล์วระบายแรงดัน (Bleed Relief Valve) เพื่อปล่อยแรงดันตกค้างลงขวดรับ',
      'เช็คเข็มหน้าปัดเกจวัดว่ากลับมาที่ 0 bar เมื่อไม่มีแรงดัน',
      'ล้างทำความสะอาดเศษน้ำมันและเช็ดให้แห้งสนิทก่อนจัดเก็บในกล่อง'
    ],
    precautions: 'ต้องระบายแรงดันน้ำมันให้หมดก่อนปลดข้อต่อทุกครั้ง เพื่อป้องกันน้ำมันเบนซินพุ่งเข้าตา',
    recommendedOilOrSpec: 'ช่วงการวัด 0-100 PSI (0-7 bar) หน้าปัดเติมกลีเซอรีนกันเข็มสั่น',
    lastCheckedDate: undefined,
  },
  {
    id: 'tool-8',
    name: 'เกจวัดกำลังอัดกระบอกสูบ (Cylinder Compression Tester)',
    category: 'engine_test',
    categoryName: 'เครื่องมือทดสอบเครื่องยนต์',
    interval: 'ทุกครั้งที่ใช้งาน',
    priority: 'medium',
    description: 'ใช้วัดแรงอัดในห้องเผาไหม้เพื่อเช็คสภาพแหวนลูกสูบ วาล์วรั่ว หรือประเก็นแลบ',
    checkSteps: [
      'ตรวจเช็คเกลียวข้อต่อทองเหลือง (เกลียว M10 หัวเทียน C-Type, M12, M14) ไม่ให้เกลียวล้ม',
      'ตรวจเช็คโอริงยางกันรั่วที่ปลายเกลียวหัวต่อ',
      'ทดสอบวาล์วกักลมด้านใน (Schrader Valve Core) ต้องกักแรงดันไว้ได้และกดรีเซ็ตได้คล่อง',
      'ชโลมน้ำมันกันสนิมที่เกลียวข้อต่อบางๆ ก่อนเก็บเข้ากล่อง'
    ],
    precautions: 'ขันหัวต่อเข้าเกลียวรูหัวเทียนด้วยมือจนสุดเท่านั้น ห้ามใช้ประแจขันแน่นเกินจนเกลียวฝาสูบพัง',
    recommendedOilOrSpec: 'กำลังอัดปกติรถมอเตอร์ไซค์ 4 จังหวะทั่วไป 170 - 210 PSI (11.5 - 14.5 kgf/cm²)',
    lastCheckedDate: undefined,
  },
  {
    id: 'tool-9',
    name: 'เครื่องถอดยางมอเตอร์ไซค์ (Motorcycle Tire Changer)',
    category: 'pneumatic',
    categoryName: 'ระบบลม & ปั๊มลม',
    interval: 'ทุกวัน & ทุกสัปดาห์',
    priority: 'medium',
    description: 'เครื่องมือจับล็อกล้อแม็กซ์และกดขอบยางเพื่อเปลี่ยนยางนอกโดยไม่ให้แม็กซ์เป็นรอย',
    checkSteps: [
      'ตรวจเช็คแผ่นพลาสติกกันรอยที่ปากเป็ดถอดยาง (Ducking Head Protector) ไม่ให้สึกหรอจนเหล็กโผล่',
      'หยอดน้ำมันหล่อลื่นกระบอกลมที่ชุดกรองลม-ดักน้ำ (FRL Unit) ให้อยู่ในเกณฑ์',
      'ตรวจเช็คแรงหนีบของขาก้ามปูจับล้อ (Clamping Jaws) และทำความสะอาดเศษดิน/ยาง',
      'เช็คความตึงของโซ่ขับหมุนจาน และหล่อลื่นแกนสไลด์เสาแนวตั้ง'
    ],
    precautions: 'หากแผ่นพลาสติกกันรอยปากเป็ดสึกหรอ ต้องรีบเปลี่ยนทันทีเพื่อป้องกันขอบล้อแม็กซ์ลูกค้าเป็นรอย',
    recommendedOilOrSpec: 'ใช้น้ำมันไฮดรอลิกหรือน้ำมันหล่อลื่นลม ISO VG 32',
    lastCheckedDate: undefined,
  }
];

interface ToolMaintenanceModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAskAI?: (prompt: string) => void;
}

export const ToolMaintenanceModal: React.FC<ToolMaintenanceModalProps> = ({
  isOpen,
  onClose,
  onAskAI,
}) => {
  const [tools, setTools] = useState<ToolItem[]>(() => {
    try {
      const saved = localStorage.getItem('motorboy:tool_maintenance_list');
      if (saved) {
        return JSON.parse(saved);
      }
    } catch (e) {
      console.warn('Failed to load tool maintenance data', e);
    }
    return DEFAULT_TOOLS;
  });

  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [selectedTool, setSelectedTool] = useState<ToolItem | null>(tools[0]);
  const [activeTab, setActiveTab] = useState<'checklist' | 'guide'>('checklist');

  // Save to localStorage when updated
  useEffect(() => {
    try {
      localStorage.setItem('motorboy:tool_maintenance_list', JSON.stringify(tools));
    } catch (e) {
      console.warn('Failed to persist tool maintenance data', e);
    }
  }, [tools]);

  if (!isOpen) return null;

  const handleMarkChecked = (toolId: string) => {
    const todayStr = new Date().toLocaleDateString('th-TH', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });

    const updated = tools.map((t) => {
      if (t.id === toolId) {
        return {
          ...t,
          lastCheckedDate: todayStr,
        };
      }
      return t;
    });

    setTools(updated);
    if (selectedTool?.id === toolId) {
      setSelectedTool({ ...selectedTool, lastCheckedDate: todayStr });
    }
  };

  const handleResetChecklist = () => {
    if (confirm('ต้องการรีเซ็ตประวัติการตรวจเช็คเครื่องมือทั้งหมดกลับสู่ค่าเริ่มต้นใช่หรือไม่?')) {
      setTools(DEFAULT_TOOLS);
      setSelectedTool(DEFAULT_TOOLS[0]);
      localStorage.removeItem('motorboy:tool_maintenance_list');
    }
  };

  const filteredTools = tools.filter((t) => {
    const matchCat = selectedCategory === 'all' || t.category === selectedCategory;
    const matchSearch =
      t.name.toLowerCase().includes(search.toLowerCase()) ||
      t.categoryName.toLowerCase().includes(search.toLowerCase()) ||
      t.description.toLowerCase().includes(search.toLowerCase());
    return matchCat && matchSearch;
  });

  const checkedCount = tools.filter((t) => Boolean(t.lastCheckedDate)).length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/75 backdrop-blur-xs animate-fadeIn">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-4xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden text-slate-100">
        
        {/* Header */}
        <div className="p-3.5 sm:p-4 border-b border-slate-800 flex items-center justify-between bg-slate-950/70">
          <div className="flex items-center gap-2.5 sm:gap-3">
            <div className="p-2 sm:p-2.5 rounded-xl bg-amber-500/10 text-amber-400 border border-amber-500/25">
              <Wrench className="w-5 h-5 sm:w-6 sm:h-6 text-amber-400" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-bold text-sm sm:text-base text-white">
                  โหมดบำรุงรักษาเครื่องมือช่าง (Workshop Tool Care)
                </h3>
                <span className="text-[10px] bg-amber-500/20 text-amber-400 font-bold px-2 py-0.5 rounded-full border border-amber-500/30">
                  มาตรฐานอู่มืออาชีพ
                </span>
              </div>
              <p className="text-xs text-slate-400 hidden sm:block">
                ระบบตรวจเช็คประจำวัน, รอบสอบเทียบด้ามปอนด์, ไล่น้ำถังลม, หยอดน้ำมันปืนลม และคู่มือดูแลเครื่องมือ
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleResetChecklist}
              className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs text-slate-400 hover:text-white bg-slate-800/80 hover:bg-slate-800 transition cursor-pointer"
              title="รีเซ็ตสถานะการตรวจเช็ค"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>รีเซ็ต</span>
            </button>
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
              title="ปิดหน้าต่าง"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Sub-bar: Stats & Filter */}
        <div className="bg-slate-950/40 px-3.5 py-2.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2.5">
          {/* Progress tracker */}
          <div className="flex items-center gap-2 text-xs">
            <span className="text-slate-400 font-medium">สถานะการตรวจเช็คในอู่:</span>
            <div className="flex items-center gap-1.5 bg-slate-900 border border-slate-800 px-2.5 py-1 rounded-lg">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
              <span className="font-bold text-emerald-400">{checkedCount}</span>
              <span className="text-slate-500">/</span>
              <span className="font-bold text-slate-300">{tools.length} รายการ</span>
            </div>
            {checkedCount === tools.length && (
              <span className="text-[11px] font-bold text-emerald-400 bg-emerald-950/40 border border-emerald-800/40 px-2 py-0.5 rounded-md flex items-center gap-1">
                <Sparkles className="w-3 h-3" /> ครบทุกรายการแล้ว!
              </span>
            )}
          </div>

          {/* Search Box */}
          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              placeholder="ค้นหาเครื่องมือ, ปั๊มลม, ประแจ..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full bg-slate-900 border border-slate-800 focus:border-amber-500/60 rounded-xl pl-8 pr-3 py-1.5 text-xs text-slate-100 placeholder-slate-500 outline-none transition"
            />
          </div>
        </div>

        {/* Categories Bar */}
        <div className="flex items-center gap-1.5 px-3.5 py-2 overflow-x-auto no-scrollbar border-b border-slate-800 bg-slate-900/50 shrink-0 text-xs">
          {[
            { id: 'all', label: 'ทั้งหมด' },
            { id: 'pneumatic', label: '💨 ลม & ปั๊มลม' },
            { id: 'precision', label: '📐 เครื่องมือวัด/ปอนด์' },
            { id: 'electronic', label: '⚡ ไฟ & สแกนเนอร์' },
            { id: 'hydraulic', label: '🏗️ ลิฟท์ & ไฮดรอลิก' },
            { id: 'engine_test', label: '🔬 ทดสอบเครื่องยนต์' },
          ].map((cat) => (
            <button
              key={cat.id}
              onClick={() => setSelectedCategory(cat.id)}
              className={`px-3 py-1.5 rounded-lg font-bold shrink-0 transition cursor-pointer text-[11px] ${
                selectedCategory === cat.id
                  ? 'bg-amber-500 text-slate-950 shadow-xs'
                  : 'bg-slate-800/60 text-slate-400 hover:text-slate-200 hover:bg-slate-800'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        {/* Main Content Area: Left Master List + Right Detail Viewer */}
        <div className="flex-1 flex flex-col md:flex-row min-h-0 overflow-hidden">
          {/* Tool Master List (Left) */}
          <div className="w-full md:w-5/12 border-b md:border-b-0 md:border-r border-slate-800 overflow-y-auto custom-scrollbar p-2.5 space-y-2 bg-slate-950/20">
            {filteredTools.length === 0 ? (
              <div className="p-8 text-center text-slate-500 text-xs">
                ไม่พบเครื่องมือที่ค้นหา
              </div>
            ) : (
              filteredTools.map((tool) => {
                const isSelected = selectedTool?.id === tool.id;
                const isChecked = Boolean(tool.lastCheckedDate);

                return (
                  <div
                    key={tool.id}
                    onClick={() => setSelectedTool(tool)}
                    className={`p-3 rounded-xl border transition cursor-pointer text-left flex flex-col gap-1.5 ${
                      isSelected
                        ? 'bg-slate-850 border-amber-500/60 shadow-xs'
                        : 'bg-slate-900/80 border-slate-800 hover:border-slate-700 hover:bg-slate-850/50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="font-bold text-xs sm:text-sm text-slate-100 flex items-center gap-1.5">
                        <Wrench className={`w-3.5 h-3.5 shrink-0 ${isSelected ? 'text-amber-400' : 'text-slate-400'}`} />
                        <span className="line-clamp-1">{tool.name}</span>
                      </div>
                      {isChecked ? (
                        <span className="shrink-0 inline-flex items-center gap-1 text-[10px] font-bold text-emerald-400 bg-emerald-950/40 border border-emerald-800/40 px-2 py-0.5 rounded-full">
                          <CheckCircle2 className="w-3 h-3" /> เช็คแล้ว
                        </span>
                      ) : (
                        <span className="shrink-0 text-[10px] font-bold text-amber-400 bg-amber-950/40 border border-amber-800/30 px-2 py-0.5 rounded-full">
                          รอตรวจเช็ค
                        </span>
                      )}
                    </div>

                    <p className="text-[11px] text-slate-400 line-clamp-1">
                      {tool.description}
                    </p>

                    <div className="flex items-center justify-between text-[10px] text-slate-500 pt-1 border-t border-slate-800/60 font-mono">
                      <span>รอบ: {tool.interval}</span>
                      {tool.lastCheckedDate && (
                        <span className="text-emerald-400/90 font-sans">
                          ล่าสุด: {tool.lastCheckedDate}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Detail View & Action Panel (Right) */}
          {selectedTool ? (
            <div className="flex-1 flex flex-col min-h-0 overflow-y-auto custom-scrollbar bg-slate-900 p-4 sm:p-5 space-y-4">
              {/* Tool Header Card */}
              <div className="bg-slate-950/50 border border-slate-800 rounded-xl p-3.5 sm:p-4 space-y-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-amber-400 font-mono">
                      หมวด: {selectedTool.categoryName}
                    </span>
                    <h4 className="text-base sm:text-lg font-bold text-white mt-0.5">
                      {selectedTool.name}
                    </h4>
                  </div>

                  {/* Primary Action Button: Mark Checked */}
                  <button
                    onClick={() => handleMarkChecked(selectedTool.id)}
                    className={`px-3 py-1.5 rounded-xl font-bold text-xs flex items-center gap-1.5 transition cursor-pointer shadow-sm ${
                      selectedTool.lastCheckedDate
                        ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                        : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                    }`}
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>
                      {selectedTool.lastCheckedDate ? 'บันทึกเช็คซ้ำวันนี้' : '✓ ตรวจเช็คเสร็จแล้ว'}
                    </span>
                  </button>
                </div>

                <p className="text-xs text-slate-300 leading-relaxed">
                  {selectedTool.description}
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-slate-800/80 text-xs">
                  <div className="flex items-center gap-1.5 text-slate-400">
                    <Clock className="w-3.5 h-3.5 text-amber-400" />
                    <span>รอบการดูแล: </span>
                    <strong className="text-slate-200">{selectedTool.interval}</strong>
                  </div>
                  {selectedTool.lastCheckedDate ? (
                    <div className="flex items-center gap-1.5 text-emerald-400">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>ตรวจเช็คล่าสุด: </span>
                      <strong className="text-emerald-300">{selectedTool.lastCheckedDate}</strong>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5 text-amber-400/90">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      <span>ยังไม่มีประวัติการบันทึกตรวจเช็ค</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Checklist Items */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h5 className="font-bold text-xs uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-400" />
                    <span>ขั้นตอนการตรวจเช็คและบำรุงรักษา (Maintenance Checklist)</span>
                  </h5>
                  <span className="text-[11px] text-slate-500 font-mono">
                    {selectedTool.checkSteps.length} ขั้นตอน
                  </span>
                </div>

                <div className="space-y-2">
                  {selectedTool.checkSteps.map((step, idx) => (
                    <div
                      key={idx}
                      className="bg-slate-950/40 border border-slate-800/80 rounded-xl p-3 flex items-start gap-3 text-xs leading-relaxed text-slate-200"
                    >
                      <span className="w-5 h-5 rounded-full bg-amber-500/10 text-amber-400 border border-amber-500/30 flex items-center justify-center font-bold text-[10px] shrink-0 mt-0.5">
                        {idx + 1}
                      </span>
                      <span className="flex-1">{step}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Recommended Spec / Oil */}
              {selectedTool.recommendedOilOrSpec && (
                <div className="bg-sky-950/20 border border-sky-800/40 rounded-xl p-3 text-xs flex items-start gap-2.5 text-sky-200">
                  <Info className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-bold text-sky-300">สารหล่อลื่น / สเปกแนะนำ: </span>
                    <span>{selectedTool.recommendedOilOrSpec}</span>
                  </div>
                </div>
              )}

              {/* Warnings / Precautions */}
              <div className="bg-rose-950/20 border border-rose-800/40 rounded-xl p-3 text-xs flex items-start gap-2.5 text-rose-200">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold text-rose-300">ข้อควรระวังสำคัญสำหรับช่าง: </span>
                  <span>{selectedTool.precautions}</span>
                </div>
              </div>

              {/* Ask AI Helper for this Tool */}
              {onAskAI && (
                <div className="pt-2">
                  <button
                    onClick={() => {
                      onClose();
                      onAskAI(
                        `ช่างน้องซิ่ง ขอคำแนะนำวิธีบำรุงรักษาและการตรวจเช็คเครื่องมือ "${selectedTool.name}" ในอู่ซ่อมแบบละเอียดหน่อยครับ ทั้งรอบการดูแล สารหล่อลื่นที่ควรใช้ และวิธีแก้ปัญหาเมื่อเครื่องมือมีอาการผิดปกติ 🛠️`
                      );
                    }}
                    className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-amber-500/15 via-amber-600/10 to-transparent border border-amber-500/30 hover:border-amber-500/60 text-amber-300 font-bold text-xs flex items-center justify-center gap-2 transition cursor-pointer shadow-xs"
                  >
                    <Sparkles className="w-4 h-4 text-amber-400" />
                    <span>ถามช่างน้องซิ่ง AI เกี่ยวกับการดูแลและซ่อมบำรุง {selectedTool.name}</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="flex-1 flex items-center justify-center p-8 text-slate-500 text-xs">
              เลือกเครื่องมือจากรายการทางซ้ายเพื่อดูรายละเอียด
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-3 border-t border-slate-800 bg-slate-950/80 flex items-center justify-between text-xs text-slate-400">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            <span>ระบบบันทึกประวัติการบำรุงรักษาเครื่องมือช่างอัตโนมัติ (ออฟไลน์ 100%)</span>
          </div>
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white font-bold transition cursor-pointer text-xs"
          >
            ปิดหน้าต่าง
          </button>
        </div>
      </div>
    </div>
  );
};
