import React, { useState, useMemo } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from 'recharts';
import { FileText, TrendingUp, Calendar, RotateCcw } from 'lucide-react';
import type { PendingSyncItem } from '../types';
import {
  computeSalesAnalytics,
  PAYMENT_METHOD_LABELS,
  type DateRangePreset,
  type SalesPaymentMethodFilter,
} from '../services/invoiceMath';

interface SalesDashboardProps {
  pendingItems?: PendingSyncItem[];
  onOpenInvoice?: () => void;
}

const DATE_PRESET_OPTIONS: Array<{ id: DateRangePreset; label: string }> = [
  { id: 'today', label: 'วันนี้' },
  { id: '7d', label: '7 วัน' },
  { id: '30d', label: '30 วัน' },
  { id: 'this_month', label: 'เดือนนี้' },
  { id: 'last_month', label: 'เดือนก่อน' },
  { id: 'all', label: 'ทั้งหมด' },
  { id: 'custom', label: 'กำหนดเอง' },
];

const PAYMENT_FILTER_OPTIONS: Array<{ id: SalesPaymentMethodFilter; label: string }> = [
  { id: 'all', label: 'ทุกช่องทางชำระ' },
  { id: 'cash', label: PAYMENT_METHOD_LABELS.cash },
  { id: 'transfer', label: PAYMENT_METHOD_LABELS.transfer },
  { id: 'card', label: PAYMENT_METHOD_LABELS.card },
  { id: 'credit', label: PAYMENT_METHOD_LABELS.credit },
];

function toInputDateString(dt: Date): string {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export const SalesDashboard: React.FC<SalesDashboardProps> = ({
  pendingItems = [],
  onOpenInvoice,
}) => {
  const [viewMode, setViewMode] = useState<'daily' | 'monthly'>('daily');
  const [datePreset, setDatePreset] = useState<DateRangePreset>('30d');
  const [paymentFilter, setPaymentFilter] = useState<SalesPaymentMethodFilter>('all');
  const [customStart, setCustomStart] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() - 29);
    return toInputDateString(d);
  });
  const [customEnd, setCustomEnd] = useState<string>(() => toInputDateString(new Date()));

  const totalHistoricalInvoices = useMemo(
    () =>
      pendingItems.filter(
        (item) =>
          (item.type === 'invoice' || Number(item.amount) > 0) &&
          Number(item.amount) > 0 &&
          item.paymentStatus !== 'cancelled' &&
          !item.cancelledAt,
      ).length,
    [pendingItems],
  );

  const analytics = useMemo(
    () =>
      computeSalesAnalytics(pendingItems, {
        preset: datePreset,
        startDate: datePreset === 'custom' ? customStart : undefined,
        endDate: datePreset === 'custom' ? customEnd : undefined,
        paymentMethod: paymentFilter,
      }),
    [pendingItems, datePreset, customStart, customEnd, paymentFilter],
  );

  const { summary, dailySeries, monthlySeries, paymentBreakdown, recentInvoices } = analytics;
  const chartData = viewMode === 'daily' ? dailySeries : monthlySeries;
  const isFiltered = datePreset !== 'all' || paymentFilter !== 'all';

  const handleResetFilters = () => {
    setDatePreset('all');
    setPaymentFilter('all');
  };

  return (
    <section className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
      {/* Header Row */}
      <div className="px-4 sm:px-6 py-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <div className="p-2 rounded-lg bg-slate-950 border border-slate-800 text-amber-400 shrink-0">
            <TrendingUp className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h3 className="font-bold text-base text-white leading-snug">
              แดชบอร์ดยอดขายและกำไรสุทธิ
            </h3>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 mt-0.5 tabular-nums">
              <span>ข้อมูลจริงจากบิลหน้าร้าน</span>
              <span aria-hidden="true">·</span>
              <span>{summary.invoiceCount} บิลที่ใช้งาน</span>
              {summary.cancelledCount > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>หักบิลยกเลิก {summary.cancelledCount} ใบ</span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Daily / Monthly Segmented Control */}
        <div className="inline-flex items-center p-1 bg-slate-950 border border-slate-800 rounded-lg shrink-0">
          <button
            type="button"
            onClick={() => setViewMode('daily')}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              viewMode === 'daily'
                ? 'bg-amber-500 text-slate-950'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            รายวัน
          </button>
          <button
            type="button"
            onClick={() => setViewMode('monthly')}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              viewMode === 'monthly'
                ? 'bg-amber-500 text-slate-950'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            รายเดือน
          </button>
        </div>
      </div>

      {/* Period & Payment Channel Filter Toolbar */}
      <div className="px-4 sm:px-6 py-3 border-b border-slate-800 bg-slate-950/50 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 flex-wrap">
          {DATE_PRESET_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setDatePreset(opt.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                datePreset === opt.id
                  ? 'bg-slate-800 text-white border border-slate-700'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {datePreset === 'custom' && (
            <div className="flex items-center gap-1.5 text-xs text-slate-300">
              <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <input
                type="date"
                aria-label="วันที่เริ่มต้น"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white tabular-nums"
              />
              <span className="text-slate-500">ถึง</span>
              <input
                type="date"
                aria-label="วันที่สิ้นสุด"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white tabular-nums"
              />
            </div>
          )}

          <select
            aria-label="กรองตามช่องทางชำระเงิน"
            value={paymentFilter}
            onChange={(e) => setPaymentFilter(e.target.value as SalesPaymentMethodFilter)}
            className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-200 font-medium cursor-pointer"
          >
            {PAYMENT_FILTER_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* 4-Column Financial KPI Strip (hairline divided, no nested card boxes) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-800 border-b border-slate-800">
        <div className="p-4 sm:px-6">
          <div className="text-xs text-slate-400 font-medium">ยอดขายสุทธิ</div>
          <div className="text-xl sm:text-2xl font-bold text-white mt-1 tabular-nums">
            ฿{summary.revenue.toLocaleString()}
          </div>
          <div className="text-xs text-slate-400 mt-1 tabular-nums">
            {summary.invoiceCount} บิล · เฉลี่ย ฿{summary.avgInvoiceValue.toLocaleString()}
          </div>
        </div>

        <div className="p-4 sm:px-6">
          <div className="text-xs text-slate-400 font-medium">ต้นทุนอะไหล่รวม</div>
          <div className="text-xl sm:text-2xl font-bold text-slate-200 mt-1 tabular-nums">
            ฿{summary.costTotal.toLocaleString()}
          </div>
          <div className="text-xs text-slate-400 mt-1 tabular-nums">
            {summary.discountTotal > 0 ? (
              <span>ส่วนลดรวม ฿{summary.discountTotal.toLocaleString()}</span>
            ) : summary.missingCostCount > 0 ? (
              <span className="text-amber-400">
                รอระบุต้นทุน {summary.missingCostCount} บิล
              </span>
            ) : (
              <span>บันทึกต้นทุนครบทุกบิล</span>
            )}
          </div>
        </div>

        <div className="p-4 sm:px-6">
          <div className="text-xs text-slate-400 font-medium">กำไรสุทธิ</div>
          <div
            className={`text-xl sm:text-2xl font-bold mt-1 tabular-nums ${
              summary.netProfit >= 0 ? 'text-emerald-400' : 'text-rose-400'
            }`}
          >
            {summary.netProfit < 0 ? '-' : ''}฿{Math.abs(summary.netProfit).toLocaleString()}
          </div>
          <div className="text-xs text-slate-400 mt-1 tabular-nums">
            {summary.netProfit >= 0 ? 'กำไร' : 'ขาดทุน'} · อัตรากำไร{' '}
            <span className={summary.netProfit >= 0 ? 'text-emerald-300' : 'text-rose-300'}>
              {summary.profitMarginPct}%
            </span>
          </div>
        </div>

        <div className="p-4 sm:px-6">
          <div className="text-xs text-slate-400 font-medium">รับเงินจริง / ค้างชำระ</div>
          <div className="text-xl sm:text-2xl font-bold text-cyan-300 mt-1 tabular-nums">
            ฿{summary.collectedTotal.toLocaleString()}
          </div>
          <div className="text-xs mt-1 tabular-nums">
            {summary.receivableTotal > 0 ? (
              <span className="text-amber-400 font-medium">
                ค้างชำระ ฿{summary.receivableTotal.toLocaleString()}
              </span>
            ) : (
              <span className="text-slate-400">รับชำระครบถ้วน (฿0 ค้าง)</span>
            )}
          </div>
        </div>
      </div>

      {/* Revenue vs Cost vs Net Profit Chart */}
      <div className="px-4 sm:px-6 py-5 border-b border-slate-800 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-slate-200">
            {viewMode === 'daily'
              ? 'กราฟยอดขาย ต้นทุน และกำไรสุทธิรายวัน'
              : 'กราฟยอดขาย ต้นทุน และกำไรสุทธิรายเดือน'}
          </span>
          <span className="text-slate-400 tabular-nums">หน่วย: บาท (THB)</span>
        </div>

        {summary.invoiceCount === 0 ? (
          <div className="h-52 w-full flex flex-col items-center justify-center text-center gap-2 text-slate-400">
            <FileText className="w-7 h-7 text-slate-600" />
            {totalHistoricalInvoices === 0 ? (
              <>
                <p className="text-sm font-semibold text-slate-200">ยังไม่มีบิลในระบบ</p>
                <p className="text-xs text-slate-400">
                  เมื่อออกบิลซ่อมใบแรก ระบบจะแสดงยอดขาย ต้นทุน และกำไรสุทธิให้อัตโนมัติ
                </p>
                {onOpenInvoice && (
                  <button
                    type="button"
                    onClick={onOpenInvoice}
                    className="mt-1 px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    ออกบิลใบแรก
                  </button>
                )}
              </>
            ) : (
              <>
                <p className="text-sm font-semibold text-slate-200">
                  ไม่พบบิลในช่วงเวลาหรือช่องทางที่เลือก
                </p>
                <p className="text-xs text-slate-400">
                  ลองเปลี่ยนช่วงเวลา หรือล้างตัวกรองเพื่อดูข้อมูลบิลทั้งหมด ({totalHistoricalInvoices} บิล)
                </p>
                {isFiltered && (
                  <button
                    type="button"
                    onClick={handleResetFilters}
                    className="mt-1 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>แสดงบิลทั้งหมด</span>
                  </button>
                )}
              </>
            )}
          </div>
        ) : (
          <div className="h-64 sm:h-72 w-full pt-1">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                <XAxis dataKey="label" stroke="#94A3B8" fontSize={11} />
                <YAxis stroke="#94A3B8" fontSize={11} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0F172A',
                    borderColor: '#334155',
                    borderRadius: '8px',
                    color: '#F8FAFC',
                    fontSize: '12px',
                  }}
                  formatter={(value: unknown, name: unknown) => [
                    `฿${Number(value || 0).toLocaleString()}`,
                    String(name || ''),
                  ]}
                  labelFormatter={(label, payload) => {
                    const row = payload?.[0]?.payload as { count?: number } | undefined;
                    return row?.count ? `${label} (${row.count} บิล)` : String(label);
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                <Bar
                  dataKey="revenue"
                  name="ยอดขาย"
                  fill="#0EA5E9"
                  radius={[4, 4, 0, 0]}
                />
                <Bar
                  dataKey="costTotal"
                  name="ต้นทุน"
                  fill="#64748B"
                  radius={[4, 4, 0, 0]}
                />
                <Bar
                  dataKey="netProfit"
                  name="กำไรสุทธิ"
                  fill="#10B981"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Bottom 2-Column Analytical Breakdown: Payment Channels & Recent Bill Profit Ledger */}
      <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-800">
        {/* Payment Channel Breakdown */}
        <div className="lg:col-span-5 p-4 sm:px-6 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold text-slate-200">แยกตามช่องทางชำระเงิน</h4>
            <span className="text-xs text-slate-400 tabular-nums">
              {summary.invoiceCount} บิล
            </span>
          </div>

          <div className="divide-y divide-slate-800/80">
            {paymentBreakdown.map((ch) => (
              <div key={ch.method} className="py-2.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <span className="font-medium text-slate-200">{ch.label}</span>
                    <span className="text-slate-500 ml-2 tabular-nums">({ch.count} บิล)</span>
                  </div>
                  <div className="text-right tabular-nums shrink-0">
                    <span className="font-semibold text-white">
                      ฿{ch.revenue.toLocaleString()}
                    </span>
                    <span className="text-slate-400 ml-2">
                      กำไร{' '}
                      <span className={ch.netProfit >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                        ฿{ch.netProfit.toLocaleString()}
                      </span>
                    </span>
                  </div>
                </div>
                <div className="h-1.5 w-full bg-slate-950 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-emerald-500/80 rounded-full transition-all"
                    style={{ width: `${Math.max(ch.count > 0 ? 4 : 0, ch.sharePct)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Bill-by-Bill Profit Ledger */}
        <div className="lg:col-span-7 p-4 sm:px-6 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold text-slate-200">
              รายละเอียดกำไรรายบิล ({recentInvoices.length} รายการล่าสุด)
            </h4>
            {summary.missingCostCount > 0 && (
              <span className="text-[11px] text-amber-400 tabular-nums">
                * {summary.missingCostCount} บิลเดิมยังไม่ระบุต้นทุนอะไหล่
              </span>
            )}
          </div>

          {recentInvoices.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500">
              ไม่มีรายการบิลในช่วงเวลาที่เลือก
            </div>
          ) : (
            <div className="overflow-x-auto max-h-64 overflow-y-auto custom-scrollbar">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="sticky top-0 bg-slate-900 text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="py-2 pr-3 font-medium">บิล / ลูกค้า</th>
                    <th className="py-2 px-2 font-medium text-right">ยอดบิล</th>
                    <th className="py-2 px-2 font-medium text-right">ต้นทุน</th>
                    <th className="py-2 pl-2 font-medium text-right">กำไรสุทธิ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {recentInvoices.map((inv) => {
                    const methodLabel =
                      inv.paymentMethod === 'unspecified'
                        ? 'ไม่ระบุช่องทาง'
                        : PAYMENT_METHOD_LABELS[inv.paymentMethod];
                    const dateLabel = inv.timestamp
                      ? new Date(inv.timestamp).toLocaleDateString('th-TH', {
                          day: 'numeric',
                          month: 'short',
                        })
                      : '-';
                    return (
                      <tr key={inv.id} className="hover:bg-slate-800/40 transition-colors">
                        <td className="py-2.5 pr-3 align-top">
                          <div className="font-medium text-slate-100 truncate max-w-[230px]">
                            {inv.billNo ? `#${inv.billNo} · ` : ''}
                            {inv.customerName}
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                            <span>{dateLabel}</span>
                            <span aria-hidden="true"> · </span>
                            <span>{methodLabel}</span>
                            {inv.balanceDue > 0 && (
                              <>
                                <span aria-hidden="true"> · </span>
                                <span className="text-amber-400">
                                  ค้าง ฿{inv.balanceDue.toLocaleString()}
                                </span>
                              </>
                            )}
                          </div>
                        </td>
                        <td className="py-2.5 px-2 text-right font-medium text-slate-200 tabular-nums align-top whitespace-nowrap">
                          ฿{inv.amount.toLocaleString()}
                        </td>
                        <td className="py-2.5 px-2 text-right text-slate-400 tabular-nums align-top whitespace-nowrap">
                          ฿{inv.costTotal.toLocaleString()}
                        </td>
                        <td
                          className={`py-2.5 pl-2 text-right font-semibold tabular-nums align-top whitespace-nowrap ${
                            inv.netProfit >= 0 ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {inv.netProfit < 0 ? '-' : ''}฿{Math.abs(inv.netProfit).toLocaleString()}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
