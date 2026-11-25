import React, { useState } from 'react';
import {
  X,
  HardDrive,
  Download,
  CheckCircle2,
  ShieldCheck,
  Cloud
} from 'lucide-react';
import { syncManager } from '../lib/syncManager';
import { aiMemoryService } from '../services/aiMemoryService';
import { MOTORBOY_LOGO } from '../assets/logo';

interface GoogleDriveModalProps {
  isOpen: boolean;
  onClose: () => void;
  garageDataToBackup: any;
  onSyncWithCloud?: () => Promise<void>;
}

export const GoogleDriveModal: React.FC<GoogleDriveModalProps> = ({
  isOpen,
  onClose,
  garageDataToBackup,
  onSyncWithCloud,
}) => {
  const [isExporting, setIsExporting] = useState(false);
  const [isCloudSyncing, setIsCloudSyncing] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleExportJSON = () => {
    setIsExporting(true);
    try {
      const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(garageDataToBackup, null, 2));
      const downloadAnchor = document.createElement('a');
      downloadAnchor.setAttribute('href', dataStr);
      downloadAnchor.setAttribute('download', `motorboy_backup_${new Date().toISOString().split('T')[0]}.json`);
      document.body.appendChild(downloadAnchor);
      downloadAnchor.click();
      downloadAnchor.remove();
      setStatus('💾 ดาวน์โหลดไฟล์สำรองข้อมูล JSON สำหรับบัญชีเจ้าของร้านเรียบร้อยแล้ว');
    } catch (e) {
      setStatus('เกิดข้อผิดพลาดในการสำรองข้อมูล');
    } finally {
      setIsExporting(false);
    }
  };

  const handleSyncToOwnerDrive = async () => {
    setIsCloudSyncing(true);
    setStatus(null);
    try {
      syncManager.setSyncedByAccount({
        email: 'sirisakkhacha@gmail.com',
        name: 'ช่างบอย (บอย อะไหล่ยนต์)',
        role: 'owner',
        isOwner: true,
      });

      if (onSyncWithCloud) {
        await onSyncWithCloud();
      } else {
        syncManager.setLastSyncedAt(new Date().toISOString());
      }

      // Save a cloud backup checkpoint in localStorage as well
      localStorage.setItem('motorboy:google_drive_owner_backup', JSON.stringify({
        account: 'sirisakkhacha@gmail.com',
        owner: 'ช่างบอย (บอย อะไหล่ยนต์)',
        syncedAt: new Date().toISOString(),
        customersCount: garageDataToBackup?.customers?.length || 0,
        inventoryCount: garageDataToBackup?.inventoryItems?.length || garageDataToBackup?.inventory?.length || 0,
      }));

      // Also sync AI memories and learning evolution
      const memRes = await aiMemoryService.syncToGoogleDrive();

      setStatus(`☁️ ซิงค์ข้อมูลร้าน (ตรวจข้อมูลชนกัน + จัดระเบียบข้อมูลกลาง) และความจำ AI (${memRes.syncedCount} รายการ) เรียบร้อยแล้ว!`);
    } catch (err: any) {
      setStatus('⚠️ ไม่สามารถซิงค์ขึ้น Cloud / Google Drive ได้: ' + (err?.message || 'ข้อผิดพลาดเครือข่าย'));
    } finally {
      setIsCloudSyncing(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/70 backdrop-blur-xs">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="p-4 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-sky-500/10 text-sky-400 border border-sky-500/20">
              <HardDrive className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-base text-white">สำรองและซิงค์ข้อมูลร้าน</h3>
              <p className="text-xs text-slate-400">Google Drive & Owner Cloud Storage</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs text-slate-300">
          {/* Owner Google Account Info */}
          <div className="p-3.5 bg-gradient-to-r from-amber-950/40 to-slate-950/80 border border-amber-500/30 rounded-xl flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="relative">
                <img
                  src={MOTORBOY_LOGO}
                  alt="Owner Google Account"
                  referrerPolicy="no-referrer"
                  className="w-10 h-10 rounded-full border border-amber-400/80 object-cover"
                />
                <span className="absolute -bottom-1 -right-1 p-0.5 rounded-full bg-slate-950 border border-amber-500/40">
                  <ShieldCheck className="w-3 h-3 text-amber-400" />
                </span>
              </div>
              <div>
                <div className="flex items-center gap-1.5">
                  <span className="font-bold text-white text-xs">ช่างบอย (บอย อะไหล่ยนต์)</span>
                  <span className="text-[9px] px-1.5 py-px rounded bg-amber-500/20 text-amber-300 font-bold border border-amber-500/30">
                    👑 Owner
                  </span>
                </div>
                <p className="text-sky-300 font-mono text-[11px]">sirisakkhacha@gmail.com</p>
              </div>
            </div>
            <span className="text-[10px] px-2 py-1 rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-semibold shrink-0">
              เชื่อมต่อแล้ว
            </span>
          </div>

          <div className="p-3.5 bg-slate-950/70 border border-slate-800 rounded-xl space-y-2">
            <div className="flex items-center gap-2 text-emerald-400 font-bold">
              <ShieldCheck className="w-4 h-4" />
              <span>ความปลอดภัยของข้อมูลในเครื่อง</span>
            </div>
            <p className="text-slate-400 leading-relaxed text-[11px]">
              ข้อมูลเคสซ่อม, คลังสต็อกอะไหล่ ({garageDataToBackup?.inventory?.length || 0} รายการ) และฐานข้อมูลลูกค้า ({garageDataToBackup?.customers?.length || 0} รายการ) ถูกจัดเก็บลง IndexedDB ของเครื่องท่าน และพร้อมซิงค์ขึ้น Google Drive ของเจ้าของร้าน
            </p>
          </div>

          {status && (
            <div className="p-3 bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 rounded-xl flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span className="leading-relaxed">{status}</span>
            </div>
          )}

          <div className="space-y-2.5 pt-2">
            <button
              onClick={handleSyncToOwnerDrive}
              disabled={isCloudSyncing}
              className="w-full py-2.5 bg-gradient-to-r from-sky-600 to-sky-500 hover:from-sky-500 hover:to-sky-400 text-white font-bold rounded-xl flex items-center justify-center gap-2 transition cursor-pointer shadow-md"
            >
              <Cloud className={`w-4 h-4 ${isCloudSyncing ? 'animate-spin text-amber-300' : ''}`} />
              <span>{isCloudSyncing ? 'กำลังซิงค์ขึ้น Google Drive...' : 'ซิงค์ข้อมูลขึ้น Google Drive เจ้าของร้าน'}</span>
            </button>

            <button
              onClick={handleExportJSON}
              disabled={isExporting}
              className="w-full py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold rounded-xl flex items-center justify-center gap-2 transition cursor-pointer border border-slate-700"
            >
              <Download className="w-4 h-4 text-amber-400" />
              <span>ดาวน์โหลดไฟล์สำรองข้อมูล (Export JSON Backup)</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
