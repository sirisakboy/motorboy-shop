export interface ModelSpec {
  id: string;
  brand: string;
  model: string;
  keywords: string[];
  engineType: string;
  displacement: string;
  compressionRatio: string;
  oilCapacity: string;
  valveClearance: {
    inlet: string;
    exhaust: string;
  };
  sparkPlug: string;
  sparkPlugGap: string;
  commonIssues: string[];
}

export const MOTORCYCLE_DATABASE: ModelSpec[] = [
  {
    id: 'honda-wave-110i',
    brand: 'Honda',
    model: 'Honda Wave 110i',
    keywords: ['wave 110', 'เวฟ 110', 'wave110', 'เวฟ110i', 'wave110i', 'เวฟ 110i'],
    engineType: '4 จังหวะ SOHC สูบเดี่ยว ระบายความร้อนด้วยอากาศ',
    displacement: '109.17 cc',
    compressionRatio: '9.3:1 (รุ่นใหม่ 10.0:1)',
    oilCapacity: '0.8 ลิตร (เปลี่ยนถ่ายปกติ)',
    valveClearance: {
      inlet: '0.10 ± 0.02 mm',
      exhaust: '0.10 ± 0.02 mm'
    },
    sparkPlug: 'NGK CPR6EA-9 / DENSO U20EPR9',
    sparkPlugGap: '0.8 - 0.9 mm',
    commonIssues: [
      'ไฟ FI กระพริบ 7 ครั้ง (เซนเซอร์ EOT สกปรก/สายขาด)',
      'วาล์วยันเมื่อใช้งานเกิน 20,000 กม.',
      'ปั๊มติ๊กแรงดันตกทำให้สตาร์ทติดยากหรือวูบดับ',
      'โซ่ราวลิ้นหย่อน กระบอกดันโซ่เสื่อม'
    ]
  },
  {
    id: 'honda-wave-125i',
    brand: 'Honda',
    model: 'Honda Wave 125i (ปลาวาฬ / LED)',
    keywords: ['wave 125', 'เวฟ 125', 'wave125', 'เวฟ125i', 'wave125i', 'ปลาวาฬ'],
    engineType: '4 จังหวะ SOHC สูบเดี่ยว ระบายความร้อนด้วยอากาศ',
    displacement: '124.89 cc',
    compressionRatio: '9.3:1',
    oilCapacity: '0.8 ลิตร (เปลี่ยนถ่ายปกติ)',
    valveClearance: {
      inlet: '0.10 ± 0.02 mm',
      exhaust: '0.17 ± 0.02 mm'
    },
    sparkPlug: 'NGK CPR6EA-9 / CPR7EA-9',
    sparkPlugGap: '0.8 - 0.9 mm',
    commonIssues: [
      'วาล์วไอเสียยันเร็ว',
      'เรือนลิ้นเร่งสกปรกทำให้รอบเดินเบาดับ',
      'แผ่นคลัตช์ลื่นเมื่อบรรทุกหนัก',
      'ลูกปืนล้อหน้าแตกง่าย'
    ]
  },
  {
    id: 'honda-pcx-160',
    brand: 'Honda',
    model: 'Honda PCX 160 (eSP+ 4 วาล์ว)',
    keywords: ['pcx 160', 'pcx160', 'พีซีเอ็ก 160', 'pcx'],
    engineType: '4 จังหวะ eSP+ 4 วาล์ว ระบายความร้อนด้วยน้ำ',
    displacement: '156.93 cc',
    compressionRatio: '12.0:1',
    oilCapacity: '0.8 - 0.9 ลิตร (เปลี่ยนถ่ายปกติ)',
    valveClearance: {
      inlet: '0.16 ± 0.02 mm',
      exhaust: '0.25 ± 0.02 mm'
    },
    sparkPlug: 'NGK LMAR8L-9',
    sparkPlugGap: '0.8 - 0.9 mm',
    commonIssues: [
      'ชามคลัตช์หลังสั่นตอนออกตัว (คลัตช์ก้านค้าง/ฝุ่นจับ)',
      'สายพานดังเมื่อถึงระยะ 15,000 กม.',
      'ไฟกุญแจ Smart Key กระพริบ (ถ่านรีโมทอ่อน)',
      'น้ำหล่อเย็นในหม้อพักลดระดับ'
    ]
  },
  {
    id: 'honda-scoopy-i',
    brand: 'Honda',
    model: 'Honda Scoopy-i / Club12',
    keywords: ['scoopy', 'scoopy-i', 'สกู๊ปปี้', 'scoopyi'],
    engineType: '4 จังหวะ eSP สูบเดี่ยว ระบายความร้อนด้วยอากาศ',
    displacement: '109.51 cc',
    compressionRatio: '10.0:1',
    oilCapacity: '0.65 ลิตร (รุ่นโครง eSAF)',
    valveClearance: {
      inlet: '0.16 ± 0.02 mm',
      exhaust: '0.25 ± 0.02 mm'
    },
    sparkPlug: 'NGK MR9C-9N',
    sparkPlugGap: '0.8 - 0.9 mm',
    commonIssues: [
      'เม็ดตุ้มถ่วง CVT สึกเป็นเหลี่ยม',
      'ออกตัวกระตุกจากชุดคลัตช์ฝุ่นจับ',
      'หัวเทียนบอดจากระยะเดินเบาสั้น',
      'สายพานหย่อน'
    ]
  },
  {
    id: 'yamaha-grand-filano',
    brand: 'Yamaha',
    model: 'Yamaha Grand Filano Hybrid 125',
    keywords: ['grand filano', 'แกรนด์ฟีลาโน่', 'filano', 'ฟีลาโน่', 'grandfilano'],
    engineType: '4 จังหวะ Blue Core SOHC 2 วาล์ว ระบายความร้อนด้วยอากาศ',
    displacement: '124.86 cc',
    compressionRatio: '11.0:1',
    oilCapacity: '0.8 ลิตร',
    valveClearance: {
      inlet: '0.08 - 0.12 mm',
      exhaust: '0.22 - 0.26 mm'
    },
    sparkPlug: 'NGK CR6HSA',
    sparkPlugGap: '0.7 - 0.8 mm',
    commonIssues: [
      'ระบบ Smart Motor Generator ไม่ช่วยสตาร์ทเนื่องจากแบตเตอรี่ไฟต่ำกว่า 12.2V',
      'เม็ดชามสึกหรอที่ 10,000 กม.',
      'ไส้กรองอากาศตันเร็วกว่าปกติ',
      'ไฟ ABS/สแตนด์ข้างค้าง'
    ]
  },
  {
    id: 'yamaha-aerox-nmax',
    brand: 'Yamaha',
    model: 'Yamaha NMAX 155 / Aerox 155 (VVA)',
    keywords: ['nmax', 'เอนแม็ก', 'aerox', 'แอร็อก', 'aerox 155', 'nmax 155'],
    engineType: '4 จังหวะ SOHC 4 วาล์ว VVA ระบายความร้อนด้วยน้ำ',
    displacement: '155.09 cc',
    compressionRatio: '11.6:1',
    oilCapacity: '0.9 ลิตร (เปลี่ยนถ่ายปกติ)',
    valveClearance: {
      inlet: '0.10 - 0.14 mm',
      exhaust: '0.21 - 0.25 mm'
    },
    sparkPlug: 'NGK CPR8EA-9',
    sparkPlugGap: '0.8 - 0.9 mm',
    commonIssues: [
      'โค้ด 12 (Crankshaft Position Sensor / ปลั๊กมัดไฟไหม้)',
      'โซลินอยด์วาล์วแปรผัน VVA ค้าง',
      'ปั๊มน้ำรั่วหยดลงรูใต้เครื่อง',
      'ชามหน้าหลวม คลัตช์สั่น'
    ]
  }
];

export function findModelSpec(query: string): ModelSpec | null {
  if (!query) return null;
  const q = query.toLowerCase();
  for (const item of MOTORCYCLE_DATABASE) {
    if (item.keywords.some(k => q.includes(k))) {
      return item;
    }
  }
  return null;
}
