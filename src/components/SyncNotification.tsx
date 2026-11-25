import React from 'react';
import { CheckCircle2, ShieldCheck, Cloud, GitMerge, Sparkles } from 'lucide-react';

interface SyncNotificationProps {
  count: number;
  syncedBy?: string;
  isOwner?: boolean;
  cloudConnected?: boolean;
  requiresAuth?: boolean;
  conflictsResolved?: number;
  strategyUsed?: string;
  weeklyHygieneRan?: boolean;
  centralKnowledgeCount?: number;
  archivedCount?: number;
  revision?: number;
}

const STRATEGY_LABEL_TH: Record<string, string> = {
  LAST_WRITE_WINS: 'Last-Write-Wins',
  FIELD_MERGE: 'Smart Field-Merge',
  LOCAL_WINS: 'Local-Wins',
  REMOTE_WINS: 'Remote-Wins',
};

export const SyncNotification: React.FC<SyncNotificationProps> = ({
  count,
  syncedBy = 'sirisakkhacha@gmail.com',
  isOwner = true,
  cloudConnected = true,
  requiresAuth = false,
  conflictsResolved = 0,
  strategyUsed = 'LAST_WRITE_WINS',
  weeklyHygieneRan = false,
  centralKnowledgeCount = 0,
  archivedCount = 0,
  revision,
}) => {
  const headline = cloudConnected
    ? requiresAuth
      ? 'ซิงค์ความรู้กลาง & บันทึกลงเครื่องแล้ว'
      : 'ซิงค์ข้ามเครื่อง (ผูกบัญชี Google แล้ว) สำเร็จ'
    : 'บันทึกลง IndexedDB ในเครื่องแล้ว';

  return (
    <div className="flex flex-col gap-1.5 text-xs">
      <div className="flex items-center gap-2">
        {cloudConnected ? (
          <Cloud className={`w-4 h-4 shrink-0 ${requiresAuth ? 'text-amber-400' : 'text-emerald-400'}`} />
        ) : (
          <CheckCircle2 className="w-4 h-4 text-amber-400 shrink-0" />
        )}
        <span className="font-semibold text-white">
          {headline}{' '}
          <strong className="text-amber-400 tabular-nums">{count}</strong> รายการ
          {revision ? (
            <span className="ml-1.5 text-[10px] text-slate-400 font-mono tabular-nums">
              (Rev.{revision})
            </span>
          ) : null}
        </span>
      </div>

      {requiresAuth && (
        <div className="text-[11px] text-amber-300/90 pl-6">
          กรุณาล็อกอิน Google เพื่อซิงค์ข้อมูลลูกค้า/สต็อก/บิลข้ามเครื่อง
        </div>
      )}

      {conflictsResolved > 0 && (
        <div className="flex items-center gap-1.5 text-[11px] text-amber-200 pl-6">
          <GitMerge className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span className="tabular-nums">
            จัดการข้อมูลชนกัน <strong>{conflictsResolved}</strong> รายการ (
            {STRATEGY_LABEL_TH[strategyUsed] || strategyUsed})
          </span>
        </div>
      )}

      {weeklyHygieneRan && (
        <div className="flex items-center gap-1.5 text-[11px] text-emerald-300 pl-6">
          <Sparkles className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span className="tabular-nums">
            จัดระเบียบรายสัปดาห์: เก็บเก่า {archivedCount} · ข้อมูลกลาง {centralKnowledgeCount} รูปแบบ
          </span>
        </div>
      )}

      <div className="flex items-center gap-1.5 text-[11px] text-slate-300 pl-6 flex-wrap">
        <ShieldCheck className={`w-3.5 h-3.5 shrink-0 ${requiresAuth ? 'text-slate-400' : 'text-sky-400'}`} />
        <span>
          บัญชี: <span className="text-sky-300 font-mono font-semibold">{syncedBy}</span>
        </span>
        {isOwner && !requiresAuth && (
          <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-amber-500/20 text-amber-300 border border-amber-500/30">
            👑 Owner (Verified)
          </span>
        )}
      </div>
    </div>
  );
};
