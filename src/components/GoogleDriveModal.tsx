import React, { useState, useEffect } from 'react';
import {
  X,
  HardDrive,
  Download,
  CheckCircle2,
  ShieldCheck,
  Cloud,
  Lock,
  Loader2,
} from 'lucide-react';
import { syncManager } from '../lib/syncManager';
import { aiMemoryService } from '../services/aiMemoryService';
import { authService } from '../services/authService';
import { AuthUser } from '../types/auth';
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
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(authService.getCurrentUser());

  useEffect(() => {
    return authService.subscribeUser(setCurrentUser);
  }, []);

  if (!isOpen) return null;

  const isVerified = Boolean(currentUser?.isFirebaseVerified);

  const handleGoogleSignIn = async () => {
    setIsSigningIn(true);
    setStatus(null);
    try {
      const signed = await authService.signInWithGoogleCloud();
      setStatus(`ยืนยันบัญชี Google (${signed.email}) เรียบร้อย พร้อมซิงค์ข้อมูลข้ามเครื่องแล้ว`);
    } catch (err: any) {
      setStatus(`ไม่สามารถเข้าสู่ระบบ Google ได้: ${err?.message || 'โปรดลองใหม่อีกครั้ง'}`);
    } finally {
      setIsSigningIn(false);
    }
  };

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
      setStatus('ดาวน์โหลดไฟล์สำรองข้อมูล JSON สำหรับเก็บลงเครื่องหรือ Google Drive เรียบร้อยแล้ว');
    } catch {
      setStatus('เกิดข้อผิดพลาดในการสำรองข้อมูล');
    } finally {
      setIsExporting(false);
    }
  };

  const handleSyncToOwnerDrive = async () => {
    setIsCloudSyncing(true);
    setStatus(null);
    try {
      const activeEmail = currentUser?.email || 'sirisakkhacha@gmail.com';
      const activeName = currentUser?.name || 'ช่างบอย (บอย อะไหล่ยนต์)';
      const activeRole = currentUser?.role || 'owner';

      syncManager.setSyncedByAccount({
        email: activeEmail,
        name: activeName,
        role: activeRole,
        isOwner: activeRole === 'owner',
      });

      if (onSyncWithCloud) {
        await onSyncWithCloud();
      } else {
        syncManager.setLastSyncedAt(new Date().toISOString());
      }

      if (isVerified) {
        localStorage.setItem('motorboy:google_drive_owner_backup', JSON.stringify({
          account: activeEmail,
          owner: activeName,
          syncedAt: new Date().toISOString(),
          customersCount: garageDataToBackup?.customers?.length || 0,
          inventoryCount: garageDataToBackup?.inventoryItems?.length || garageDataToBackup?.inventory?.length || 0,
        }));
      }

      const memRes = await aiMemoryService.syncToGoogleDrive();

      if (isVerified) {
        setStatus(`ซิงค์ข้อมูลร้าน (ลูกค้า + สต็อก + คิวงาน) และความจำ AI (${memRes.syncedCount} รายการ) เรียบร้อยแล้ว`);
      } else {
        setStatus('บันทึกข้อมูลและไฟล์ความจำ AI ลงเครื่องเรียบร้อย (ต้องเข้าสู่ระบบ Google เพื่อซิงค์ข้อมูลลูกค้าข้ามเครื่อง)');
      }
    } catch (err: any) {
      setStatus('ไม่สามารถซิงค์ขึ้น Cloud ได้: ' + (err?.message || 'ข้อผิดพลาดเครือข่าย'));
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
              <p className="text-xs text-slate-400">Cloud Sync &amp; JSON Backup</p>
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
          {/* Honest Google Account Status Card */}
          <div className="p-3.5 bg-gradient-to-r from-amber-950/40 to-slate-950/80 border border-amber-500/30 rounded-xl flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="relative shrink-0">
                <img
                  src={currentUser?.picture || MOTORBOY_LOGO}
                  alt="Account"
                  referrerPolicy="no-referrer"
                  className="w-10 h-10 rounded-full border border-amber-400/80 object-cover"
                />
                <span className="absolute -bottom-1 -right-1 p-0.5 rounded-full bg-slate-950 border border-amber-500/40">
                  {isVerified ? (
                    <ShieldCheck className="w-3 h-3 text-emerald-400" />
                  ) : (
                    <Lock className="w-3 h-3 text-amber-400" />
                  )}
                </span>
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="font-bold text-white text-xs truncate">
                    {currentUser?.name || 'ช่างบอย (บอย อะไหล่ยนต์)'}
                  </span>
                </div>
                <p className="text-sky-300 font-mono text-[11px] truncate">
                  {currentUser?.email || 'ยังไม่ยืนยันบัญชี Google'}
                </p>
              </div>
            </div>
            {isVerified ? (
              <span className="text-[11px] text-emerald-400 font-semibold shrink-0 flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>ยืนยันแล้ว</span>
              </span>
            ) : (
              <button
                onClick={handleGoogleSignIn}
                disabled={isSigningIn}
                className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-900 font-bold text-[11px] shrink-0 transition cursor-pointer flex items-center gap-1.5"
              >
                {isSigningIn && <Loader2 className="w-3 h-3 animate-spin" />}
                <span>ล็อกอิน Google</span>
              </button>
            )}
          </div>

          <div className="p-3.5 bg-slate-950/70 border border-slate-800 rounded-xl space-y-2">
            <div className="flex items-center gap-2 text-emerald-400 font-bold">
              <ShieldCheck className="w-4 h-4" />
              <span>ความปลอดภัยของข้อมูลร้าน</span>
            </div>
            <p className="text-slate-400 leading-relaxed text-[11px]">
              ข้อมูลคลังอะไหล่ (<span className="tabular-nums">{garageDataToBackup?.inventoryItems?.length ?? garageDataToBackup?.inventory?.length ?? 0}</span> รายการ) และฐานข้อมูลลูกค้า (<span className="tabular-nums">{garageDataToBackup?.customers?.length || 0}</span> รายการ) ถูกเก็บลง IndexedDB ของเครื่องนี้ และจะซิงค์ข้อมูลส่วนตัวข้ามเครื่องเมื่อยืนยันตัวตนผ่าน Google Auth แล้วเท่านั้น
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
              <span>
                {isCloudSyncing
                  ? 'กำลังซิงค์ข้อมูล...'
                  : isVerified
                  ? 'ซิงค์ข้อมูลร้านขึ้น Cloud ข้ามเครื่อง'
                  : 'ซิงค์ลงเครื่อง & ข้อมูลกลาง (ต้องล็อกอินเพื่อซิงค์ลูกค้า)'}
              </span>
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
