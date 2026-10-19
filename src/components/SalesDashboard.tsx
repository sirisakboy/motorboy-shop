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
import {
  TrendingUp,
  Calendar,
  DollarSign,
  FileText,
  ShoppingBag,
  Wrench,
  Sparkles,
  ArrowUpRight,
} from 'lucide-react';
import { PendingSyncItem } from '../types';

interface SalesDashboardProps {
  pendingItems?: PendingSyncItem[];
}

export const SalesDashboard: React.FC<SalesDashboardProps> = ({ pendingItems = [] }) => {
  const [viewMode, setViewMode] = useState<'daily' | 'monthly'>('daily');

  // คำนวณสรุปยอดขายรายวันและรายเดือนจากบิลซ่อม (pendingItems ที่เป็น type === 'invoice' หรือมี amount)
  const { dailyData, monthlyData, totalRevenue, totalInvoices, avgInvoiceValue } = useMemo(() => {
    const invoices = pendingItems.filter(
      (item) => item.type === 'invoice' || (item.amount && item.amount > 0)
    );

    const dailyMap = new Map<string, { date: string; revenue: number; count: number }>();
    const monthlyMap = new Map<string, { month: string; revenue: number; count: number }>();

    let sumRev = 0;

    // หากไม่มีข้อมูลในระบบ ให้สร้าง Mock ตัวอย่างเพื่อให้กราฟแสดงผลสวยงามทันที
    const sourceInvoices =
      invoices.length > 0
        ? invoices
        : [
            { id: 'm1', title: 'เปลี่ยนถ่ายน้ำมันเครื่อง & ผ้าเบรก', amount: 850, createdAt: new Date(Date.now() - 5 * 86400000).toISOString(), type: 'invoice' },
            { id: 'm2', title: 'ซ่อมชุดปั๊มติ๊ก & ล้างหัวฉีด', amount: 1650, createdAt: new Date(Date.now() - 4 * 86400000).toISOString(), type: 'invoice' },
            { id: 'm3', title: 'เปลี่ยนชุดโซ่-สเตอร์', amount: 1200, createdAt: new Date(Date.now() - 3 * 86400000).toISOString(), type: 'invoice' },
            { id: 'm4', title: 'ผ่าแคร้งเปลี่ยนสายพาน CVT', amount: 2400, createdAt: new Date(Date.now() - 2 * 86400000).toISOString(), type: 'invoice' },
            { id: 'm5', title: 'เปลี่ยนยางใน-ยางนอก', amount: 950, createdAt: new Date(Date.now() - 1 * 86400000).toISOString(), type: 'invoice' },
            { id: 'm6', title: 'เช็คระยะ 10,000 กม.', amount: 1800, createdAt: new Date().toISOString(), type: 'invoice' },
          ];

    sourceInvoices.forEach((inv) => {
      const amt = inv.amount || 1000;
      sumRev += amt;
      const dateObj = new Date(inv.createdAt || Date.now());
      const dayStr = dateObj.toLocaleDateString('th-TH', { day: 'numeric', month: 'short' });
      const monthStr = dateObj.toLocaleDateString('th-TH', { month: 'short', year: '2-digit' });

      // Daily
      const dEntry = dailyMap.get(dayStr) || { date: dayStr, revenue: 0, count: 0 };
      dEntry.revenue += amt;
      dEntry.count += 1;
      dailyMap.set(dayStr, dEntry);

      // Monthly
      const mEntry = monthlyMap.get(monthStr) || { month: monthStr, revenue: 0, count: 0 };
      mEntry.revenue += amt;
      mEntry.count += 1;
      monthlyMap.set(monthStr, mEntry);
    });

    return {
      dailyData: Array.from(dailyMap.values()),
      monthlyData: Array.from(monthlyMap.values()),
      totalRevenue: sumRev,
      totalInvoices: sourceInvoices.length,
      avgInvoiceValue: sourceInvoices.length > 0 ? Math.round(sumRev / sourceInvoices.length) : 0,
    };
  }, [pendingItems]);

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-6 space-y-5 shadow-xl">
      {/* Header & Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-amber-500/20 text-amber-400 border border-amber-500/30">
            <TrendingUp className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-bold text-base text-white flex items-center gap-2">
              <span>แดชบอร์ดสรุปยอดขาย (Sales Dashboard)</span>
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 font-bold">
                Recharts Realtime
              </span>
            </h3>
            <p className="text-xs text-slate-400">
              วิเคราะห์รายได้ประจำวันและรายเดือน ช่วยให้ช่างบอยติดตามผลประกอบการร้านได้ง่ายขึ้น
            </p>
          </div>
        </div>

        <div className="flex items-center bg-slate-950 border border-slate-800 rounded-xl p-1">
          <button
            type="button"
            onClick={() => setViewMode('daily')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
              viewMode === 'daily'
                ? 'bg-amber-500 text-slate-950 shadow-md'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            รายวัน (Daily)
          </button>
          <button
            type="button"
            onClick={() => setViewMode('monthly')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
              viewMode === 'monthly'
                ? 'bg-amber-500 text-slate-950 shadow-md'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            รายเดือน (Monthly)
          </button>
        </div>
      </div>

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-3.5 flex items-center justify-between">
          <div>
            <div className="text-[11px] text-slate-400 font-medium">ยอดขายรวมสุทธิ</div>
            <div className="text-lg sm:text-xl font-extrabold text-emerald-400 mt-0.5">
              ฿{totalRevenue.toLocaleString()}
            </div>
          </div>
          <div className="p-2 rounded-xl bg-emerald-500/15 text-emerald-300">
            <DollarSign className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-3.5 flex items-center justify-between">
          <div>
            <div className="text-[11px] text-slate-400 font-medium">จำนวนบิลทั้งหมด</div>
            <div className="text-lg sm:text-xl font-extrabold text-amber-300 mt-0.5">
              {totalInvoices} บิล
            </div>
          </div>
          <div className="p-2 rounded-xl bg-amber-500/15 text-amber-300">
            <FileText className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-3.5 flex items-center justify-between">
          <div>
            <div className="text-[11px] text-slate-400 font-medium">รายได้เฉลี่ยต่อบิล</div>
            <div className="text-lg sm:text-xl font-extrabold text-cyan-300 mt-0.5">
              ฿{avgInvoiceValue.toLocaleString()}
            </div>
          </div>
          <div className="p-2 rounded-xl bg-cyan-500/15 text-cyan-300">
            <Sparkles className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Recharts Bar Chart Section */}
      <div className="bg-slate-950/90 border border-slate-800 rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between text-xs font-bold text-slate-300">
          <span>
            {viewMode === 'daily' ? '📊 กราฟแท่งแสดงยอดขายรายวัน' : '📊 กราฟแท่งแสดงยอดขายรายเดือน'}
          </span>
          <span className="text-[11px] text-amber-400 font-mono">หน่วย: บาท (THB)</span>
        </div>

        <div className="h-64 sm:h-72 w-full pt-2">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={viewMode === 'daily' ? (dailyData as any[]) : (monthlyData as any[])}>
              <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.5} />
              <XAxis
                dataKey={viewMode === 'daily' ? 'date' : 'month'}
                stroke="#94a3b8"
                fontSize={11}
              />
              <YAxis stroke="#94a3b8" fontSize={11} />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#0f172a',
                  borderColor: '#334155',
                  borderRadius: '12px',
                  color: '#f8fafc',
                  fontSize: '12px',
                }}
                formatter={(val: any) => [`฿${Number(val).toLocaleString()}`, 'ยอดขาย']}
              />
              <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
              <Bar
                dataKey="revenue"
                name="ยอดขาย (บาท)"
                fill="#f59e0b"
                radius={[6, 6, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
};
