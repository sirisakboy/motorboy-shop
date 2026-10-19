import React from 'react';
import { CheckCircle2, ShieldCheck } from 'lucide-react';

interface SyncNotificationProps {
  count: number;
  syncedBy?: string;
  isOwner?: boolean;
}

export const SyncNotification: React.FC<SyncNotificationProps> = ({
  count,
  syncedBy = 'sirisakkhacha@gmail.com',
  isOwner = true,
}) => {
  return (
    <div className="flex flex-col gap-1 text-xs">
      <div className="flex items-center gap-2">
        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
        <span className="font-semibold text-white">
          ซิงค์ข้อมูลสำเร็จจำนวน <strong className="text-amber-400">{count}</strong> รายการจ้า!
        </span>
      </div>
      <div className="flex items-center gap-1.5 text-[11px] text-slate-300 pl-6 flex-wrap">
        <ShieldCheck className="w-3.5 h-3.5 text-sky-400 shrink-0" />
        <span>บัญชีเจ้าของร้าน: <span className="text-sky-300 font-mono font-semibold">{syncedBy}</span></span>
        {isOwner && (
          <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-amber-500/20 text-amber-300 border border-amber-500/30">
            👑 เจ้าของร้าน (Owner)
          </span>
        )}
      </div>
    </div>
  );
};
