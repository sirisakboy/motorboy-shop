import React, { useRef, useState } from 'react';
import { Camera, ImageOff, Loader2, Trash2, Eye } from 'lucide-react';
import {
  compressPartImage,
  partImageDataUrl,
  PART_IMAGE_MAX_BASE64_CHARS,
  PART_IMAGE_MAX_DIM,
} from '../../lib/partImages';
import { PartImageViewer } from './PartImageViewer';

/**
 * ฟิลด์ใส่ภาพอะไหล่ — ใช้ใน "เมนูแก้ไขของอะไหล่แต่ละชิ้น" และในฟอร์มเพิ่มอะไหล่ใหม่
 *
 * หลักที่ไฟล์นี้บังคับ (ล็อกไว้ด้วย npm run test:ux):
 *  1) รับภาพจากกล้อง/แกลเลอรีผ่าน input เดียว (accept="image/*") แล้ว **ย่อเองก่อนเก็บ**
 *     เพราะคลังอะไหล่อยู่ใน localStorage ซึ่งมีเพดานจริงราว 5 MB — เก็บรูปดิบไม่กี่รูปก็เต็ม
 *  2) ถ้าย่อไม่ได้/ไฟล์ใหญ่เกินเพดาน/ไม่ใช่รูป → **บอกเหตุผลตรง ๆ ในฟอร์ม** ห้ามเงียบและห้ามเก็บค่าเสีย
 *  3) ปุ่มทุกใบสูง ≥48px (มือเปียก/เลอะน้ำมันกดได้) และมีป้ายอักษร ไม่ใช่ไอคอนล้วน
 *  4) มีปุ่ม "ดูภาพ" (ขยาย) และ "ลบภาพ" แยกชัดเจน — ลบแล้วต้องเห็นว่าภาพหายไปจริง
 */
interface PartImageFieldProps {
  /** data URL ของภาพปัจจุบัน (ค่าว่าง = ยังไม่มีภาพ) */
  value?: string;
  /** เรียกเมื่อช่างใส่ภาพสำเร็จ หรือลบภาพ (ค่าว่าง = ลบ) */
  onChange: (dataUrl: string) => void;
  /** ชื่ออะไหล่ — ใช้ในหัวกล่องดูภาพ */
  itemName?: string;
  /** รหัสพาร์ท — แสดงในกล่องดูภาพให้มั่นใจว่าดูถูกชิ้น */
  partNo?: string;
  disabled?: boolean;
}

export const PartImageField: React.FC<PartImageFieldProps> = ({ value, onChange, itemName, partNo, disabled }) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [viewerOpen, setViewerOpen] = useState(false);
  const src = partImageDataUrl(value);

  const pickFile = async (file: File | null | undefined) => {
    if (disabled) return;
    setBusy(true);
    setError('');
    const res = await compressPartImage(file);
    setBusy(false);
    if (res.error || !res.dataUrl) {
      // ไม่สำเร็จ = ไม่แตะค่าเดิม และบอกช่างตรง ๆ ว่าเพราะอะไร (ห้ามล้มเหลวเงียบ)
      setError(res.error || 'ใส่ภาพไม่สำเร็จโดยไม่ทราบสาเหตุ — ลองถ่ายภาพใหม่');
      return;
    }
    onChange(res.dataUrl);
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-2">
        <span className="text-[10px] text-slate-400 flex items-center gap-1">
          <Camera className="w-3 h-3" />
          <span>ภาพอะไหล่</span>
        </span>
        {src && <span className="text-[10px] text-emerald-400">มีภาพแล้ว</span>}
      </div>

      <div className="flex items-center gap-2">
        {/* ตัวอย่างภาพ: กดแล้วขยายดูได้เต็มจอ */}
        <div className="w-16 h-16 shrink-0 rounded-xl border border-slate-700 bg-slate-900 overflow-hidden flex items-center justify-center">
          {src ? (
            <img src={src} alt={itemName ? `ภาพ ${itemName}` : 'ภาพอะไหล่'} className="w-full h-full object-cover" />
          ) : (
            <ImageOff className="w-5 h-5 text-slate-600" />
          )}
        </div>

        <div className="flex-1 min-w-0 space-y-1.5">
          <input
            ref={inputRef}
            type="file"
            accept="image/*"
            className="hidden"
            disabled={disabled || busy}
            onChange={(e) => {
              const file = e.target.files?.[0] || null;
              // ล้างค่า input ก่อนเสมอ ไม่งั้นเลือกรูปเดิมซ้ำจะไม่เกิด event
              e.target.value = '';
              void pickFile(file);
            }}
          />
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={disabled || busy}
              className="min-h-[48px] px-3 rounded-xl bg-sky-600/20 hover:bg-sky-600/30 text-sky-200 border border-sky-500/40 text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Camera className="w-4 h-4" />}
              <span>{busy ? 'กำลังย่อรูป…' : src ? 'เปลี่ยนภาพ' : 'ถ่ายภาพ / เลือกรูป'}</span>
            </button>

            {src && (
              <>
                <button
                  type="button"
                  onClick={() => setViewerOpen(true)}
                  className="min-h-[48px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Eye className="w-4 h-4" />
                  <span>ดูภาพ</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    onChange('');
                  }}
                  disabled={disabled || busy}
                  className="min-h-[48px] px-3 rounded-xl bg-rose-950/40 hover:bg-rose-900/50 text-rose-300 border border-rose-500/40 text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>ลบภาพ</span>
                </button>
              </>
            )}
          </div>

          <p className="text-[10px] text-slate-500 leading-snug">
            ย่ออัตโนมัติไม่เกิน {PART_IMAGE_MAX_DIM}px · ราว {Math.round((PART_IMAGE_MAX_BASE64_CHARS * 0.75) / 1024)} KB ต่อรูป ·
            เก็บในเครื่องร้าน ไม่ขึ้นคลาวด์
          </p>
        </div>
      </div>

      {error && (
        <p className="text-[11px] text-rose-300 bg-rose-950/40 border border-rose-500/40 rounded-lg px-2.5 py-1.5 leading-snug">
          {error}
        </p>
      )}

      {viewerOpen && (
        <PartImageViewer
          image={src}
          title={itemName || 'ภาพอะไหล่'}
          subtitle={partNo ? `รหัสพาร์ท: ${partNo}` : undefined}
          onClose={() => setViewerOpen(false)}
        />
      )}
    </div>
  );
};

export default PartImageField;
