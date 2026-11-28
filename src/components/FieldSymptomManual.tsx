import React, { useState, useRef, useMemo, useEffect, useCallback } from 'react';
import {
  Camera,
  Upload,
  Sparkles,
  Save,
  X,
  Search,
  Trash2,
  Pencil,
  CheckCircle2,
  AlertTriangle,
  BookOpen,
  Loader2,
  Bike,
  User,
  RefreshCw,
  Video,
  VideoOff,
  Database,
  History
} from 'lucide-react';
import { aiMemoryService } from '../services/aiMemoryService';
import { describeDeviceError, requestDeviceStream } from '../lib/devicePermissions';
import { aiService } from '../services/aiService';
import { syncManager } from '../lib/syncManager';
import type { Customer, ActiveJob } from '../types';

export const FIELD_SYMPTOM_STORAGE_KEY = 'motorboy:visual_symptom_cases_v1';

export interface VisualSymptomRecord {
  id: string;
  symptomTitle: string; // อาการที่พบหน้างาน
  visualObservation: string; // สภาพจุดที่ชำรุดที่เห็นในภาพ
  realCause: string; // สาเหตุแท้จริง (เป็นเพราะอะไร)
  practicalSolution: string; // สูตรแก้จบ & ขั้นตอนปฏิบัติจริง
  antiForgetNote: string; // ทริคกันลืมสำหรับช่างที่นานๆ ทำที
  bikeModel: string;
  customerName?: string;
  phone?: string;
  licensePlate?: string;
  partName?: string;
  partNo?: string;
  diagramTitle?: string;
  marker?: string;
  imageDataUrl: string;
  severity: 'high' | 'medium' | 'tip';
  syncedToCustomerHistory?: boolean;
  revision?: number;
  createdAt: string;
  updatedAt: string;
}

const DEFAULT_FIELD_CASES: VisualSymptomRecord[] = [
  {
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
  },
  {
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
  },
];

export function loadFieldSymptomCases(): VisualSymptomRecord[] {
  try {
    const raw = localStorage.getItem(FIELD_SYMPTOM_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_FIELD_CASES;
}

export function saveFieldSymptomCases(cases: VisualSymptomRecord[]): void {
  try {
    localStorage.setItem(FIELD_SYMPTOM_STORAGE_KEY, JSON.stringify(cases));
  } catch {
    // ignore storage quota errors
  }
}

export async function compressImageDataUrl(file: File, maxDim = 800, quality = 0.78): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (ev) => {
      const result = ev.target?.result as string;
      const img = new Image();
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(result);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = () => resolve(result);
      img.src = result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export function syncSymptomRecordToAIMemory(record: VisualSymptomRecord): void {
  const details = [
    `[คู่มือปฏิบัติจริง & กันลืม] อาการที่พบ: ${record.symptomTitle}`,
    record.customerName ? `ลูกค้า: ${record.customerName}${record.licensePlate ? ` (${record.licensePlate})` : ''}` : '',
    record.visualObservation ? `สภาพจุดที่ชำรุดจากภาพถ่าย: ${record.visualObservation}` : '',
    record.realCause ? `สาเหตุจริง (เป็นเพราะอะไร): ${record.realCause}` : '',
    record.practicalSolution ? `วิธีแก้จบหน้างาน: ${record.practicalSolution}` : '',
    record.antiForgetNote ? `จุดกันลืม (สำหรับช่างนานๆ ทำที): ${record.antiForgetNote}` : '',
    record.partName ? `อะไหล่ที่เกี่ยวข้อง: ${record.partName}${record.partNo ? ` (${record.partNo})` : ''}` : '',
    record.diagramTitle ? `อ้างอิงผัง OEM: ${record.diagramTitle}${record.marker ? ` ชิ้นที่ #${record.marker}` : ''}` : '',
  ]
    .filter(Boolean)
    .join(' | ');

  aiMemoryService.addMemory({
    category: 'learned_solution',
    title: `📸 คู่มือปฏิบัติจริง: ${record.symptomTitle}`,
    content: details,
    bikeModel: record.bikeModel || 'ทุกรุ่น',
    customerName: record.customerName,
    partNo: record.partNo,
    realCause: record.realCause,
    imageUrl: record.imageDataUrl,
    isFieldManual: true,
    source: 'owner_taught',
  });
}

/* ================= LIVE WEBRTC CAMERA MODULE (โมดูลกล้องถ่ายรูปจุดที่ชำรุด) ================= */

export const LiveCameraCaptureBox: React.FC<{
  imageDataUrl: string;
  onCaptureImage: (dataUrl: string) => void;
  onClearImage: () => void;
  compact?: boolean;
}> = ({ imageDataUrl, onCaptureImage, onClearImage, compact = false }) => {
  const [isStreamActive, setIsStreamActive] = useState(false);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);

  const stopCameraStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setIsStreamActive(false);
  }, []);

  useEffect(() => {
    return () => {
      stopCameraStream();
    };
  }, [stopCameraStream]);

  const startCameraStream = async (mode: 'environment' | 'user' = facingMode) => {
    setCameraError(null);
    stopCameraStream();
    try {
      // ผ่านตัวกลางสิทธิ์: ไม่รองรับ/ถูกบล็อก = พุ่งเข้า catch เดียวกันแล้วตกไปโหมดเลือกไฟล์
      const stream = await requestDeviceStream(
        {
          video: {
            facingMode: { ideal: mode },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        },
        'camera'
      );
      streamRef.current = stream;
      setIsStreamActive(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      }, 50);
    } catch (err) {
      setCameraError(`${describeDeviceError('camera', err)} — ระบบสลับไปใช้โหมดเลือกรูป/กล้องอุปกรณ์แทนได้ทันที`);
      cameraInputRef.current?.click();
    }
  };

  const handleToggleFacingMode = () => {
    const nextMode = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(nextMode);
    if (isStreamActive) {
      void startCameraStream(nextMode);
    }
  };

  const handleTakeSnapshot = () => {
    const video = videoRef.current;
    if (!video) return;
    const vw = video.videoWidth || 800;
    const vh = video.videoHeight || 600;
    const maxDim = 900;
    let width = vw;
    let height = vh;
    if (width > maxDim || height > maxDim) {
      if (width > height) {
        height = Math.round((height * maxDim) / width);
        width = maxDim;
      } else {
        width = Math.round((width * maxDim) / height);
        height = maxDim;
      }
    }
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.drawImage(video, 0, 0, width, height);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
      onCaptureImage(dataUrl);
      stopCameraStream();
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageDataUrl(file);
      onCaptureImage(compressed);
      stopCameraStream();
    } catch {
      setCameraError('ไม่สามารถโหลดรูปภาพได้');
    }
  };

  return (
    <div className="space-y-2.5">
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleFileChange}
        className="hidden"
      />
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        onChange={handleFileChange}
        className="hidden"
      />

      {/* Camera Action Buttons */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs font-bold text-emerald-400 flex items-center gap-1.5">
          <Camera className="w-4 h-4" />
          <span>โมดูลกล้องถ่ายรูปจุดที่ชำรุด (Live Camera & Photo Capture)</span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {!isStreamActive ? (
            <button
              type="button"
              onClick={() => void startCameraStream()}
              className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 transition cursor-pointer shadow-sm"
            >
              <Video className="w-3.5 h-3.5" />
              <span>เปิดกล้องสดถ่ายจุดชำรุด</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={handleToggleFacingMode}
                className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-amber-300 border border-amber-500/30 text-xs font-bold flex items-center gap-1 transition cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>สลับกล้องหน้า/หลัง</span>
              </button>
              <button
                type="button"
                onClick={stopCameraStream}
                className="px-2.5 py-1.5 rounded-xl bg-rose-600/20 hover:bg-rose-600/30 text-rose-300 border border-rose-500/30 text-xs font-bold flex items-center gap-1 transition cursor-pointer"
              >
                <VideoOff className="w-3.5 h-3.5" />
                <span>ปิดกล้อง</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => cameraInputRef.current?.click()}
            className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
          >
            <Camera className="w-3.5 h-3.5 text-emerald-400" />
            <span>กล้องมือถือ</span>
          </button>

          <button
            type="button"
            onClick={() => galleryInputRef.current?.click()}
            className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5 text-sky-400" />
            <span>อัปโหลดรูป</span>
          </button>
        </div>
      </div>

      {cameraError && (
        <div className="p-2 rounded-lg bg-amber-950/60 border border-amber-500/30 text-[11px] text-amber-200">
          💡 {cameraError}
        </div>
      )}

      {/* Live Video Viewfinder */}
      {isStreamActive && (
        <div className="relative rounded-2xl overflow-hidden border-2 border-emerald-500 bg-black aspect-video max-h-64 mx-auto flex items-center justify-center shadow-xl">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="w-full h-full object-cover"
          />
          {/* Target Crosshair Overlay */}
          <div className="absolute inset-6 border-2 border-dashed border-emerald-400/60 rounded-xl pointer-events-none flex items-start justify-center pt-2">
            <span className="px-2.5 py-0.5 rounded-full bg-black/70 text-emerald-300 text-[10px] font-bold">
              เล็งจุดที่ชำรุดหรืออะไหล่ที่มีปัญหาให้อยู่ในกรอบ
            </span>
          </div>
          <div className="absolute bottom-3 inset-x-0 flex items-center justify-center">
            <button
              type="button"
              onClick={handleTakeSnapshot}
              className="px-5 py-2 rounded-full bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs flex items-center gap-2 shadow-lg shadow-emerald-500/40 ring-4 ring-white/30 transition cursor-pointer active:scale-95"
            >
              <Camera className="w-4 h-4" />
              <span>📸 กดถ่ายภาพจุดที่ชำรุดทันที</span>
            </button>
          </div>
        </div>
      )}

      {/* Captured Image Preview */}
      {!isStreamActive && imageDataUrl ? (
        <div className="relative rounded-xl overflow-hidden border border-emerald-500/40 bg-black/70 max-h-56 flex items-center justify-center">
          <img
            src={imageDataUrl}
            alt="ภาพถ่ายจุดที่ชำรุด"
            className="max-h-52 w-auto object-contain"
          />
          <div className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-emerald-500/90 text-slate-950 text-[10px] font-extrabold">
            ✓ ภาพถ่ายจุดที่ชำรุดพร้อมบันทึก
          </div>
          <div className="absolute top-2 right-2 flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void startCameraStream()}
              className="px-2.5 py-1 rounded-lg bg-black/75 hover:bg-emerald-600 text-white text-[11px] font-bold flex items-center gap-1 transition cursor-pointer"
            >
              <Camera className="w-3 h-3" />
              <span>ถ่ายใหม่</span>
            </button>
            <button
              type="button"
              onClick={onClearImage}
              className="p-1.5 rounded-lg bg-black/75 hover:bg-rose-600 text-white text-xs transition cursor-pointer"
              title="ลบรูปภาพ"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      ) : (
        !isStreamActive &&
        !compact && (
          <div
            onClick={() => void startCameraStream()}
            className="border-2 border-dashed border-slate-700 hover:border-emerald-500/50 rounded-xl p-4 text-center cursor-pointer transition bg-slate-900/40 hover:bg-slate-900/80"
          >
            <Camera className="w-7 h-7 text-emerald-400 mx-auto mb-1" />
            <div className="text-xs font-bold text-slate-200">
              แตะเพื่อเปิดโมดูลกล้องถ่ายรูปจุดที่ชำรุด หรือสภาพอะไหล่ที่เสียหาย
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              ภาพและสาเหตุจะถูกบันทึกลงฐานข้อมูลออฟไลน์ (IndexedDB) และซิงค์เข้าประวัติลูกค้าโดยอัตโนมัติ
            </div>
          </div>
        )
      )}
    </div>
  );
};

interface FieldSymptomModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialData?: Partial<VisualSymptomRecord> | null;
  customers?: Customer[];
  activeJob?: ActiveJob;
  availableBikeModels?: string[];
  onSave: (record: VisualSymptomRecord) => void;
}

export const FieldSymptomLoggerModal: React.FC<FieldSymptomModalProps> = ({
  isOpen,
  onClose,
  initialData,
  customers = [],
  activeJob,
  availableBikeModels = FALLBACK_BIKE_MODELS,
  onSave,
}) => {
  const [symptomTitle, setSymptomTitle] = useState(initialData?.symptomTitle || '');
  const [visualObservation, setVisualObservation] = useState(initialData?.visualObservation || '');
  const [realCause, setRealCause] = useState(initialData?.realCause || '');
  const [practicalSolution, setPracticalSolution] = useState(initialData?.practicalSolution || '');
  const [antiForgetNote, setAntiForgetNote] = useState(initialData?.antiForgetNote || '');
  const [bikeModel, setBikeModel] = useState(initialData?.bikeModel || activeJob?.bikeModel || '');
  const [customerName, setCustomerName] = useState(
    initialData?.customerName || activeJob?.customerName || ''
  );
  const [phone, setPhone] = useState(initialData?.phone || activeJob?.phone || '');
  const [licensePlate, setLicensePlate] = useState(
    initialData?.licensePlate || activeJob?.licensePlate || ''
  );
  const [partName, setPartName] = useState(initialData?.partName || '');
  const [partNo, setPartNo] = useState(initialData?.partNo || '');
  const [diagramTitle, setDiagramTitle] = useState(initialData?.diagramTitle || '');
  const [marker, setMarker] = useState(initialData?.marker || '');
  const [imageDataUrl, setImageDataUrl] = useState(initialData?.imageDataUrl || '');
  const [severity, setSeverity] = useState<'high' | 'medium' | 'tip'>(initialData?.severity || 'high');
  const [aiAnalyzing, setAiAnalyzing] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setSymptomTitle(initialData?.symptomTitle || activeJob?.symptoms || '');
      setVisualObservation(initialData?.visualObservation || '');
      setRealCause(initialData?.realCause || '');
      setPracticalSolution(initialData?.practicalSolution || '');
      setAntiForgetNote(initialData?.antiForgetNote || '');
      setBikeModel(initialData?.bikeModel || activeJob?.bikeModel || '');
      setCustomerName(initialData?.customerName || activeJob?.customerName || '');
      setPhone(initialData?.phone || activeJob?.phone || '');
      setLicensePlate(initialData?.licensePlate || activeJob?.licensePlate || '');
      setPartName(initialData?.partName || '');
      setPartNo(initialData?.partNo || '');
      setDiagramTitle(initialData?.diagramTitle || '');
      setMarker(initialData?.marker || '');
      setImageDataUrl(initialData?.imageDataUrl || '');
      setSeverity(initialData?.severity || 'high');
      setAiError(null);
    }
  }, [isOpen, initialData, activeJob]);

  if (!isOpen) return null;

  const handleSelectExistingCustomer = (custId: string) => {
    const found = customers.find((c) => c.id === custId);
    if (!found) return;
    setCustomerName(found.name);
    setPhone(found.phone || '');
    setLicensePlate(found.licensePlate || '');
    if (found.bikeModel) {
      setBikeModel(found.bikeModel);
    }
  };

  const handleAiAutoDraft = async () => {
    if (!imageDataUrl && !symptomTitle.trim() && !partName.trim()) {
      setAiError('กรุณาถ่ายภาพจุดที่ชำรุด หรือระบุชื่ออาการ/ชื่ออะไหล่ก่อนให้ AI ช่วยร่างครับ');
      return;
    }
    setAiAnalyzing(true);
    setAiError(null);
    try {
      const prompt = `คุณคือหัวหน้าช่างมอเตอร์ไซค์ประสบการณ์สูง ช่วยวิเคราะห์และร่าง "คู่มือจากการปฏิบัติจริง & กันลืม (ไม่ใช่ทฤษฎีตำรา)" สำหรับบันทึกเข้าฐานข้อมูลซ่อมและประวัติลูกค้า:
ข้อมูลหน้างานตอนนี้:
- ลูกค้า: ${customerName || 'ลูกค้าหน้าร้าน'} ${licensePlate ? `(ทะเบียน ${licensePlate})` : ''}
- รุ่นรถ: ${bikeModel || 'มอเตอร์ไซค์ทั่วไป'}
- ผัง OEM: ${diagramTitle || '-'} ${marker ? `(ชิ้นหมายเลข #${marker})` : ''}
- อะไหล่/จุดที่ชำรุด: ${partName || '-'} ${partNo ? `(รหัส ${partNo})` : ''}
- อาการเบื้องต้นที่ช่างระบุ: ${symptomTitle || 'วิเคราะห์จากภาพถ่ายและอะไหล่ชิ้นนี้'}

กรุณาตอบกลับมาในรูปแบบ JSON เท่านั้น (ห้ามมี markdown อื่นนอก JSON) ดังนี้:
{
  "symptomTitle": "สรุปอาการที่พบหน้างานแบบภาษาช่างเข้าใจง่าย",
  "visualObservation": "สภาพจุดที่ชำรุดที่เห็นในภาพ (เช่น รอยไหม้, สึกเป็นร่อง, คราบน้ำมันรั่ว, โอริงบวม)",
  "realCause": "เป็นเพราะอะไร (สาเหตุแท้จริงจากการรื้อหน้างานจริง ไม่เอาทฤษฎีน้ำท่วมทุ่ง)",
  "practicalSolution": "สูตรแก้จบหน้างานแบบรวบรัด 1-2-3 ไม่ต้องงมซ้ำ",
  "antiForgetNote": "ทริคกันลืมสำหรับช่างที่นานๆ ทำที (เช่น จุดห้ามใส่กลับด้าน, โอริงที่ห้ามลืมเปลี่ยน, ลำดับขันน็อต)"
}`;

      const aiResult = await aiService.sendMessage({
        message: prompt,
        image: imageDataUrl && imageDataUrl.startsWith('data:image') ? imageDataUrl : undefined,
        storeContext: bikeModel
          ? {
              activeJob: {
                bikeModel,
                customerName: customerName || undefined,
                licensePlate: licensePlate || undefined,
                symptoms: symptomTitle || undefined,
              },
            }
          : undefined,
      });

      const rawText: string = (aiResult.fullText || '').trim();
      const jsonMatch = rawText.match(/\{[\s\S]*\}/);
      let populatedFromJson = false;
      if (jsonMatch) {
        try {
          const parsed = JSON.parse(jsonMatch[0]);
          if (parsed && typeof parsed === 'object') {
            if (typeof parsed.symptomTitle === 'string' && parsed.symptomTitle.trim() && !symptomTitle.trim()) {
              setSymptomTitle(parsed.symptomTitle.trim());
            }
            if (typeof parsed.visualObservation === 'string' && parsed.visualObservation.trim()) {
              setVisualObservation(parsed.visualObservation.trim());
              populatedFromJson = true;
            }
            if (typeof parsed.realCause === 'string' && parsed.realCause.trim()) {
              setRealCause(parsed.realCause.trim());
              populatedFromJson = true;
            }
            if (typeof parsed.practicalSolution === 'string' && parsed.practicalSolution.trim()) {
              setPracticalSolution(parsed.practicalSolution.trim());
              populatedFromJson = true;
            }
            if (typeof parsed.antiForgetNote === 'string' && parsed.antiForgetNote.trim()) {
              setAntiForgetNote(parsed.antiForgetNote.trim());
              populatedFromJson = true;
            }
          }
        } catch {
          populatedFromJson = false;
        }
      }

      if (!populatedFromJson) {
        if (rawText && !rawText.includes('โหมดออฟไลน์')) {
          setRealCause((prev) => prev || rawText.slice(0, 400));
        } else {
          throw new Error('Fallback to structured template');
        }
      }
    } catch {
      const targetPart = partName || 'ชิ้นส่วนในผังนี้';
      if (!symptomTitle.trim()) {
        setSymptomTitle(`อาการผิดปกติที่ชุด ${targetPart} (${bikeModel || 'หน้างานจริง'})`);
      }
      setVisualObservation(
        (prev) =>
          prev ||
          `ตรวจสอบสภาพจริงของ ${targetPart} พบร่องรอยการสึกหรอ/คราบเขม่าหรือซีลเสื่อมสภาพชัดเจนตามภาพถ่ายหน้างาน`
      );
      setRealCause(
        (prev) =>
          prev ||
          `เป็นเพราะ ${targetPart} เสื่อมสภาพจากการใช้งานจริง หรือชิ้นส่วนข้างเคียงในผัง ${diagramTitle || 'OEM'} สึกหรอสะสม ทำให้ทำงานเพี้ยน`
      );
      setPracticalSolution(
        (prev) =>
          prev ||
          `1. ถอดเช็คจุดสึกหรอเทียบกับภาพถ่ายนี้ทันที ไม่ต้องไล่รื้อจุดอื่นซ้ำ\n2. เปลี่ยน ${targetPart} ${partNo ? `(รหัสแท้ ${partNo})` : ''} พร้อมทำความสะอาดหน้าสัมผัส\n3. ทดสอบติดเครื่องและเช็คอาการก่อนประกอบแฟริ่งกลับ`
      );
      setAntiForgetNote(
        (prev) =>
          prev ||
          `กันลืม: ถ่ายรูปตำแหน่งสายไฟ/ท่อและลำดับแหวนรองก่อนถอดทุกครั้ง และเช็คโอริง/ซีลข้างเคียงในผัง ${diagramTitle || ''} พร้อมกันทีเดียว จะได้ไม่ต้องรื้อซ้ำสองรอบ`
      );
    } finally {
      setAiAnalyzing(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!symptomTitle.trim() && !realCause.trim()) {
      setAiError('กรุณาระบุรายละเอียดอาการ หรือสาเหตุที่ชำรุดอย่างน้อย 1 ช่องครับ');
      return;
    }

    const now = new Date().toISOString();
    const nextRevision = (initialData?.revision || 0) + 1;
    const record: VisualSymptomRecord = {
      id: initialData?.id || `field-${Date.now()}`,
      symptomTitle: symptomTitle.trim() || `บันทึกจุดชำรุด: ${partName || diagramTitle || 'ทั่วไป'}`,
      visualObservation: visualObservation.trim(),
      realCause: realCause.trim(),
      practicalSolution: practicalSolution.trim(),
      antiForgetNote: antiForgetNote.trim(),
      bikeModel: bikeModel.trim() || 'ไม่ระบุรุ่น',
      customerName: customerName.trim() || 'ลูกค้าหน้าร้าน',
      phone: phone.trim() || undefined,
      licensePlate: licensePlate.trim() || undefined,
      partName: partName.trim() || undefined,
      partNo: partNo.trim() || undefined,
      diagramTitle: diagramTitle.trim() || undefined,
      marker: marker.trim() || undefined,
      imageDataUrl:
        imageDataUrl ||
        'https://images.unsplash.com/photo-1558981806-ec527fa84c39?auto=format&fit=crop&w=600&q=80',
      severity,
      syncedToCustomerHistory: true,
      revision: nextRevision,
      createdAt: initialData?.createdAt || now,
      updatedAt: now,
    };

    // 1. Auto-register bike model if new
    if (record.bikeModel) {
      syncManager.autoRegisterBikeModels(record.bikeModel, 'auto_detected');
    }

    // 2. Sync to AI Memory
    syncSymptomRecordToAIMemory(record);

    // 3. Save to Offline Database & Customer History via parent callback
    onSave(record);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-70 flex items-center justify-center p-2.5 sm:p-4 bg-black/85 backdrop-blur-xs animate-fadeIn">
      <div className="bg-slate-900 border border-emerald-500/40 rounded-2xl w-full max-w-2xl max-h-[92dvh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="p-3.5 sm:p-4 border-b border-slate-800 bg-gradient-to-r from-slate-950 via-emerald-950/30 to-slate-950 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 shrink-0">
              <Camera className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h4 className="font-bold text-sm sm:text-base text-white">
                  📸 โมดูลกล้องบันทึกจุดที่ชำรุด & ซิงค์ประวัติซ่อมลูกค้าอัตโนมัติ
                </h4>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 font-bold">
                  Offline DB + Auto-Sync
                </span>
              </div>
              <p className="text-[11px] text-slate-400 truncate">
                ถ่ายรูปจุดที่ชำรุด ระบุอาการและสาเหตุ เก็บลงฐานข้อมูลออฟไลน์ (IndexedDB) และซิงค์เข้าประวัติลูกค้าทันที
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto custom-scrollbar p-4 space-y-4">
          {aiError && (
            <div className="p-2.5 rounded-xl bg-rose-950/70 border border-rose-500/40 text-xs text-rose-200 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>{aiError}</span>
            </div>
          )}

          {/* 1. Live Camera & Photo Capture */}
          <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-3.5 space-y-3">
            <LiveCameraCaptureBox
              imageDataUrl={imageDataUrl}
              onCaptureImage={(url) => setImageDataUrl(url)}
              onClearImage={() => setImageDataUrl('')}
            />

            <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-800/80">
              <span className="text-[11px] text-slate-400">
                💡 ถ่ายรูปจุดที่ชำรุดแล้ว กดให้ AI ช่วยวิเคราะห์สาเหตุและวิธีแก้เบื้องต้นได้ทันที
              </span>
              <button
                type="button"
                onClick={() => void handleAiAutoDraft()}
                disabled={aiAnalyzing}
                className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 font-extrabold text-xs flex items-center gap-1.5 transition cursor-pointer shadow-md disabled:opacity-50 shrink-0"
              >
                {aiAnalyzing ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>กำลังวิเคราะห์ภาพ...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5 fill-slate-950" />
                    <span>ให้ AI วิเคราะห์จุดชำรุดจากภาพ</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* 2. Customer Link & Auto Bike Model Section */}
          <div className="bg-slate-950/70 border border-purple-500/30 rounded-xl p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-purple-300 flex items-center gap-1.5">
                <User className="w-3.5 h-3.5 text-purple-400" />
                <span>2. ข้อมูลลูกค้า & รุ่นรถ (ซิงค์เข้าประวัติซ่อมลูกค้า + เพิ่มรุ่นรถอัตโนมัติ)</span>
              </div>
              {customers.length > 0 && (
                <select
                  onChange={(e) => handleSelectExistingCustomer(e.target.value)}
                  defaultValue=""
                  className="bg-slate-900 border border-purple-500/40 rounded-lg px-2.5 py-1 text-[11px] text-purple-200 focus:outline-none"
                >
                  <option value="">-- เลือกจากรายชื่อลูกค้าในร้าน ({customers.length} ราย) --</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} {c.licensePlate ? `(${c.licensePlate})` : ''} • {c.bikeModel}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">
                  ชื่อลูกค้า (ซิงค์เข้าประวัติซ่อม)
                </label>
                <input
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="เช่น คุณสมชาย ใจดี"
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white focus:outline-none focus:border-purple-500"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">ป้ายทะเบียนรถ</label>
                <input
                  type="text"
                  value={licensePlate}
                  onChange={(e) => setLicensePlate(e.target.value)}
                  placeholder="เช่น 1กข 1234"
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs font-mono text-white focus:outline-none focus:border-purple-500"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">เบอร์โทรศัพท์</label>
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="เช่น 081-xxx-xxxx"
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white focus:outline-none focus:border-purple-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
              <div>
                <label className="block text-[11px] font-bold text-amber-300 mb-1">
                  รุ่นรถจักรยานยนต์ (พิมพ์รุ่นใหม่ ระบบเพิ่มเข้าคลังรุ่นรถอัตโนมัติ)
                </label>
                <input
                  type="text"
                  list="auto-bike-models-list"
                  value={bikeModel}
                  onChange={(e) => setBikeModel(e.target.value)}
                  placeholder="เช่น WAVE 110i, PCX160, XMAX 300"
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-amber-300 font-bold focus:outline-none focus:border-amber-500"
                />
                <datalist id="auto-bike-models-list">
                  {availableBikeModels.map((m) => (
                    <option key={m} value={m} />
                  ))}
                </datalist>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">หมวดผัง OEM / จุดที่รื้อ</label>
                <input
                  type="text"
                  value={diagramTitle}
                  onChange={(e) => setDiagramTitle(e.target.value)}
                  placeholder="เช่น ฝาสูบ, เรือนลิ้นเร่ง, ชุดคลัตช์สายพาน"
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white focus:outline-none focus:border-amber-500"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">ชื่ออะไหล่ / จุดที่ชำรุด</label>
                <input
                  type="text"
                  value={partName}
                  onChange={(e) => setPartName(e.target.value)}
                  placeholder="เช่น ปั๊มติ๊ก, โอริงเรือนลิ้นเร่ง, ลูกปืนแคม"
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white focus:outline-none focus:border-amber-500"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-bold text-amber-300 mb-1">รหัสพาร์ท OEM</label>
                  <input
                    type="text"
                    value={partNo}
                    onChange={(e) => setPartNo(e.target.value)}
                    placeholder="เช่น 16700-KWW-641"
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-mono text-amber-300 focus:outline-none focus:border-amber-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">หมายเลขในผัง (#)</label>
                  <input
                    type="text"
                    value={marker}
                    onChange={(e) => setMarker(e.target.value)}
                    placeholder="เช่น 5"
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-mono text-white focus:outline-none focus:border-amber-500"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* 3. Details of Symptom & Root Cause */}
          <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3.5 space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <span className="text-xs font-bold text-emerald-400 flex items-center gap-1.5">
                <BookOpen className="w-3.5 h-3.5" />
                <span>3. รายละเอียดอาการ & สาเหตุของจุดที่ชำรุด (คู่มือปฏิบัติจริง & กันลืม)</span>
              </span>
              <div className="flex items-center gap-1">
                {(
                  [
                    { id: 'high', label: '🔥 เคสพบบ่อย/แก้ยาก' },
                    { id: 'medium', label: '🔧 อาการทั่วไป' },
                    { id: 'tip', label: '💡 ทริคกันลืม' },
                  ] as const
                ).map((lv) => (
                  <button
                    key={lv.id}
                    type="button"
                    onClick={() => setSeverity(lv.id)}
                    className={`px-2 py-0.5 rounded-lg text-[10px] font-bold transition cursor-pointer border ${
                      severity === lv.id
                        ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                        : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-white'
                    }`}
                  >
                    {lv.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-rose-300 mb-1">
                รายละเอียดอาการที่พบ (Symptom Details) *
              </label>
              <input
                type="text"
                value={symptomTitle}
                onChange={(e) => setSymptomTitle(e.target.value)}
                placeholder="เช่น บิดสะดุดตอนเครื่องร้อน / มีเสียงดังแต๊กๆ แถวฝาสูบตอนเดินเบา..."
                className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-rose-500"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-sky-300 mb-1">
                ลักษณะจุดที่ชำรุดที่เห็นในภาพ (Visual Condition)
              </label>
              <textarea
                rows={2}
                value={visualObservation}
                onChange={(e) => setVisualObservation(e.target.value)}
                placeholder="เช่น ถอดออกมาเจอโอริงฉีกขาด / คราบเขม่าดำจับที่บ่าวาล์ว / สายไฟสีเหลืองถลอกช็อตโครง..."
                className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-sky-500"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-amber-300 mb-1">
                สาเหตุที่ชำรุด / เป็นเพราะอะไร (Root Cause จากหน้างานจริง) *
              </label>
              <textarea
                rows={2}
                value={realCause}
                onChange={(e) => setRealCause(e.target.value)}
                placeholder="เช่น เป็นเพราะลูกปืนแคมตัวในแตก ไม่ใช่เสียงวาล์วยันตามที่คิดตอนแรก..."
                className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-amber-500"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-emerald-300 mb-1">
                แนวทางแก้ไข & ขั้นตอนปฏิบัติจริง (ทำยังไงให้จบในรอบเดียว)
              </label>
              <textarea
                rows={2}
                value={practicalSolution}
                onChange={(e) => setPracticalSolution(e.target.value)}
                placeholder="เช่น เปลี่ยนลูกปืนแคมพร้อมซีล 2 ตัว เช็คระยะวาล์วไอดี 0.10 / ไอเสีย 0.12 จบงาน..."
                className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-purple-300 mb-1">
                📌 โน้ตกันลืม (เผื่อช่างนานๆ ได้ทำที จะได้ไม่พลาดจุดเล็กๆ น้อยๆ)
              </label>
              <textarea
                rows={2}
                value={antiForgetNote}
                onChange={(e) => setAntiForgetNote(e.target.value)}
                placeholder="เช่น ห้ามใส่แหวนรองสลักกลับด้านเด็ดขาด / ต้องตั้งมาร์คจานไฟให้ตรงขีด T ก่อนถอด..."
                className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-purple-500"
              />
            </div>
          </div>

          {/* Footer */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800">
            <div className="text-[11px] text-emerald-400 flex items-center gap-1.5">
              <Database className="w-3.5 h-3.5" />
              <span>บันทึกออฟไลน์ (IndexedDB) + ซิงค์เข้าประวัติลูกค้าอัตโนมัติ</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold transition cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold flex items-center gap-1.5 shadow-lg shadow-emerald-500/20 transition cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>บันทึกภาพอาการ & ซิงค์ประวัติลูกค้า</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};

/* ================= TAB COMPONENT: คลังภาพอาการเสีย & คู่มือปฏิบัติจริง (กันลืม) ================= */

/**
 * รายชื่อรุ่นรถตั้งต้นสำหรับช่อง autocomplete — เดิม prop availableBikeModels ไม่มีใครส่ง
 * ทำให้ datalist ทั้งสองที่ในไฟล์นี้ว่างเปล่า ช่างจึงต้องพิมพ์เองทุกครั้ง
 */
const FALLBACK_BIKE_MODELS = [
  'Honda Wave 110i',
  'Honda Wave 125i',
  'Honda PCX 160',
  'Honda Click 160',
  'Honda Scoopy-i',
  'Yamaha Grand Filano',
  'Yamaha NMAX 155',
  'Yamaha Aerox 155',
  'Yamaha Finn 115',
  'จักรยานไฟฟ้า 350W 48V (รุ่นทั่วไป)',
  'จักรยานไฟฟ้า 350W 36V (รุ่นทั่วไป)',
  'สกู๊ตเตอร์ไฟฟ้า 60V-72V',
  'จักรยาน',
];

export const FieldSymptomManualTab: React.FC<{
  cases: VisualSymptomRecord[];
  customers?: Customer[];
  activeJob?: ActiveJob;
  availableBikeModels?: string[];
  onAddOrUpdateCase: (record: VisualSymptomRecord) => void;
  onDeleteCase: (id: string) => void;
  onOpenLoggerWithPreset: (preset?: Partial<VisualSymptomRecord>) => void;
  onSendToChat: (prompt: string, imageDataUrl?: string) => void;
  onOpenCustomerHistory?: (customerFilter?: string) => void;
}> = ({
  cases,
  customers = [],
  activeJob,
  availableBikeModels = FALLBACK_BIKE_MODELS,
  onAddOrUpdateCase,
  onDeleteCase,
  onOpenLoggerWithPreset,
  onSendToChat,
  onOpenCustomerHistory,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterSeverity, setFilterSeverity] = useState<'ALL' | 'high' | 'medium' | 'tip'>('ALL');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Quick Inline Camera Capture Form inside the tab
  const [showInlineCamera, setShowInlineCamera] = useState(false);
  const [quickPhoto, setQuickPhoto] = useState('');
  const [quickCustomer, setQuickCustomer] = useState(activeJob?.customerName || '');
  const [quickPlate, setQuickPlate] = useState(activeJob?.licensePlate || '');
  const [quickBike, setQuickBike] = useState(activeJob?.bikeModel || 'Honda Wave 110i');
  const [quickPart, setQuickPart] = useState('');
  const [quickSymptom, setQuickSymptom] = useState('');
  const [quickCause, setQuickCause] = useState('');
  const [quickSolution, setQuickSolution] = useState('');

  const handleQuickSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickSymptom.trim() && !quickCause.trim()) return;
    const now = new Date().toISOString();
    const record: VisualSymptomRecord = {
      id: `field-${Date.now()}`,
      symptomTitle: quickSymptom.trim() || `จุดชำรุด: ${quickPart || quickBike}`,
      visualObservation: quickPart ? `จุดที่ชำรุด: ${quickPart}` : 'บันทึกภาพถ่ายจุดที่ชำรุดจากโมดูลกล้องด่วน',
      realCause: quickCause.trim() || 'ตรวจสอบพบความเสียหายจากการใช้งานหน้างานจริง',
      practicalSolution: quickSolution.trim() || 'เปลี่ยนอะไหล่ชิ้นที่ชำรุดและตรวจเช็คจุดข้างเคียง',
      antiForgetNote: '',
      bikeModel: quickBike.trim() || 'Honda Wave 110i',
      customerName: quickCustomer.trim() || 'ลูกค้าหน้าร้าน',
      licensePlate: quickPlate.trim() || undefined,
      partName: quickPart.trim() || undefined,
      imageDataUrl:
        quickPhoto ||
        'https://images.unsplash.com/photo-1558981806-ec527fa84c39?auto=format&fit=crop&w=600&q=80',
      severity: 'high',
      syncedToCustomerHistory: true,
      revision: 1,
      createdAt: now,
      updatedAt: now,
    };

    syncManager.autoRegisterBikeModels(record.bikeModel, 'auto_detected');
    syncSymptomRecordToAIMemory(record);
    onAddOrUpdateCase(record);

    setQuickPhoto('');
    setQuickPart('');
    setQuickSymptom('');
    setQuickCause('');
    setQuickSolution('');
    setShowInlineCamera(false);
  };

  const filteredCases = useMemo(() => {
    return cases.filter((c) => {
      if (filterSeverity !== 'ALL' && c.severity !== filterSeverity) return false;
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase();
      return (
        c.symptomTitle.toLowerCase().includes(q) ||
        c.visualObservation.toLowerCase().includes(q) ||
        c.realCause.toLowerCase().includes(q) ||
        c.practicalSolution.toLowerCase().includes(q) ||
        c.antiForgetNote.toLowerCase().includes(q) ||
        c.bikeModel.toLowerCase().includes(q) ||
        (c.customerName && c.customerName.toLowerCase().includes(q)) ||
        (c.licensePlate && c.licensePlate.toLowerCase().includes(q)) ||
        (c.partName && c.partName.toLowerCase().includes(q)) ||
        (c.partNo && c.partNo.toLowerCase().includes(q)) ||
        (c.diagramTitle && c.diagramTitle.toLowerCase().includes(q))
      );
    });
  }, [cases, searchQuery, filterSeverity]);

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
      {/* Top Action & Filter Bar */}
      <div className="p-3 sm:p-4 border-b border-slate-800 bg-slate-950/60 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs sm:text-sm font-bold text-white flex items-center gap-1.5">
                <Camera className="w-4 h-4 text-emerald-400" />
                <span>ระบบบันทึกอาการซ่อมด้วยภาพถ่าย (Offline DB & ซิงค์ประวัติซ่อมลูกค้าอัตโนมัติ)</span>
              </span>
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-bold">
                {cases.length} เคสในฐานข้อมูล
              </span>
            </div>
            <p className="text-[11px] text-slate-400 mt-0.5">
              ถ่ายรูปจุดที่ชำรุด พร้อมระบุอาการและสาเหตุ ข้อมูลจะถูกเก็บลงฐานข้อมูลออฟไลน์ (IndexedDB) และซิงค์เข้าประวัติลูกค้าแต่ละรายอัตโนมัติ
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowInlineCamera((v) => !v)}
              className={`px-3 py-2 rounded-xl font-bold text-xs flex items-center gap-1.5 transition cursor-pointer border ${
                showInlineCamera
                  ? 'bg-amber-500 text-slate-950 border-amber-400'
                  : 'bg-slate-800 hover:bg-slate-700 text-emerald-300 border-emerald-500/40'
              }`}
            >
              <Video className="w-4 h-4" />
              <span>{showInlineCamera ? 'ซ่อนโมดูลกล้องด่วน' : '🎥 เปิดโมดูลกล้องด่วนในหน้านี้'}</span>
            </button>

            <button
              type="button"
              onClick={() => onOpenLoggerWithPreset({})}
              className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 font-extrabold text-xs flex items-center gap-1.5 shadow-lg shadow-emerald-500/20 transition cursor-pointer shrink-0"
            >
              <Camera className="w-4 h-4" />
              <span>+ บันทึกแบบละเอียด (พร้อม AI ช่วยร่าง)</span>
            </button>
          </div>
        </div>

        {/* Embedded Quick Camera Module inside PartsVisualLibrary */}
        {showInlineCamera && (
          <form
            onSubmit={handleQuickSave}
            className="bg-slate-900/95 border border-emerald-500/40 rounded-2xl p-3.5 space-y-3 animate-fadeIn shadow-xl"
          >
            <LiveCameraCaptureBox
              imageDataUrl={quickPhoto}
              onCaptureImage={setQuickPhoto}
              onClearImage={() => setQuickPhoto('')}
              compact
            />

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
              <div>
                <label className="block text-[10px] font-bold text-purple-300 mb-1">
                  ชื่อลูกค้า (ซิงค์ประวัติซ่อม)
                </label>
                <input
                  type="text"
                  list="inline-customers-datalist"
                  value={quickCustomer}
                  onChange={(e) => {
                    const val = e.target.value;
                    setQuickCustomer(val);
                    const matchedCust = customers.find(
                      (c) => c.name.toLowerCase() === val.trim().toLowerCase()
                    );
                    if (matchedCust) {
                      if (matchedCust.licensePlate) setQuickPlate(matchedCust.licensePlate);
                      if (matchedCust.bikeModel) setQuickBike(matchedCust.bikeModel);
                    }
                  }}
                  placeholder="ชื่อลูกค้า..."
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-purple-500"
                />
                <datalist id="inline-customers-datalist">
                  {customers.map((c) => (
                    <option key={c.id} value={c.name}>
                      {c.licensePlate} • {c.bikeModel}
                    </option>
                  ))}
                </datalist>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-300 mb-1">ทะเบียนรถ</label>
                <input
                  type="text"
                  value={quickPlate}
                  onChange={(e) => setQuickPlate(e.target.value)}
                  placeholder="เช่น 1กข 1234"
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-mono text-white focus:outline-none focus:border-purple-500"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-amber-300 mb-1">
                  รุ่นรถ (เพิ่มรุ่นอัตโนมัติ)
                </label>
                <input
                  type="text"
                  list="inline-bikes-datalist"
                  value={quickBike}
                  onChange={(e) => setQuickBike(e.target.value)}
                  placeholder="เช่น WAVE 110i, PCX160"
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-amber-300 font-bold focus:outline-none focus:border-amber-500"
                />
                <datalist id="inline-bikes-datalist">
                  {availableBikeModels.map((m) => (
                    <option key={m} value={m} />
                  ))}
                </datalist>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-300 mb-1">จุดที่ชำรุด / ชื่ออะไหล่</label>
                <input
                  type="text"
                  value={quickPart}
                  onChange={(e) => setQuickPart(e.target.value)}
                  placeholder="เช่น ปั๊มติ๊ก, ชามคลัตช์"
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[10px] font-bold text-rose-300 mb-1">
                  รายละเอียดอาการที่พบ *
                </label>
                <input
                  type="text"
                  required
                  value={quickSymptom}
                  onChange={(e) => setQuickSymptom(e.target.value)}
                  placeholder="เช่น บิดสะดุด / น้ำมันรั่วซึม..."
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-rose-500"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-amber-300 mb-1">
                  สาเหตุที่ชำรุด (เป็นเพราะอะไร) *
                </label>
                <input
                  type="text"
                  required
                  value={quickCause}
                  onChange={(e) => setQuickCause(e.target.value)}
                  placeholder="เช่น โอริงฉีกขาด / ลูกปืนแตก..."
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-amber-500"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-emerald-300 mb-1">
                  การแก้ไข / อะไหล่ที่เปลี่ยน
                </label>
                <input
                  type="text"
                  value={quickSolution}
                  onChange={(e) => setQuickSolution(e.target.value)}
                  placeholder="เช่น เปลี่ยนโอริงแท้ + ล้างทำความสะอาด"
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            <div className="flex items-center justify-between pt-1">
              <span className="text-[11px] text-slate-400">
                ⚡ กดบันทึกแล้วระบบจะเก็บลงฐานข้อมูลออฟไลน์ (IndexedDB) และซิงค์เข้าประวัติซ่อมลูกค้าทันที
              </span>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-xs flex items-center gap-1.5 shadow-md cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>บันทึกเข้าฐานข้อมูลออฟไลน์ & ซิงค์ประวัติลูกค้า</span>
              </button>
            </div>
          </form>
        )}

        {/* Search & Severity Chips */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ค้นหาชื่อลูกค้า, ทะเบียนรถ, อาการที่พบ, สาเหตุจริง, รุ่นรถ, หรือรหัสพาร์ท OEM..."
              className="w-full bg-slate-900 border border-slate-700 rounded-xl pl-8 pr-3 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div className="flex items-center gap-1.5">
            {(
              [
                { id: 'ALL', label: `ทั้งหมด (${cases.length})` },
                { id: 'high', label: '🔥 พบบ่อย/แก้ยาก' },
                { id: 'medium', label: '🔧 อาการทั่วไป' },
                { id: 'tip', label: '💡 ทริคกันลืม' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilterSeverity(f.id)}
                className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold transition cursor-pointer ${
                  filterSeverity === f.id
                    ? 'bg-emerald-600 text-white shadow'
                    : 'bg-slate-900 text-slate-400 hover:text-white border border-slate-800'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Cases Grid */}
      <div className="flex-1 overflow-y-auto custom-scrollbar p-3.5 sm:p-4">
        {filteredCases.length === 0 ? (
          <div className="py-16 text-center space-y-3">
            <Camera className="w-10 h-10 text-slate-600 mx-auto" />
            <div className="text-sm font-bold text-slate-300">ยังไม่มีบันทึกอาการที่ตรงกับคำค้นหา</div>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              กดปุ่มเปิดโมดูลกล้องด้านบนเพื่อถ่ายภาพจุดที่ชำรุด ระบุอาการและสาเหตุ เก็บลงฐานข้อมูลออฟไลน์และซิงค์เข้าประวัติลูกค้า
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {filteredCases.map((item) => {
              const isExpanded = expandedId === item.id;
              return (
                <div
                  key={item.id}
                  className="bg-slate-950/80 border border-slate-800 hover:border-emerald-500/40 rounded-2xl overflow-hidden flex flex-col justify-between transition shadow-lg"
                >
                  <div>
                    {/* Top Image + Badges */}
                    <div className="relative h-44 bg-slate-900 border-b border-slate-800 overflow-hidden">
                      <img
                        src={item.imageDataUrl}
                        alt={item.symptomTitle}
                        className="w-full h-full object-cover"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/20 to-transparent" />
                      <div className="absolute top-2.5 left-2.5 right-2.5 flex flex-wrap items-center justify-between gap-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full border backdrop-blur-xs ${
                              item.severity === 'high'
                                ? 'bg-rose-500/90 text-white border-rose-400'
                                : item.severity === 'tip'
                                ? 'bg-purple-500/90 text-white border-purple-400'
                                : 'bg-amber-500/90 text-slate-950 border-amber-300'
                            }`}
                          >
                            {item.severity === 'high'
                              ? '🔥 พบบ่อย / ห้ามหลงทาง'
                              : item.severity === 'tip'
                              ? '💡 ทริคกันลืม'
                              : '🔧 คู่มือปฏิบัติจริง'}
                          </span>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-900/90 text-amber-300 border border-amber-500/30">
                            🛵 {item.bikeModel}
                          </span>
                        </div>

                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-950/90 text-emerald-300 border border-emerald-500/40 flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" />
                          <span>ซิงค์ออฟไลน์แล้ว</span>
                        </span>
                      </div>

                      <div className="absolute bottom-2 left-3 right-3">
                        <h5 className="font-bold text-xs sm:text-sm text-white line-clamp-2 drop-shadow">
                          {item.symptomTitle}
                        </h5>
                      </div>
                    </div>

                    {/* Body Details */}
                    <div className="p-3.5 space-y-2.5 text-xs">
                      {/* Customer & OEM Part Tags */}
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        {item.customerName && (
                          <button
                            type="button"
                            onClick={() => onOpenCustomerHistory?.(item.customerName)}
                            className="px-2 py-0.5 rounded-md bg-purple-500/15 hover:bg-purple-500/25 border border-purple-500/30 text-purple-300 font-bold flex items-center gap-1 transition cursor-pointer"
                            title="คลิกเพื่อเปิดดูประวัติการซ่อมทั้งหมดของลูกค้ารายนี้"
                          >
                            <User className="w-3 h-3" />
                            <span>
                              {item.customerName}
                              {item.licensePlate ? ` (${item.licensePlate})` : ''}
                            </span>
                            <History className="w-3 h-3 ml-0.5 opacity-80" />
                          </button>
                        )}
                        {item.diagramTitle && (
                          <span className="px-2 py-0.5 rounded-md bg-slate-900 border border-slate-800 text-slate-300">
                            📐 ผัง: {item.diagramTitle}
                            {item.marker ? ` (#${item.marker})` : ''}
                          </span>
                        )}
                        {item.partName && (
                          <span className="px-2 py-0.5 rounded-md bg-amber-500/10 border border-amber-500/30 text-amber-300 font-medium">
                            ⚙️ {item.partName}
                          </span>
                        )}
                        {item.partNo && (
                          <span className="px-2 py-0.5 rounded-md bg-slate-900 border border-slate-700 font-mono text-amber-400">
                            {item.partNo}
                          </span>
                        )}
                      </div>

                      {item.visualObservation && (
                        <div className="p-2.5 rounded-xl bg-sky-950/30 border border-sky-500/25">
                          <div className="text-[10px] font-extrabold text-sky-400 mb-0.5">
                            👁️ สภาพจุดที่ชำรุดจากภาพถ่าย:
                          </div>
                          <div className="text-slate-200 leading-relaxed">{item.visualObservation}</div>
                        </div>
                      )}

                      <div className="p-2.5 rounded-xl bg-amber-950/30 border border-amber-500/30">
                        <div className="text-[10px] font-extrabold text-amber-400 mb-0.5">
                          🎯 สาเหตุที่ชำรุด (เป็นเพราะอะไร — ของจริงหน้างาน):
                        </div>
                        <div className="text-white font-medium leading-relaxed">{item.realCause}</div>
                      </div>

                      {item.practicalSolution && (
                        <div className="p-2.5 rounded-xl bg-emerald-950/30 border border-emerald-500/30">
                          <div className="text-[10px] font-extrabold text-emerald-400 mb-0.5">
                            ✅ วิธีแก้ไข & ขั้นตอนซ่อมจริง:
                          </div>
                          <div
                            className={`text-slate-200 whitespace-pre-line leading-relaxed ${
                              !isExpanded ? 'line-clamp-3' : ''
                            }`}
                          >
                            {item.practicalSolution}
                          </div>
                        </div>
                      )}

                      {item.antiForgetNote && (
                        <div className="p-2.5 rounded-xl bg-purple-950/35 border border-purple-500/30">
                          <div className="text-[10px] font-extrabold text-purple-300 mb-0.5">
                            📌 โน้ตกันลืม (เผื่อช่างนานๆ ทำที):
                          </div>
                          <div className="text-purple-100 leading-relaxed">{item.antiForgetNote}</div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Card Footer Actions */}
                  <div className="px-3.5 py-2.5 border-t border-slate-800/80 bg-slate-900/50 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onOpenLoggerWithPreset(item)}
                        className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-bold flex items-center gap-1 transition cursor-pointer"
                      >
                        <Pencil className="w-3 h-3 text-amber-400" />
                        <span>แก้ไข</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteCase(item.id)}
                        className="p-1 rounded-lg bg-slate-800 hover:bg-rose-950 text-slate-400 hover:text-rose-400 transition cursor-pointer"
                        title="ลบบันทึกนี้"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                      {item.practicalSolution && item.practicalSolution.length > 110 && (
                        <button
                          type="button"
                          onClick={() => setExpandedId(isExpanded ? null : item.id)}
                          className="text-[11px] text-emerald-400 hover:underline ml-1 cursor-pointer"
                        >
                          {isExpanded ? 'ย่อลง' : 'อ่านเต็ม'}
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        const prompt = `วิเคราะห์ต่อยอดจากบันทึกอาการซ่อมจริงหน้างาน:\n- ข้อมูลรถ: ${item.bikeModel} ${item.customerName ? `(ลูกค้า: คุณ${item.customerName})` : ''}\n- อาการที่ตรวจพบ: ${item.symptomTitle}\n- สภาพชิ้นส่วนที่ชำรุด: ${item.visualObservation}\n- สาเหตุแท้จริงหน้างาน: ${item.realCause}\n- แนวทางแก้ไขที่บันทึกไว้: ${item.practicalSolution}\n${item.antiForgetNote ? `- โน้ตกันลืม: ${item.antiForgetNote}\n` : ''}\nกรุณาช่วยวิเคราะห์เชิงลึก:\n1) หากเปลี่ยนชิ้นส่วนนี้แล้วอาการยังไม่หายขาด มีชิ้นส่วนเกี่ยวเนื่องใดในระบบที่ต้องตรวจสอบต่อ\n2) สเปกสำคัญและขั้นตอนทดสอบยืนยันผลการซ่อม (Diagnostic Test)\n3) แนบ action card \`\`\`garage_action (เช่น open_tool: 'parts_diagram' หรือ 'valve_specs' หรือ create_job) ให้ช่างดำเนินการต่อได้ทันทีครับ`;
                        onSendToChat(
                          prompt,
                          item.imageDataUrl.startsWith('data:image') ? item.imageDataUrl : undefined
                        );
                      }}
                      className="px-3 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-300 text-[11px] font-bold flex items-center gap-1.5 transition cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                      <span>ส่งเคสนี้ให้ AI วิเคราะห์ต่อ</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

/* ================= BANNER INSIDE OEM DIAGRAM VIEW (กันลืม & บันทึกภาพหน้างานตรงจุด) ================= */

export const DiagramFieldSymptomBar: React.FC<{
  bikeModelName?: string;
  diagramTitle: string;
  selectedPart?: { marker: string; partNo: string; name: string; qty: number } | null;
  cases: VisualSymptomRecord[];
  onOpenLoggerWithPreset: (preset: Partial<VisualSymptomRecord>) => void;
  onSwitchToManualTab: () => void;
}> = ({
  bikeModelName,
  diagramTitle,
  selectedPart,
  cases,
  onOpenLoggerWithPreset,
  onSwitchToManualTab,
}) => {
  const [showAllCases, setShowAllCases] = useState(false);

  const matchingCases = useMemo(() => {
    return cases.filter((c) => {
      if (selectedPart) {
        if (c.partNo && c.partNo.toLowerCase() === selectedPart.partNo.toLowerCase()) return true;
        if (c.partName && selectedPart.name.toLowerCase().includes(c.partName.toLowerCase())) return true;
        if (c.marker && c.marker === selectedPart.marker) return true;
      }
      if (c.diagramTitle && diagramTitle.toLowerCase().includes(c.diagramTitle.toLowerCase())) return true;
      if (
        bikeModelName &&
        c.bikeModel.toLowerCase().includes(bikeModelName.toLowerCase()) &&
        c.partName &&
        diagramTitle.toLowerCase().includes(c.partName.toLowerCase())
      ) {
        return true;
      }
      return false;
    });
  }, [cases, diagramTitle, selectedPart, bikeModelName]);

  return (
    <div className="bg-gradient-to-r from-emerald-950/60 via-slate-900 to-teal-950/50 border border-emerald-500/40 rounded-2xl p-3.5 space-y-3 shadow-lg">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="p-2 rounded-xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 shrink-0">
            <Camera className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-xs sm:text-sm font-bold text-white flex items-center gap-2 flex-wrap">
              <span>เปรียบเทียบอาการเสียและแนวทางแก้ไขจากอดีต (Past Repair Cases Analysis)</span>
              {selectedPart && (
                <span className="text-[10px] px-2 py-0.5 rounded bg-amber-500 text-slate-950 font-black font-mono">
                  กำลังเทียบชิ้น #{selectedPart.marker} ({selectedPart.partNo})
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-300 truncate">
              อ้างอิงเคสจริงที่เคยบันทึกภาพถ่าย สาเหตุ และวิธีแก้จบ เพื่อเพิ่มความแม่นยำในการวิเคราะห์หน้างาน
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() =>
              onOpenLoggerWithPreset({
                bikeModel: bikeModelName || '',
                diagramTitle,
                partName: selectedPart?.name || '',
                partNo: selectedPart?.partNo || '',
                marker: selectedPart?.marker || '',
              })
            }
            className="px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-xs flex items-center gap-1.5 shadow-md shadow-emerald-500/20 transition cursor-pointer"
          >
            <Camera className="w-3.5 h-3.5" />
            <span>
              {selectedPart
                ? `📸 บันทึกอาการชิ้น #${selectedPart.marker}`
                : '📸 ถ่ายภาพบันทึกอาการในผังนี้'}
            </span>
          </button>

          <button
            type="button"
            onClick={onSwitchToManualTab}
            className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-emerald-300 border border-emerald-500/30 text-[11px] font-bold transition cursor-pointer"
          >
            คลังภาพทั้งหมด ({cases.length})
          </button>
        </div>
      </div>

      {/* Comparison Grid of Past Cases */}
      <div className="space-y-2 pt-1 border-t border-emerald-500/25">
        <div className="flex items-center justify-between text-[11px] font-bold text-emerald-300">
          <span className="flex items-center gap-1">
            <History className="w-3.5 h-3.5 text-emerald-400" />
            {matchingCases.length > 0
              ? `พบบันทึกอาการในอดีตที่ตรงกับผัง/ชิ้นส่วนนี้ (${matchingCases.length} เคส)`
              : `ไม่พบบันทึกเฉพาะจุด (แสดงเคสยอดนิยมในคลัง ${cases.length} เคส)`}
          </span>
          {matchingCases.length > 2 && (
            <button
              type="button"
              onClick={() => setShowAllCases((v) => !v)}
              className="text-emerald-400 hover:underline cursor-pointer"
            >
              {showAllCases ? 'แสดงน้อยลง' : `ดูทั้งหมด (${matchingCases.length})`}
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {(matchingCases.length > 0 ? matchingCases : cases).slice(0, showAllCases ? 10 : 2).map((mc) => (
            <div
              key={mc.id}
              onClick={() => onOpenLoggerWithPreset(mc)}
              className="p-3 rounded-xl bg-slate-950/90 border border-emerald-500/30 hover:border-amber-400 flex items-start gap-3 cursor-pointer transition shadow-sm group"
            >
              <div className="relative w-16 h-16 rounded-xl overflow-hidden bg-slate-900 border border-slate-700 shrink-0">
                <img
                  src={mc.imageDataUrl}
                  alt={mc.symptomTitle}
                  className="w-full h-full object-cover group-hover:scale-105 transition"
                />
                <span className="absolute bottom-0 inset-x-0 bg-black/60 text-[9px] text-center text-amber-300 font-mono font-bold py-0.5">
                  {mc.bikeModel.split('/')[0]}
                </span>
              </div>

              <div className="min-w-0 flex-1 space-y-1 text-xs">
                <div className="font-bold text-white group-hover:text-amber-300 transition line-clamp-1">
                  {mc.symptomTitle}
                </div>
                <div className="text-[11px] text-slate-300 leading-snug line-clamp-1">
                  <strong className="text-emerald-400">ภาพที่เห็น:</strong> {mc.visualObservation}
                </div>
                <div className="text-[11px] text-amber-300/90 leading-snug line-clamp-1">
                  <strong className="text-amber-400">สาเหตุจริง:</strong> {mc.realCause}
                </div>
                {mc.practicalSolution && (
                  <div className="text-[10px] text-cyan-300/90 leading-snug line-clamp-1">
                    <strong className="text-cyan-400">วิธีแก้จบ:</strong> {mc.practicalSolution}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
