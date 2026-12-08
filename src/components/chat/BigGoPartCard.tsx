import React from 'react';
import { BigGoPart } from '../../types';
import { ShoppingCart, ExternalLink, Tag, ShieldCheck, Check } from 'lucide-react';
import { ExternalProductImage } from '../parts/ExternalProductImage';

interface BigGoPartCardProps {
  part: BigGoPart;
  isAdded?: boolean;
  onAddToInvoice?: (part: BigGoPart, includeService?: boolean) => void;
}

export const BigGoPartCard: React.FC<BigGoPartCardProps> = ({ part, isAdded, onAddToInvoice }) => {
  return (
    <div className="bg-[var(--color-surface-2)] border border-[var(--color-border)] hover:border-[var(--color-accent)]/60 rounded-xl p-3 text-xs transition space-y-2 shadow-xs group">
      <div className="flex items-start gap-3">
        <ExternalProductImage
          src={part.imageUrl}
          alt={part.name}
          className="w-20 h-20 rounded-lg bg-slate-900 border border-slate-700 shrink-0"
          imageClassName="object-contain"
          fallbackLabel={part.imageUrl ? 'โหลดรูปสินค้าไม่ได้' : 'ไม่มีรูปจากร้านต้นทาง'}
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5 mb-1">
            <span className="bg-amber-500/20 text-amber-300 font-bold px-1.5 py-0.5 rounded text-[10px] flex items-center gap-1 border border-amber-500/30">
              <Tag className="w-2.5 h-2.5" /> {part.merchant}
            </span>
            {part.inStock && (
              <span className="text-emerald-400 text-[10px] font-bold flex items-center gap-0.5">
                <ShieldCheck className="w-3 h-3" /> มีของพร้อมส่ง
              </span>
            )}
          </div>
          <h4 className="font-bold text-[var(--color-text-primary)] group-hover:text-[var(--color-warning)] transition line-clamp-2">
            {part.name}
          </h4>
          {part.partNo && (
            <p className="text-[10px] font-mono text-[var(--color-text-muted)] mt-0.5">
              Part No: {part.partNo}
            </p>
          )}
        </div>
      </div>

      <div className="flex items-center justify-between pt-1 border-t border-[var(--color-border)]">
        <div className="flex items-baseline gap-1.5">
          <span className="text-sm font-black font-mono text-[var(--color-accent)]">
            {part.price != null ? `฿${part.price.toLocaleString()}` : 'เช็คราคาล่าสุด'}
          </span>
          {part.originalPrice && part.price != null && part.originalPrice > part.price && (
            <span className="text-[10px] text-slate-500 line-through font-mono">
              ฿{part.originalPrice.toLocaleString()}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-1.5">
          {onAddToInvoice && (
            part.price == null || part.price === 0 ? (
              <button
                disabled
                className="bg-slate-700 text-slate-400 border-slate-600 px-2 py-1 rounded-lg text-[10px] font-bold flex items-center gap-1 cursor-not-allowed border"
                title="ราคาผิดพลาด (ราคา 0 บาทหรือไม่มีราคา)"
              >
                <span>ราคาผิดพลาด</span>
              </button>
            ) : (
              <button
                onClick={() => onAddToInvoice(part)}
                className={`${
                  isAdded
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40 hover:bg-emerald-500/30'
                    : 'bg-[var(--color-surface-3)] hover:bg-[var(--color-accent)] text-[var(--color-text-primary)] hover:text-white border-[var(--color-border)]'
                } px-2 py-1 rounded-lg text-[10px] font-bold flex items-center gap-1 transition cursor-pointer border`}
                title={isAdded ? 'อะไหล่นี้อยู่ในบิลแล้ว (คลิกเพื่อเปิดบิล)' : 'ดึงอะไหล่นี้เข้าบิลซ่อม'}
              >
                {isAdded ? (
                  <>
                    <Check className="w-3 h-3 text-emerald-400" />
                    <span>ในบิลแล้ว</span>
                  </>
                ) : (
                  <>
                    <ShoppingCart className="w-3 h-3" />
                    <span>+ บิล</span>
                  </>
                )}
              </button>
            )
          )}
          {onAddToInvoice && Number(part.servicePrice) > 0 && (
            <button
              type="button"
              onClick={() => onAddToInvoice(part, true)}
              className="bg-amber-500/10 hover:bg-amber-500/20 text-amber-200 border border-amber-500/30 px-2 py-1 rounded-lg text-[10px] font-bold flex items-center gap-1 transition cursor-pointer"
              title="ราคานี้รวมค่าบริการติดตั้ง/เปลี่ยนถ่ายแล้ว"
            >
              <ShoppingCart className="w-3 h-3" />
              <span>+ พร้อมบริการ ฿{Number(part.servicePrice).toLocaleString('th-TH')}</span>
            </button>
          )}

          <a
            href={part.affiliateUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="bg-[var(--color-warning)] hover:bg-amber-400 text-slate-950 px-2.5 py-1 rounded-lg text-[10px] font-black flex items-center gap-1 transition shadow-xs cursor-pointer"
          >
            <span>เช็คราคา BigGo</span>
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      </div>
    </div>
  );
};
