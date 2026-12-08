import React from 'react';
import { CheckCircle2, ShieldCheck, Cloud, GitMerge, Sparkles } from 'lucide-react';

interface SyncNotificationProps {
  count: number;
  syncedBy?: string;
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
  syncedBy = 'อุปกรณ์นี้',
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
    ? 'ซิงค์คลังอะไหล่และข้อมูลกลางข้ามอุปกรณ์สำเร็จ'
    : 'บันทึกในเครื่องแล้ว · Cloud Sync ยังไม่สำเร็จ';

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
          {cloudConnected && (
            <span className="ml-1.5 text-slate-200">
              คลังอะไหล่ <strong className="text-amber-400 tabular-nums">{count}</strong> รายการ
            </span>
          )}
          {cloudConnected && revision ? (
            <span className="ml-1.5 text-[10px] text-slate-400 font-mono tabular-nums">
              (Rev.{revision})
            </span>
          ) : null}
        </span>
      </div>

      {requiresAuth && (
        <div className="text-[11px] text-amber-300/90 pl-6">
          กรุณาเชื่อมต่อด้วย PIN เจ้าของร้าน เพื่ออ่านและเขียนคลังอะไหล่บน Cloud Sync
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
          อุปกรณ์: <span className="text-sky-300 font-semibold">{syncedBy}</span>
        </span>
        {cloudConnected && (
          <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/25">
            PIN ผ่าน
          </span>
        )}
      </div>
    </div>
  );
};
