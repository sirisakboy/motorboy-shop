import React, { useState, useEffect } from 'react';
import {
  X,
  Users,
  Shield,
  KeyRound,
  UserPlus,
  Lock,
  Globe,
  Link2,
  Check,
  Trash2,
  LogOut,
  CheckCircle2,
  Building2,
  AlertTriangle,
  Loader2,
} from 'lucide-react';
import { authService } from '../../services/authService';
import { AuthUser, AccessMember, GeneralAccessType, UserRole } from '../../types/auth';

interface GoogleLoginAccessModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: 'login' | 'access';
}

export const GoogleLoginAccessModal: React.FC<GoogleLoginAccessModalProps> = ({
  isOpen,
  onClose,
  initialTab = 'access',
}) => {
  const [activeTab, setActiveTab] = useState<'login' | 'access'>(initialTab);
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(authService.getCurrentUser());
  const [members, setMembers] = useState<AccessMember[]>(authService.getMembers());
  const [generalAccess, setGeneralAccess] = useState<GeneralAccessType>(authService.getGeneralAccess());

  // Input states for adding member
  const [newEmail, setNewEmail] = useState('');
  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('mechanic');
  const [isGroup, setIsGroup] = useState(false);

  // Local operator profile input (offline / local device labeling only)
  const [customLoginEmail, setCustomLoginEmail] = useState('');
  const [customLoginName, setCustomLoginName] = useState('');
  const [customLoginRole] = useState<UserRole>('owner');
  const [showCustomLogin, setShowCustomLogin] = useState(false);

  // Inline remove confirmation & Firebase Auth states (no window.confirm / window.alert)
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [isSigningInGoogle, setIsSigningInGoogle] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Copy feedback
  const [copiedLink, setCopiedLink] = useState(false);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
    }
  }, [initialTab]);

  useEffect(() => {
    const unsubUser = authService.subscribeUser(setCurrentUser);
    const unsubMembers = authService.subscribeMembers(setMembers);
    const unsubGeneral = authService.subscribeGeneralAccess(setGeneralAccess);

    return () => {
      unsubUser();
      unsubMembers();
      unsubGeneral();
    };
  }, []);

  if (!isOpen) return null;

  const showTempMessage = (msg: string) => {
    setActionMessage(msg);
    setTimeout(() => {
      setActionMessage(null);
    }, 3500);
  };

  const handleRealGoogleSignIn = async () => {
    setIsSigningInGoogle(true);
    setAuthError(null);
    try {
      const signed = await authService.signInWithGoogleCloud();
      showTempMessage(`ยืนยันตัวตนด้วยบัญชี Google (${signed.email}) สำเร็จ พร้อมซิงค์ข้ามเครื่องแล้ว`);
    } catch (err: any) {
      const code = String(err?.code || '');
      const msg = String(err?.message || '');
      if (code.includes('popup-closed-by-user') || code.includes('cancelled-popup-request')) {
        setAuthError('ยกเลิกหน้าต่างเข้าสู่ระบบ Google แล้ว สามารถกดลองใหม่อีกครั้งได้');
      } else if (code.includes('popup-blocked')) {
        setAuthError('เบราว์เซอร์บล็อกหน้าต่างป๊อปอัป กรุณาอนุญาตป๊อปอัปสำหรับเว็บนี้แล้วกดใหม่อีกครั้ง');
      } else if (code.includes('unauthorized-domain')) {
        setAuthError('โดเมนพรีวิวนี้ยังไม่ได้เพิ่มใน Authorized Domains ของ Firebase Console');
      } else {
        setAuthError(`ไม่สามารถเข้าสู่ระบบ Google ได้: ${msg || code || 'ตรวจสอบอินเทอร์เน็ตแล้วลองใหม่'}`);
      }
    } finally {
      setIsSigningInGoogle(false);
    }
  };

  const handleLocalProfileSwitch = (email: string, name: string, role: UserRole) => {
    authService.loginWithGoogle(email, name, role);
    showTempMessage(`ตั้งโปรไฟล์ประจำเครื่องเป็น ${email} (เฉพาะเครื่องนี้ — กดเข้าสู่ระบบ Google จริงเพื่อซิงค์ข้ามเครื่อง)`);
  };

  const handleCustomLocalProfile = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customLoginEmail.trim()) return;
    authService.loginWithGoogle(
      customLoginEmail.trim(),
      customLoginName.trim() || customLoginEmail.split('@')[0],
      customLoginRole
    );
    showTempMessage(`ตั้งโปรไฟล์ประจำเครื่องเป็น ${customLoginEmail} แล้ว`);
    setShowCustomLogin(false);
  };

  const handleLogout = async () => {
    await authService.logout();
    setAuthError(null);
    showTempMessage('ออกจากระบบเรียบร้อยแล้ว');
  };

  const handleAddMember = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newEmail.trim()) return;

    const ok = authService.addMember(newEmail, newName, newRole, isGroup ? 'group' : 'person');
    if (ok) {
      showTempMessage(`เพิ่มสิทธิ์ให้ ${newEmail} เรียบร้อยแล้ว`);
      setNewEmail('');
      setNewName('');
    }
  };

  const handleRoleChange = (memberId: string, role: string) => {
    if (role === 'remove') {
      setConfirmRemoveId(memberId);
    } else {
      setConfirmRemoveId(null);
      authService.updateMemberRole(memberId, role as UserRole);
      showTempMessage('อัปเดตระดับสิทธิ์เรียบร้อย');
    }
  };

  const handleConfirmRemove = (memberId: string) => {
    const ok = authService.removeMember(memberId);
    setConfirmRemoveId(null);
    if (ok) {
      showTempMessage('ลบสิทธิ์การเข้าถึงเรียบร้อยแล้ว');
    } else {
      setAuthError('ไม่สามารถลบสิทธิ์เจ้าของหลักของร้านได้');
    }
  };

  const handleCopyAccessLink = () => {
    const link = window.location.origin;
    navigator.clipboard.writeText(link);
    setCopiedLink(true);
    showTempMessage('คัดลอกลิงก์การเข้าถึงระบบร้าน บอย อะไหล่ยนต์ แล้ว');
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const isVerifiedCloud = Boolean(currentUser?.isFirebaseVerified);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/75 backdrop-blur-xs animate-fadeIn">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-2xl max-h-[92dvh] flex flex-col shadow-2xl overflow-hidden text-slate-100">
        {/* Header */}
        <div className="p-4 border-b border-slate-800 flex items-center justify-between bg-slate-950/80">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center border border-slate-700 shadow-inner">
              <svg className="w-5 h-5" viewBox="0 0 24 24">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.66-5.17 3.66-9.17z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.26 21.36 7.33 24 12 24z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.25C.45 8.18 0 9.99 0 12s.45 3.82 1.25 5.42l4.03-3.15z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.33 0 3.26 2.64 1.25 6.58l4.03 3.15c.95-2.83 3.6-4.98 6.72-4.98z"
                />
              </svg>
            </div>

            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-bold text-base text-white">
                  เข้าสู่ระบบ &amp; สิทธิ์การเข้าถึง Google
                </h3>
                <span className="text-[11px] font-semibold text-amber-300">
                  · บอย อะไหล่ยนต์
                </span>
              </div>
              <p className="text-xs text-slate-400">
                ยืนยันตัวตนด้วย Google Auth เพื่อซิงค์ข้อมูลลูกค้าและสต็อกข้ามเครื่องอย่างปลอดภัย
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Status messages */}
        {actionMessage && (
          <div className="bg-emerald-500/10 border-b border-emerald-500/30 px-4 py-2 text-xs text-emerald-400 flex items-center gap-2 animate-fadeIn">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{actionMessage}</span>
          </div>
        )}
        {authError && (
          <div className="bg-rose-500/10 border-b border-rose-500/30 px-4 py-2 text-xs text-rose-300 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400" />
              <span>{authError}</span>
            </div>
            <button onClick={() => setAuthError(null)} className="text-rose-300 hover:text-white cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Tabs Bar */}
        <div className="flex border-b border-slate-800 bg-slate-950/40 px-4 pt-2 gap-2">
          <button
            onClick={() => setActiveTab('access')}
            className={`pb-2.5 px-3 font-bold text-xs flex items-center gap-2 border-b-2 transition cursor-pointer ${
              activeTab === 'access'
                ? 'border-amber-400 text-amber-300'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>ทีมงานที่มีสิทธิ์ ({members.length})</span>
          </button>

          <button
            onClick={() => setActiveTab('login')}
            className={`pb-2.5 px-3 font-bold text-xs flex items-center gap-2 border-b-2 transition cursor-pointer ${
              activeTab === 'login'
                ? 'border-amber-400 text-amber-300'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>
              บัญชี Google ({isVerifiedCloud ? 'ยืนยันแล้ว' : 'ยังไม่ยืนยัน Cloud'})
            </span>
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto custom-scrollbar p-4 sm:p-6 space-y-6">
          {activeTab === 'access' ? (
            <div className="space-y-5">
              {/* Add People and Groups Form */}
              <form onSubmit={handleAddMember} className="space-y-3 bg-slate-950/60 p-3.5 rounded-xl border border-slate-800">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                    <UserPlus className="w-3.5 h-3.5 text-amber-400" />
                    <span>เพิ่มผู้คนและกลุ่มในร้าน</span>
                  </span>
                  <label className="flex items-center gap-1.5 text-[11px] text-slate-400 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isGroup}
                      onChange={(e) => setIsGroup(e.target.checked)}
                      className="rounded bg-slate-900 border-slate-700 text-amber-500 focus:ring-0"
                    />
                    <span>เป็นกลุ่มทีมงาน (Google Group)</span>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                  <div className="sm:col-span-6">
                    <input
                      type="email"
                      required
                      placeholder="อีเมลผู้ใช้ หรือกลุ่ม (เช่น mechanic@boyparts.garage)"
                      value={newEmail}
                      onChange={(e) => setNewEmail(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-800 focus:border-amber-500/60 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder-slate-500 outline-none"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <input
                      type="text"
                      placeholder="ชื่อ หรือแผนก"
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-800 focus:border-amber-500/60 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder-slate-500 outline-none"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <select
                      value={newRole}
                      onChange={(e) => setNewRole(e.target.value as UserRole)}
                      className="w-full bg-slate-900 border border-slate-800 focus:border-amber-500/60 rounded-lg px-2.5 py-2 text-xs text-slate-200 outline-none"
                    >
                      <option value="owner">เจ้าของ (Owner)</option>
                      <option value="manager">ผู้จัดการ (Manager)</option>
                      <option value="mechanic">ช่างซ่อม (Mechanic)</option>
                      <option value="cashier">แคชเชียร์ (Cashier)</option>
                    </select>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-1">
                  <span className="text-[11px] text-slate-500">
                    * สำหรับบัญชีเจ้าของและทีมช่างในโดเมน @boyparts.garage ที่ล็อกอิน Google แล้ว
                  </span>
                  <button
                    type="submit"
                    className="px-4 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs transition cursor-pointer shadow-xs"
                  >
                    เพิ่มสิทธิ์เข้าถึง
                  </button>
                </div>
              </form>

              {/* Members list */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="font-bold text-xs text-slate-300 uppercase tracking-wider flex items-center gap-2">
                    <Shield className="w-3.5 h-3.5 text-emerald-400" />
                    <span>ผู้คนและกลุ่มที่มีสิทธิ์เข้าถึง</span>
                  </h4>
                  <span className="text-[11px] text-slate-500 font-mono tabular-nums">
                    {members.length} สิทธิ์ในระบบ
                  </span>
                </div>

                <div className="space-y-2">
                  {members.map((member) => {
                    const isSelf = currentUser?.email.toLowerCase() === member.email.toLowerCase();
                    const isConfirmingRemove = confirmRemoveId === member.id;

                    return (
                      <div
                        key={member.id}
                        className="bg-slate-950/40 border border-slate-800/80 hover:border-slate-700/80 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition"
                      >
                        <div className="flex items-center gap-3">
                          {member.type === 'group' ? (
                            <div className="w-9 h-9 rounded-full bg-sky-500/20 text-sky-400 border border-sky-500/30 flex items-center justify-center shrink-0">
                              <Building2 className="w-4 h-4" />
                            </div>
                          ) : member.picture ? (
                            <img
                              src={member.picture}
                              alt={member.name}
                              className="w-9 h-9 rounded-full object-cover border border-slate-700 shrink-0"
                              referrerPolicy="no-referrer"
                            />
                          ) : (
                            <div className="w-9 h-9 rounded-full bg-amber-500/20 text-amber-400 border border-amber-500/30 flex items-center justify-center font-bold text-xs shrink-0">
                              {member.name.slice(0, 1).toUpperCase()}
                            </div>
                          )}

                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-bold text-xs text-white">{member.name}</span>
                              {member.isOwner && (
                                <span className="text-[10px] text-amber-300 font-bold">
                                  · เจ้าของหลัก
                                </span>
                              )}
                              {isSelf && (
                                <span className="text-[10px] text-emerald-300 font-bold">
                                  · {isVerifiedCloud ? 'ยืนยัน Google แล้ว' : 'โปรไฟล์เครื่องนี้'}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-400 font-mono flex items-center gap-1.5">
                              <span>{member.email}</span>
                              <span className="text-slate-600">•</span>
                              <span className="text-slate-500">{member.type === 'group' ? 'กลุ่มงาน' : 'บุคคล'}</span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 self-end sm:self-center">
                          {isConfirmingRemove ? (
                            <div className="flex items-center gap-1.5 bg-rose-950/60 border border-rose-500/40 rounded-lg px-2 py-1 text-[11px]">
                              <span className="text-rose-200">ลบสิทธิ์นี้?</span>
                              <button
                                onClick={() => handleConfirmRemove(member.id)}
                                className="px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-500 text-white font-bold cursor-pointer"
                              >
                                ยืนยัน
                              </button>
                              <button
                                onClick={() => setConfirmRemoveId(null)}
                                className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                              >
                                ยกเลิก
                              </button>
                            </div>
                          ) : (
                            <>
                              <select
                                value={member.role}
                                disabled={member.isOwner && member.email === 'sirisakkhacha@gmail.com'}
                                onChange={(e) => handleRoleChange(member.id, e.target.value)}
                                className="bg-slate-900 border border-slate-800 hover:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 outline-none cursor-pointer focus:border-amber-500"
                              >
                                <option value="owner">เจ้าของ (Owner)</option>
                                <option value="manager">ผู้จัดการ (Manager / Editor)</option>
                                <option value="mechanic">ช่างซ่อม (Mechanic / Contributor)</option>
                                <option value="cashier">แคชเชียร์ (Cashier / Viewer)</option>
                                {!member.isOwner && <option value="remove">ลบสิทธิ์การเข้าถึง...</option>}
                              </select>

                              {!member.isOwner && (
                                <button
                                  onClick={() => handleRoleChange(member.id, 'remove')}
                                  className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 transition cursor-pointer"
                                  title="ลบสิทธิ์การเข้าถึง"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* General Access Section */}
              <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-4 space-y-3">
                <h4 className="font-bold text-xs text-slate-300 uppercase tracking-wider flex items-center gap-2">
                  <Globe className="w-3.5 h-3.5 text-sky-400" />
                  <span>การเข้าถึงทั่วไป (General access)</span>
                </h4>

                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 bg-slate-900/60 p-3 rounded-xl border border-slate-800/80">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-slate-800 text-slate-300 flex items-center justify-center shrink-0">
                      {generalAccess === 'restricted' ? (
                        <Lock className="w-4 h-4 text-amber-400" />
                      ) : (
                        <Globe className="w-4 h-4 text-emerald-400" />
                      )}
                    </div>
                    <div>
                      <div className="font-bold text-xs text-slate-200">
                        {generalAccess === 'restricted'
                          ? 'จำกัดสิทธิ์ (Restricted)'
                          : 'ทุกคนในองค์กร บอย อะไหล่ยนต์'}
                      </div>
                      <p className="text-[11px] text-slate-400">
                        {generalAccess === 'restricted'
                          ? 'ข้อมูลลูกค้า/บิลซิงค์ข้ามเครื่องเฉพาะบัญชี Google ที่ผ่านการยืนยันตัวตนเท่านั้น'
                          : 'อนุญาตให้ทีมงานในร้านที่ยืนยันตัวตนแล้วดูสต็อกและซิงค์ข้อมูลร่วมกัน'}
                      </p>
                    </div>
                  </div>

                  <select
                    value={generalAccess}
                    onChange={(e) => authService.setGeneralAccess(e.target.value as GeneralAccessType)}
                    className="bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 outline-none cursor-pointer self-end sm:self-center"
                  >
                    <option value="restricted">จำกัดสิทธิ์ (Restricted)</option>
                    <option value="domain">ทุกคนในองค์กรร้าน (Boy Auto Parts)</option>
                  </select>
                </div>
              </div>
            </div>
          ) : (
            /* TAB 2: Google Sign In / Account Details */
            <div className="space-y-5">
              {/* Primary Real Firebase Google Sign-In Box */}
              <div className="bg-gradient-to-br from-slate-950 via-slate-900 to-slate-950 border border-amber-500/30 rounded-2xl p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      {isVerifiedCloud ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                      ) : (
                        <Lock className="w-4 h-4 text-amber-400 shrink-0" />
                      )}
                      <h4 className="font-bold text-sm text-white">
                        {isVerifiedCloud
                          ? 'เชื่อมต่อบัญชี Google (Firebase Auth) สำเร็จแล้ว'
                          : 'เข้าสู่ระบบ Google จริง เพื่อซิงค์ข้อมูลลูกค้า & บิลข้ามเครื่อง'}
                      </h4>
                    </div>
                    <p className="text-xs text-slate-400">
                      {isVerifiedCloud
                        ? `บัญชี ${currentUser?.email} ยืนยันตัวตนแล้ว — ข้อมูลลูกค้า สต็อก และบิลซิงค์ข้ามเครื่องได้จริง`
                        : 'ขณะนี้ใช้งานแบบออฟไลน์เฉพาะเครื่อง ข้อมูลลูกค้าและบิลจะยังไม่ถูกส่งขึ้น Cloud จนกว่าจะล็อกอิน Google'}
                    </p>
                  </div>

                  <button
                    onClick={handleRealGoogleSignIn}
                    disabled={isSigningInGoogle}
                    className="px-4 py-2.5 rounded-xl bg-white hover:bg-slate-100 text-slate-900 font-bold text-xs flex items-center justify-center gap-2.5 transition cursor-pointer shadow-md shrink-0 disabled:opacity-60"
                  >
                    {isSigningInGoogle ? (
                      <Loader2 className="w-4 h-4 animate-spin text-amber-600" />
                    ) : (
                      <svg className="w-4 h-4" viewBox="0 0 24 24">
                        <path
                          fill="#4285F4"
                          d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.66-5.17 3.66-9.17z"
                        />
                        <path
                          fill="#34A853"
                          d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.26 21.36 7.33 24 12 24z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.25C.45 8.18 0 9.99 0 12s.45 3.82 1.25 5.42l4.03-3.15z"
                        />
                        <path
                          fill="#EA4335"
                          d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.33 0 3.26 2.64 1.25 6.58l4.03 3.15c.95-2.83 3.6-4.98 6.72-4.98z"
                        />
                      </svg>
                    )}
                    <span>
                      {isSigningInGoogle
                        ? 'กำลังยืนยันกับ Google...'
                        : isVerifiedCloud
                        ? 'สลับบัญชี Google (Sign-In)'
                        : 'เข้าสู่ระบบด้วย Google'}
                    </span>
                  </button>
                </div>
              </div>

              {currentUser && (
                <div className="bg-slate-950/60 border border-slate-800 rounded-2xl p-5 space-y-4">
                  <div className="flex items-center justify-between border-b border-slate-800/80 pb-4 gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        src={currentUser.picture || 'https://lh3.googleusercontent.com/a/default-user=s96-c'}
                        alt={currentUser.name}
                        className="w-12 h-12 rounded-full border-2 border-amber-500/40 object-cover shrink-0"
                        referrerPolicy="no-referrer"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="font-bold text-sm sm:text-base text-white truncate">{currentUser.name}</h4>
                          <span className={`text-[11px] font-bold ${isVerifiedCloud ? 'text-emerald-400' : 'text-amber-400'}`}>
                            {isVerifiedCloud ? '· ยืนยันบัญชี Google แล้ว' : '· โปรไฟล์ในเครื่อง'}
                          </span>
                        </div>
                        <p className="text-xs text-slate-400 font-mono truncate">{currentUser.email}</p>
                        <div className="text-[11px] text-amber-400 mt-0.5 flex items-center gap-1.5">
                          <Shield className="w-3.5 h-3.5 shrink-0" />
                          <span>ระดับสิทธิ์: {currentUser.roleTitle}</span>
                        </div>
                      </div>
                    </div>

                    <button
                      onClick={handleLogout}
                      className="px-3 py-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shrink-0"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>ออกจากระบบ</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="bg-slate-900/80 border border-slate-800 p-3 rounded-xl">
                      <span className="text-slate-400 block text-[11px]">สถานะการซิงค์ข้อมูลส่วนตัวข้ามเครื่อง:</span>
                      {isVerifiedCloud ? (
                        <strong className="text-emerald-400 flex items-center gap-1 mt-0.5">
                          <CheckCircle2 className="w-3.5 h-3.5" /> พร้อมซิงค์ลูกค้า &amp; สต็อกขึ้น Cloud
                        </strong>
                      ) : (
                        <strong className="text-amber-300 flex items-center gap-1 mt-0.5">
                          <Lock className="w-3.5 h-3.5" /> เฉพาะเครื่องนี้ (ต้องล็อกอิน Google ด้านบน)
                        </strong>
                      )}
                    </div>
                    <div className="bg-slate-900/80 border border-slate-800 p-3 rounded-xl">
                      <span className="text-slate-400 block text-[11px]">สถานะล่าสุด:</span>
                      <strong className="text-slate-200 mt-0.5 block">{currentUser.lastLogin}</strong>
                    </div>
                  </div>

                  {/* Local Operator Switch (explicitly labeled as local device only) */}
                  <div className="pt-2 border-t border-slate-800/80 space-y-2">
                    <span className="text-xs font-bold text-slate-300 block">
                      เลือกโปรไฟล์แสดงชื่อบนบิล (เฉพาะเครื่องนี้):
                    </span>
                    <div className="flex flex-wrap gap-2">
                      <button
                        onClick={() => handleLocalProfileSwitch('sirisakkhacha@gmail.com', 'ช่างบอย (บอย อะไหล่ยนต์)', 'owner')}
                        className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs text-slate-200 transition cursor-pointer flex items-center gap-2"
                      >
                        <span className="w-2 h-2 rounded-full bg-amber-400" />
                        <span>ช่างบอย (เจ้าของร้าน · ในเครื่อง)</span>
                      </button>
                      <button
                        onClick={() => handleLocalProfileSwitch('mechanics@boyparts.garage', 'ทีมช่างซ่อมประจำอู่', 'mechanic')}
                        className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs text-slate-200 transition cursor-pointer flex items-center gap-2"
                      >
                        <span className="w-2 h-2 rounded-full bg-sky-400" />
                        <span>ทีมช่าง (ในเครื่อง)</span>
                      </button>
                      <button
                        onClick={() => setShowCustomLogin(!showCustomLogin)}
                        className="text-xs text-amber-400 hover:underline cursor-pointer px-2"
                      >
                        {showCustomLogin ? 'ซ่อนฟอร์ม' : 'กำหนดชื่อ/อีเมลในเครื่องเอง...'}
                      </button>
                    </div>

                    {showCustomLogin && (
                      <form onSubmit={handleCustomLocalProfile} className="bg-slate-950 p-4 rounded-xl border border-slate-800 text-left space-y-3 mt-2">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <div>
                            <label className="text-[11px] text-slate-400 block mb-1">อีเมลแสดงบนโปรไฟล์</label>
                            <input
                              type="email"
                              required
                              value={customLoginEmail}
                              onChange={(e) => setCustomLoginEmail(e.target.value)}
                              placeholder="your-account@gmail.com"
                              className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-white"
                            />
                          </div>
                          <div>
                            <label className="text-[11px] text-slate-400 block mb-1">ชื่อผู้ใช้งาน</label>
                            <input
                              type="text"
                              value={customLoginName}
                              onChange={(e) => setCustomLoginName(e.target.value)}
                              placeholder="ชื่อ-นามสกุล หรือชื่อเล่น"
                              className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-white"
                            />
                          </div>
                        </div>
                        <button
                          type="submit"
                          className="px-4 py-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs rounded-lg transition cursor-pointer"
                        >
                          บันทึกโปรไฟล์ในเครื่อง
                        </button>
                      </form>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer with Copy Link button */}
        <div className="p-3.5 border-t border-slate-800 bg-slate-950/80 flex flex-wrap items-center justify-between gap-2 text-xs">
          <button
            onClick={handleCopyAccessLink}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200 transition cursor-pointer font-medium"
          >
            {copiedLink ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-400" />
                <span className="text-emerald-300">คัดลอกลิงก์แล้ว!</span>
              </>
            ) : (
              <>
                <Link2 className="w-3.5 h-3.5 text-slate-400" />
                <span>คัดลอกลิงก์ (Copy Link)</span>
              </>
            )}
          </button>

          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold transition cursor-pointer"
          >
            เสร็จสิ้น
          </button>
        </div>
      </div>
    </div>
  );
};
