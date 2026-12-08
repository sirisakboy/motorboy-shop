import React from 'react';
import { MOTORBOY_LOGO } from '../assets/logo';
import {
  Bike,
  Phone,
  User,
  Calendar,
  Wrench,
  ShieldCheck
} from 'lucide-react';

import { PAYMENT_METHOD_LABELS } from '../services/invoiceMath';
import { paymentQrSvg, paymentShortLabel } from '../lib/paymentLink';
import { resolvePaymentQr, type PromptPayInfo } from '../lib/promptPayQr';
import type { PaymentMethod, PaymentStatus } from '../types/job';

export interface CustomerInvoiceSlipProps {
  customerName: string;
  phone?: string;
  licensePlate?: string;
  bikeModel: string;
  items: {
    id: string;
    name: string;
    quantity: number;
    price: number;
    type: 'part' | 'labor';
    note?: string;
  }[];
  totalPrice: number;
  subtotal?: number;
  discount?: number;
  deposit?: number;
  balanceDue?: number;
  paymentMethod?: PaymentMethod;
  paymentStatus?: PaymentStatus;
  symptoms?: string;
  diagnosis?: string;
  workDone?: string[];
  packageName?: string;
  warranty?: string;
  toolsToPrepare?: string[];
  invoiceNo?: string;
  dateStr?: string;
  theme?: 'clean_white' | 'warm_garage' | 'cute_pastel';
  /** โหมดราคา: own-parts = ลูกค้านำอะไหล่มาเอง (โชว์ป้าย + แถวอะไหล่ 0฿ ขึ้น "นำมาเอง") */
  billMode?: 'shop' | 'own-parts';
  /** ลิงก์หน้ารับเงิน TrueMoney — มีค่าจะประทับ QR ลงสลิปให้ลูกค้าสแกนจ่ายได้ทันที */
  paymentUrl?: string;
  /** เลขพร้อมเพย์ร้าน (ตั้งแล้ว → สลิปเปลี่ยนเป็น Thai QR ฝังยอดคงเหลือให้เอง) */
  promptPay?: PromptPayInfo | null;
}

export const CustomerInvoiceSlip = React.forwardRef<HTMLDivElement, CustomerInvoiceSlipProps>(
  (
    {
      customerName,
      phone,
      licensePlate,
      bikeModel,
      items,
      totalPrice,
      subtotal,
      discount = 0,
      deposit = 0,
      balanceDue,
      paymentMethod = 'cash',
      paymentUrl,
      promptPay,
      paymentStatus = 'paid',
      symptoms,
      diagnosis,
      workDone,
      warranty,
      invoiceNo = `MB-${Date.now().toString().slice(-6)}`,
      dateStr = new Date().toLocaleDateString('th-TH', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      }),
      theme = 'clean_white',
      billMode = 'shop',
    },
    ref
  ) => {
    const partsCount = items.filter((i) => i.type === 'part').reduce((acc, i) => acc + i.quantity, 0);
    const laborItems = items.filter((i) => i.type === 'labor');
    const partsSubtotal = items.filter((i) => i.type === 'part').reduce((s, i) => s + i.price * i.quantity, 0);
    const laborSubtotal = laborItems.reduce((s, i) => s + i.price * i.quantity, 0);
    const computedSubtotal = subtotal ?? partsSubtotal + laborSubtotal;
    const safeDiscount = Math.max(0, Math.min(computedSubtotal, discount || 0));
    const safeDeposit = Math.max(0, deposit || 0);
    const remaining = balanceDue !== undefined ? Math.max(0, balanceDue) : paymentMethod === 'credit' ? Math.max(0, totalPrice - safeDeposit) : safeDeposit > 0 && safeDeposit < totalPrice ? Math.max(0, totalPrice - safeDeposit) : 0;
    const paidDisplay = Math.max(0, totalPrice - remaining);
    const paymentLabel = PAYMENT_METHOD_LABELS[paymentMethod] || 'เงินสด';

    return (
      <div
        ref={ref}
        className={`w-full max-w-[440px] mx-auto rounded-3xl overflow-hidden shadow-xl font-sans border text-slate-900 select-none ${
          theme === 'warm_garage'
            ? 'bg-amber-50/90 border-amber-200'
            : theme === 'cute_pastel'
            ? 'bg-gradient-to-b from-rose-50 via-white to-sky-50 border-rose-200'
            : 'bg-white border-slate-200'
        }`}
        style={{ fontFamily: "var(--font-sans, 'Inter Variable', 'Noto Sans Thai Variable', -apple-system, sans-serif)" }}
      >
        {/* Top Header Wave Accent */}
        <div
          className={`p-5 text-white relative overflow-hidden ${
            theme === 'warm_garage'
              ? 'bg-gradient-to-r from-amber-600 via-amber-500 to-amber-700'
              : theme === 'cute_pastel'
              ? 'bg-gradient-to-r from-pink-500 via-rose-500 to-amber-400'
              : 'bg-gradient-to-r from-slate-900 via-slate-800 to-amber-900'
          }`}
        >
          <div className="flex items-center justify-between gap-3 relative z-10">
            <div className="flex items-center gap-3">
              <img
                src={MOTORBOY_LOGO}
                alt="บอย อะไหล่ยนต์"
                className="w-12 h-12 rounded-2xl object-cover border-2 border-white/80 shadow-md shrink-0 bg-white"
                referrerPolicy="no-referrer"
              />
              <div>
                <div className="flex items-center gap-1.5">
                  <h1 className="font-extrabold text-base tracking-tight leading-tight">บอย อะไหล่ยนต์</h1>
                  <span className="text-[10px] bg-white/20 text-white px-1.5 py-px rounded-full font-bold">
                    หนองตาไก้
                  </span>
                </div>
                <p className="text-[11px] text-white/90 font-medium">บริการซ่อม อะไหล่แท้ & ตรวจเช็คมาตรฐาน</p>
              </div>
            </div>

            <div className="text-right shrink-0">
              <span className="inline-block text-[10px] font-bold px-2 py-0.5 rounded-full bg-white/25 text-white uppercase tracking-wider">
                ใบเสร็จรับเงิน
              </span>
              <div className="text-[11px] text-white/80 font-mono mt-0.5 font-bold">#{invoiceNo}</div>
            </div>
          </div>

          {/* Subheader bar */}
          <div className="mt-3 pt-2.5 border-t border-white/20 flex items-center justify-between text-[11px] text-white/90">
            <span className="flex items-center gap-1">
              <Calendar className="w-3 h-3 text-amber-200" />
              <span>วันที่: {dateStr}</span>
            </span>
            <span className="flex items-center gap-1">
              <ShieldCheck className="w-3 h-3 text-emerald-300" />
              <span>ตรวจเช็คเรียบร้อย</span>
            </span>
          </div>
          {billMode === 'own-parts' && (
            <div className="mt-2 px-2.5 py-1 rounded-lg bg-white/15 border border-white/30 text-[11px] font-bold text-center">
              🛍️ ลูกค้านำอะไหล่มาเอง • รับประกันเฉพาะงานติดตั้ง
            </div>
          )}
          {paymentStatus === 'cancelled' && (
            <div className="mt-2 px-2.5 py-1 rounded-lg bg-rose-600/80 border border-rose-200/50 text-[11px] font-extrabold text-center text-white">
              บิลนี้ถูกยกเลิกแล้ว (คืนสต็อกเรียบร้อย)
            </div>
          )}
        </div>

        {/* Customer & Bike Info Card */}
        <div className="p-4 bg-slate-50/80 border-b border-slate-200/80">
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="bg-white p-2.5 rounded-xl border border-slate-200/70 shadow-2xs">
              <span className="text-[10px] text-slate-500 font-semibold block flex items-center gap-1">
                <User className="w-3 h-3 text-slate-400" />
                ลูกค้าผู้รับบริการ
              </span>
              <div className="font-bold text-slate-900 mt-0.5 truncate">
                {customerName || 'ลูกค้าหน้าร้าน'}
              </div>
              {phone && (
                <div className="text-[11px] text-slate-500 font-mono flex items-center gap-1 mt-0.5">
                  <Phone className="w-2.5 h-2.5 text-slate-400" />
                  {phone}
                </div>
              )}
            </div>

            <div className="bg-white p-2.5 rounded-xl border border-slate-200/70 shadow-2xs">
              <span className="text-[10px] text-slate-500 font-semibold block flex items-center gap-1">
                <Bike className="w-3 h-3 text-amber-500" />
                ยานพาหนะ / ทะเบียน
              </span>
              <div className="font-bold text-amber-800 mt-0.5 truncate">{bikeModel}</div>
              {licensePlate ? (
                <div className="inline-block mt-0.5 px-1.5 py-px rounded bg-slate-100 text-slate-700 font-mono text-[10px] font-bold border border-slate-300">
                  {licensePlate}
                </div>
              ) : (
                <div className="text-[10px] text-slate-400 mt-0.5">ไม่ระบุทะเบียน</div>
              )}
            </div>
          </div>
        </div>

        {/* Repair Summary — อาการ/วินิจฉัย/งานที่ทำ/ประกัน ให้ลูกค้าหายคาใจ */}
        {(symptoms || diagnosis || warranty || (workDone && workDone.length > 0)) && (
          <div className="mx-4 mt-3 p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-1 text-[11px] leading-relaxed">
            <div className="text-[10px] font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1">
              <Wrench className="w-3 h-3 text-amber-500" />
              สรุปงานซ่อม
            </div>
            {symptoms && (
              <div className="text-slate-600">อาการ: <span className="font-semibold text-slate-800">{symptoms}</span></div>
            )}
            {diagnosis && (
              <div className="text-slate-600">วินิจฉัย: <span className="font-semibold text-slate-800">{diagnosis}</span></div>
            )}
            {workDone && workDone.length > 0 && (
              <div className="text-slate-600">
                งานที่ทำ: <span className="font-semibold text-slate-800">{workDone.slice(0, 4).join(' / ')}</span>
              </div>
            )}
            {warranty && (
              <div className="text-emerald-700 font-bold">🛡️ {warranty}</div>
            )}
          </div>
        )}

        {/* Line Items Table */}
        <div className="p-4 space-y-2">
          <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 uppercase tracking-wider pb-1 border-b border-slate-200">
            <span>รายการอะไหล่ & ค่าบริการ</span>
            <span>จำนวนเงิน</span>
          </div>

          <div className="divide-y divide-slate-100 space-y-1">
            {items.map((item, index) => (
              <div key={item.id || index} className="pt-2 pb-1.5 flex items-start justify-between gap-2 text-xs">
                <div className="flex-1 pr-2">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`text-[9px] font-bold px-1.5 py-px rounded shrink-0 ${
                        item.type === 'part'
                          ? 'bg-sky-100 text-sky-700 border border-sky-200'
                          : 'bg-amber-100 text-amber-800 border border-amber-200'
                      }`}
                    >
                      {item.type === 'part' ? 'อะไหล่' : 'ค่าแรง'}
                    </span>
                    <span className="font-semibold text-slate-800 leading-snug">{item.name}</span>
                  </div>
                  <div className="text-[10px] text-slate-400 pl-7 mt-0.5">
                    จำนวน {item.quantity} x ฿{item.price.toLocaleString()}
                  </div>
                  {item.note && <div className="text-[10px] font-semibold text-amber-700 pl-7 mt-0.5">{item.note}</div>}
                </div>

                <div className="font-bold text-slate-900 text-right shrink-0 pt-0.5">
                  {billMode === 'own-parts' && item.type === 'part' && item.price * item.quantity === 0 ? (
                    <span className="text-[10px] font-bold text-amber-700 bg-amber-100 border border-amber-200 rounded px-1.5 py-0.5">
                      นำมาเอง
                    </span>
                  ) : (
                    `฿${(item.price * item.quantity).toLocaleString()}`
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Pricing Summary Box */}
        <div className="mx-4 mb-4 p-3.5 rounded-2xl bg-gradient-to-br from-slate-900 to-slate-800 text-white shadow-md">
          <div className="flex items-center justify-between text-xs text-slate-300 mb-1">
            <span>จำนวนรายการทั้งหมด</span>
            <span className="tabular-nums">{items.length} รายการ ({partsCount} ชิ้น)</span>
          </div>
          <div className="flex items-center justify-between text-[11px] text-slate-300">
            <span>🔧 ค่าอะไหล่ ({items.filter((i) => i.type === 'part').length} รายการ)</span>
            <span className="font-mono font-bold text-sky-300 tabular-nums">฿{partsSubtotal.toLocaleString()}</span>
          </div>
          <div className="flex items-center justify-between text-[11px] text-slate-300">
            <span>🛠️ ค่าแรง ({laborItems.length} รายการ)</span>
            <span className="font-mono font-bold text-amber-300 tabular-nums">฿{laborSubtotal.toLocaleString()}</span>
          </div>
          {safeDiscount > 0 && (
            <div className="flex items-center justify-between text-[11px] text-rose-300 mt-0.5">
              <span>🎁 ส่วนลดพิเศษ</span>
              <span className="font-mono font-bold tabular-nums">-฿{safeDiscount.toLocaleString()}</span>
            </div>
          )}
          <div className="flex items-center justify-between text-[11px] text-slate-300 mt-1 mb-1.5">
            <span>💳 ช่องทางชำระเงิน</span>
            <span className="font-bold text-emerald-300">{paymentLabel}</span>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-slate-700/80">
            <div>
              <span className="text-[11px] text-amber-300 font-bold block uppercase tracking-wider">
                {safeDiscount > 0 ? 'ยอดสุทธิหลังหักส่วนลด' : 'ยอดรวมที่ต้องชำระ'}
              </span>
              <span className="text-[10px] text-slate-400">Net Total</span>
            </div>
            <div className="text-right">
              <span className="text-2xl font-black text-amber-400 tracking-tight tabular-nums">
                ฿{totalPrice.toLocaleString()}
              </span>
            </div>
          </div>

          {(safeDeposit > 0 || remaining > 0) && (
            <div className="mt-2 pt-2 border-t border-slate-700/60 space-y-1 text-[11px]">
              <div className="flex items-center justify-between text-emerald-300">
                <span>รับชำระ/มัดจำแล้ว</span>
                <span className="font-mono font-bold tabular-nums">฿{paidDisplay.toLocaleString()}</span>
              </div>
              <div className="flex items-center justify-between text-amber-300 font-bold">
                <span>ยอดค้างชำระคงเหลือ</span>
                <span className="font-mono font-extrabold tabular-nums">฿{remaining.toLocaleString()}</span>
              </div>
            </div>
          )}
        </div>

        {/* ตราประทับรับเงิน: ตั้งพร้อมเพย์ไว้ → Thai QR ฝังยอด · ไม่ตั้ง → QR ทรูมันนี่เดิม */}
        {paymentUrl && (() => {
          const qrView = resolvePaymentQr(
            { url: paymentUrl, promptPay },
            promptPay ? (remaining > 0 ? remaining : totalPrice) : undefined,
            96,
          );
          return (
            <div className="px-5 py-3 bg-white border-t border-slate-200 flex items-center gap-3">
              <div
                className="shrink-0 rounded-lg border-2 border-orange-500 overflow-hidden"
                style={{ width: 96, height: 96 }}
                dangerouslySetInnerHTML={{ __html: qrView.svg }}
              />
              <div className="flex-1 min-w-0 text-left space-y-0.5">
                {qrView.channel === 'promptpay' ? (
                  <>
                    <div className="text-xs font-extrabold text-slate-800">📲 สแกนจ่ายผ่านพร้อมเพย์</div>
                    <div className="text-[10px] font-bold text-orange-600">{qrView.caption}</div>
                  </>
                ) : (
                  <>
                    <div className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
                      <span>📲 สแกนจ่ายผ่าน TrueMoney Wallet</span>
                    </div>
                    <div className="text-[10px] font-mono text-slate-600 break-all">{paymentShortLabel(paymentUrl)}</div>
                    {remaining > 0 && (
                      <div className="text-[10px] font-bold text-orange-600">
                        ยอดคงเหลือ ฿{remaining.toLocaleString()} — สแกนจ่ายได้ทันทีครับ
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          );
        })()}

        {/* Cute & Friendly Garage Footer */}
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 text-center space-y-1">
          <div className="flex items-center justify-center gap-1.5 text-xs font-bold text-slate-800">
            <span>ขอบคุณที่ไว้วางใจให้ บอย อะไหล่ยนต์ ดูแลรถของท่าน</span>
            <span>🙏🏍️💨</span>
          </div>
          <p className="text-[10px] text-slate-500">
            ตรวจเช็คความปลอดภัยก่อนส่งมอบ • อะไหล่แท้ได้มาตรฐาน
          </p>
          <div className="pt-1 flex items-center justify-center gap-3 text-[10px] text-slate-600 font-medium">
            <span>📍 ช่างบอย หนองตาไก้</span>
            <span>•</span>
            <span>📞 พร้อมให้คำปรึกษาตลอดการใช้งาน</span>
          </div>
        </div>
      </div>
    );
  }
);

CustomerInvoiceSlip.displayName = 'CustomerInvoiceSlip';
