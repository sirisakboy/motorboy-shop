import type { VisualSymptomRecord } from '../../src/services/fieldSymptomService';

/** Historical synthetic seed from the old UI bundle; test-only migration fixture. */
export const legacyFieldSymptomSample: VisualSymptomRecord = {
  id: 'field-case-1',
  symptomTitle: 'เร่งสะดุด บิดวอดช่วงต้น-กลาง เหมือนน้ำมันไม่พอ (ล้างหัวฉีดแล้วไม่หาย)',
  visualObservation:
    'ถอดชุดปั๊มติ๊กออกมาพบแผ่นกรองหยาบสีดำคล้ำ มีเมือกสนิมเกาะก้นถัง และโอริงคอปั๊มติ๊กบวมปลิ้น',
  realCause:
    'เป็นเพราะกรองเบนซินในถังตัน + โอริงเรกูเลเตอร์รั่วในถัง ทำให้แรงดันตกเหลือแค่ 1.8 Bar (ปกติต้อง ~3.0 Bar) ไม่ใช่หัวฉีดตันตามทฤษฎีทั่วไป',
  practicalSolution:
    '1. เอาเกจวัดแรงดันปั๊มติ๊กจับก่อนเลย ถ้าต่ำกว่า 2.5 Bar ไม่ต้องเสียเวลาล้างลิ้นเร่งซ้ำ\n2. เปลี่ยนมอเตอร์ปั๊มติ๊ก + ผ้ากรองเบนซิน และเปลี่ยนโอริงฝาถังใหม่\n3. ดูดน้ำก้นถังออกให้หมด',
  antiForgetNote:
    'ห้ามลืม! ตอนใส่ชุดปั๊มติ๊กลงถัง ระวังก้านลูกลอยวัดระดับน้ำมันงอเด็ดขาด และต้องบิดกุญแจเปิด-ปิดไล่ลม 3 รอบก่อนสตาร์ท',
  bikeModel: 'Honda Wave 110i / Click 125i',
  customerName: 'คุณสมชาย ใจดี',
  licensePlate: '1กข 1234',
  partName: 'ชุดปั๊มน้ำมันเชื้อเพลิง (ปั๊มติ๊ก)',
  partNo: '16700-KWW-641',
  diagramTitle: 'ถังน้ำมันเชื้อเพลิง / ปั๊มติ๊ก',
  imageDataUrl:
    'https://images.unsplash.com/photo-1558981806-ec527fa84c39?auto=format&fit=crop&w=600&q=80',
  severity: 'high',
  syncedToCustomerHistory: true,
  revision: 1,
  createdAt: '2025-02-10T08:30:00.000Z',
  updatedAt: '2025-02-10T08:30:00.000Z',
};

/** Second historical synthetic seed; its exact baseline fingerprint is migrated to a tombstone too. */
export const legacyFieldSymptomSample2: VisualSymptomRecord = {
  id: 'field-case-2',
  symptomTitle: 'ออกตัวสั่นกระพือทั้งคัน มีเสียงดังกึกๆ ในแคร้งสายพานเวลาบิดออกตัว',
  visualObservation:
    'ผ่าแคร้งสายพานพบผ้าคลัตช์ 3 ก้อนหน้าสัมผัสไหม้เงาเป็นกระจก กะโหลกคลัตช์มีรอยม่วงไหม้ และเม็ดตุ้มแรงเหวี่ยงสึกเป็นเหลี่ยม',
  realCause:
    'เป็นเพราะฝุ่นผ้าคลัตช์สะสมในกะโหลก + สปริงคลัตช์ล้า ทำให้คลัตช์จับไม่เต็มหน้าและลื่นตอนออกตัว',
  practicalSolution:
    '1. ถอดชุดชามหน้า-ชามหลัง เป่าฝุ่นทำความสะอาด\n2. ใช้กระดาษทรายหยาบลูบหน้าผ้าคลัตช์ให้เปิดผิวใหม่ และขัดในกะโหลกคลัตช์\n3. เปลี่ยนเม็ดตุ้มแรงเหวี่ยงยกชุดและทาจาระบีทนความร้อนที่ร่องสไลด์ล้อปรับความเร็วหลัง (อย่าทาเยอะจนกระเด็นโดนสายพาน)',
  antiForgetNote:
    'จุดกันลืม: น็อตยึดคลัตช์หลังตัวใหญ่มีแรงสปริงดันสูง ตอนคลายต้องใช้ขาเหยียบหรือตัวกดสปริงคลัตช์ไว้ก่อนเสมอ และตอนใส่สายพานให้ดูลูกศรทิศทางหมุนเดินหน้า',
  bikeModel: 'Honda PCX160 / Click 160 / Lead 125',
  customerName: 'ลูกค้าหน้าร้าน',
  partName: 'ชุดผ้าคลัตช์ 3 ก้อน & ชามเม็ด',
  partNo: '22535-K1Z-J10',
  diagramTitle: 'ชุดขับเคลื่อนสายพาน (CVT)',
  imageDataUrl:
    'https://images.unsplash.com/photo-1568772585407-9361f9bf3a87?auto=format&fit=crop&w=600&q=80',
  severity: 'medium',
  syncedToCustomerHistory: true,
  revision: 1,
  createdAt: '2025-02-12T10:15:00.000Z',
  updatedAt: '2025-02-12T10:15:00.000Z',
};

export const legacyFieldSymptomSamples = [legacyFieldSymptomSample, legacyFieldSymptomSample2] as const;
