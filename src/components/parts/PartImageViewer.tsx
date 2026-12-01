import React, { useEffect } from 'react';
import { X, ZoomIn } from 'lucide-react';
import { partImageDataUrl } from '../../lib/partImages';

/**
 * กล่องดูภาพอะไหล่ขยาย (lightbox) — ใช้จากการ์ดในหน้าคลังอะไหล่และจากฟิลด์ใส่ภาพในเมนูแก้ไข
 *
 * กติกาที่ล็อกไว้ด้วย npm run test:ux:
 *  - ปุ่มปิดและพื้นที่กดต้อง ≥48px (มือเปียก/เลอะน้ำมันกดได้)
 *  - ปิดได้ 3 ทาง: ปุ่มปิด · แตะพื้นหลัง · ปุ่มย้อนกลับของเครื่อง (Escape)
 *  - ไม่มีภาพ = ไม่เรนเดอร์อะไรเลย (ห้ามขึ้นกล่องว่างให้ช่างงง)
 */
interface PartImageViewerProps {
  /** data URL หรือ base64 เปลือยของภาพ */
  image?: string | null;
  /** ชื่ออะไหล่ (หัวกล่อง) */
  title?: string;
  /** บรรทัดรอง เช่น รหัสพาร์ท/หมวดหมู่ */
  subtitle?: string;
  onClose: () => void;
}

export const PartImageViewer: React.FC<PartImageViewerProps> = ({ image, title, subtitle, onClose }) => {
  const src = partImageDataUrl(image);

  // ปุ่มย้อนกลับของเครื่อง/คีย์บอร์ดต้องปิดกล่องนี้ได้ (ไม่งั้นช่างติดอยู่ในกล่องดูภาพ)
  useEffect(() => {
    if (!src) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    if (typeof window !== 'undefined') window.addEventListener('keydown', onKey);
    return () => {
      if (typeof window !== 'undefined') window.removeEventListener('keydown', onKey);
    };
  }, [src, onClose]);

  if (!src) return null;

  return (
    <div
      className="fixed inset-0 z-[80] bg-black/85 backdrop-blur-sm flex flex-col items-center justify-center p-3"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title ? `ดูภาพ ${title}` : 'ดูภาพอะไหล่'}
    >
      <div
        className="w-full max-w-2xl bg-slate-900 border border-slate-700 rounded-2xl overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2 p-3 border-b border-slate-800">
          <div className="min-w-0">
            <h4 className="font-bold text-sm text-white truncate flex items-center gap-1.5">
              <ZoomIn className="w-4 h-4 text-sky-400 shrink-0" />
              <span className="truncate">{title || 'ภาพอะไหล่'}</span>
            </h4>
            {subtitle && <p className="text-[11px] text-slate-400 truncate mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[48px] min-w-[48px] shrink-0 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 flex items-center justify-center gap-1 text-xs font-bold cursor-pointer"
            title="ปิดกล่องดูภาพ"
          >
            <X className="w-4 h-4" />
            <span>ปิด</span>
          </button>
        </div>
        <div className="p-3 bg-slate-950/60 flex items-center justify-center">
          <img
            src={src}
            alt={title ? `ภาพอะไหล่ ${title}` : 'ภาพอะไหล่'}
            className="max-h-[62dvh] w-auto max-w-full object-contain rounded-lg"
          />
        </div>
        <p className="px-3 py-2 text-[10px] text-slate-500 border-t border-slate-800">
          ภาพนี้เก็บในเครื่องร้าน (ไม่ขึ้นคลาวด์) · แตะพื้นหลังหรือกดปุ่มย้อนกลับเพื่อปิด
        </p>
      </div>
    </div>
  );
};

export default PartImageViewer;
