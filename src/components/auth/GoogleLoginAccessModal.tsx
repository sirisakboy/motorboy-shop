import React, { useState, useEffect } from 'react';
import {
  X,
  Users,
  Shield,
  KeyRound,
  UserCheck,
  UserPlus,
  Mail,
  Lock,
  Globe,
  Link2,
  Check,
  Trash2,
  ChevronDown,
  LogOut,
  Sparkles,
  CheckCircle2,
  Layers,
  ArrowRight,
  ShieldAlert,
  Building2,
  Info
} from 'lucide-react';
import { authService, ROLE_LABELS } from '../../services/authService';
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

  // Custom Google Login input
  const [customLoginEmail, setCustomLoginEmail] = useState('');
  const [customLoginName, setCustomLoginName] = useState('');
  const [customLoginRole, setCustomLoginRole] = useState<UserRole>('owner');
  const [showCustomLogin, setShowCustomLogin] = useState(false);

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
    }, 3000);
  };

  const handleQuickLogin = (email: string, name: string, role: UserRole) => {
    authService.loginWithGoogle(email, name, role);
    showTempMessage(`เข้าสู่ระบบด้วยบัญชี Google (${email}) สำเร็จแล้ว`);
  };

  const handleCustomGoogleLogin = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customLoginEmail.trim()) return;
    authService.loginWithGoogle(
      customLoginEmail.trim(),
      customLoginName.trim() || customLoginEmail.split('@')[0],
      customLoginRole
    );
    showTempMessage(`เข้าสู่ระบบด้วยบัญชี ${customLoginEmail} สำเร็จแล้ว`);
    setShowCustomLogin(false);
  };

  const handleLogout = () => {
    authService.logout();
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
      if (confirm('ต้องการยกเลิกสิทธิ์การเข้าถึงของผู้ใช้นี้ใช่หรือไม่?')) {
        authService.removeMember(memberId);
        showTempMessage('ลบสิทธิ์การเข้าถึงเรียบร้อยแล้ว');
      }
    } else {
      authService.updateMemberRole(memberId, role as UserRole);
      showTempMessage('อัปเดตระดับสิทธิ์เรียบร้อย');
    }
  };

  const handleCopyAccessLink = () => {
    const link = window.location.origin;
    navigator.clipboard.writeText(link);
    setCopiedLink(true);
    showTempMessage('คัดลอกลิงก์การเข้าถึงระบบร้าน บอย อะไหล่ยนต์ แล้ว');
    setTimeout(() => setCopiedLink(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/75 backdrop-blur-xs animate-fadeIn">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-2xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden text-slate-100">
        
        {/* Header matching Google Workspace sharing dialog */}
        <div className="p-4 border-b border-slate-800 flex items-center justify-between bg-slate-950/80">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center border border-slate-700 shadow-inner">
              {/* Google G Multi-color Icon */}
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
              <div className="flex items-center gap-2">
                <h3 className="font-bold text-base text-white">
                  เข้าสู่ระบบ & สิทธิ์การเข้าถึง Google
                </h3>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-bold border border-amber-500/30">
                  บอย อะไหล่ยนต์
                </span>
              </div>
              <p className="text-xs text-slate-400">
                People and groups with access • Google Account Integration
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

        {/* Temporary status message */}
        {actionMessage && (
          <div className="bg-emerald-500/10 border-b border-emerald-500/30 px-4 py-2 text-xs text-emerald-400 flex items-center gap-2 animate-fadeIn">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{actionMessage}</span>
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
            <span>People and groups with access</span>
            <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-slate-800 text-slate-300 font-mono">
              {members.length}
            </span>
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
            <span>บัญชีผู้ใช้งาน Google ({currentUser ? currentUser.name.split(' ')[0] : 'ยังไม่ล็อกอิน'})</span>
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto custom-scrollbar p-4 sm:p-6 space-y-6">
          {activeTab === 'access' ? (
            /* TAB 1: People and groups with access */
            <div className="space-y-5">
              {/* Add People and Groups Form */}
              <form onSubmit={handleAddMember} className="space-y-3 bg-slate-950/60 p-3.5 rounded-xl border border-slate-800">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                    <UserPlus className="w-3.5 h-3.5 text-amber-400" />
                    <span>เพิ่มผู้คนและกลุ่ม (Add people and groups)</span>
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
                      placeholder="อีเมลผู้ใช้ หรือกลุ่ม (เช่น mechanic@gmail.com)"
                      value={newEmail}
                      onChange={(e) => setNewEmail(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-800 focus:border-amber-500/60 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder-slate-500 outline-none"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <input
                      type="text"
                      placeholder="ชื่อ หรือแผนก (ระบุหรือไม่ก็ได้)"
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
                    * ผู้ที่ได้รับสิทธิ์สามารถล็อกอินด้วย Google Account เพื่อเข้าจัดการระบบร้านได้ทันที
                  </span>
                  <button
                    type="submit"
                    className="px-4 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs transition cursor-pointer shadow-xs"
                  >
                    เพิ่มสิทธิ์เข้าถึง
                  </button>
                </div>
              </form>

              {/* People and groups with access list */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="font-bold text-xs text-slate-300 uppercase tracking-wider flex items-center gap-2">
                    <Shield className="w-3.5 h-3.5 text-emerald-400" />
                    <span>ผู้คนและกลุ่มที่มีสิทธิ์เข้าถึง (People and groups with access)</span>
                  </h4>
                  <span className="text-[11px] text-slate-500 font-mono">
                    {members.length} สิทธิ์ในระบบ
                  </span>
                </div>

                <div className="space-y-2">
                  {members.map((member) => {
                    const isSelf = currentUser?.email.toLowerCase() === member.email.toLowerCase();

                    return (
                      <div
                        key={member.id}
                        className="bg-slate-950/40 border border-slate-800/80 hover:border-slate-700/80 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition"
                      >
                        {/* Member Identity */}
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
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-xs text-white">{member.name}</span>
                              {member.isOwner && (
                                <span className="text-[10px] px-1.5 py-0.2 rounded-md bg-amber-500/20 text-amber-300 font-bold border border-amber-500/30">
                                  เจ้าของหลัก
                                </span>
                              )}
                              {isSelf && (
                                <span className="text-[10px] px-1.5 py-0.2 rounded-md bg-emerald-500/20 text-emerald-300 font-bold border border-emerald-500/30">
                                  คุณ (กำลังใช้งาน)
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

                        {/* Role Selector & Action */}
                        <div className="flex items-center gap-2 self-end sm:self-center">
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
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* General Access Section (Official Google Workspace style) */}
              <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="font-bold text-xs text-slate-300 uppercase tracking-wider flex items-center gap-2">
                    <Globe className="w-3.5 h-3.5 text-sky-400" />
                    <span>การเข้าถึงทั่วไป (General access)</span>
                  </h4>
                </div>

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
                          ? 'เฉพาะผู้ที่มีสิทธิ์ในรายชื่อด้านบนเท่านั้นที่สามารถเปิดและบันทึกข้อมูลได้'
                          : 'ทุกคนในร้าน บอย อะไหล่ยนต์ ที่มีลิงก์สามารถเปิดดูระบบและเช็คสต็อกได้'}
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
            <div className="space-y-6">
              {currentUser ? (
                /* Signed-in View */
                <div className="bg-slate-950/60 border border-slate-800 rounded-2xl p-5 space-y-4">
                  <div className="flex items-center justify-between border-b border-slate-800/80 pb-4">
                    <div className="flex items-center gap-3">
                      <img
                        src={currentUser.picture || 'https://lh3.googleusercontent.com/a/default-user=s96-c'}
                        alt={currentUser.name}
                        className="w-12 h-12 rounded-full border-2 border-amber-500/40 object-cover"
                        referrerPolicy="no-referrer"
                      />
                      <div>
                        <div className="flex items-center gap-2">
                          <h4 className="font-bold text-sm sm:text-base text-white">{currentUser.name}</h4>
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 font-bold border border-emerald-500/30">
                            เข้าสู่ระบบแล้ว
                          </span>
                        </div>
                        <p className="text-xs text-slate-400 font-mono">{currentUser.email}</p>
                        <div className="text-[11px] text-amber-400 mt-0.5 flex items-center gap-1.5">
                          <Shield className="w-3.5 h-3.5" />
                          <span>ระดับสิทธิ์: {currentUser.roleTitle}</span>
                        </div>
                      </div>
                    </div>

                    <button
                      onClick={handleLogout}
                      className="px-3 py-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>ออกจากระบบ</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="bg-slate-900/80 border border-slate-800 p-3 rounded-xl">
                      <span className="text-slate-400 block text-[11px]">สถานะการเข้าสู่ระบบ:</span>
                      <strong className="text-emerald-400 flex items-center gap-1 mt-0.5">
                        <CheckCircle2 className="w-3.5 h-3.5" /> บัญชี Google ได้รับการยืนยัน
                      </strong>
                    </div>
                    <div className="bg-slate-900/80 border border-slate-800 p-3 rounded-xl">
                      <span className="text-slate-400 block text-[11px]">เข้าใช้งานล่าสุด:</span>
                      <strong className="text-slate-200 mt-0.5 block">{currentUser.lastLogin}</strong>
                    </div>
                  </div>

                  {/* Switch account options */}
                  <div className="pt-2 border-t border-slate-800/80">
                    <span className="text-xs font-bold text-slate-300 block mb-2">
                      สลับบัญชี Google ประจำร้าน:
                    </span>
                    <div className="flex flex-wrap gap-2">
                      <button
                        onClick={() => handleQuickLogin('sirisakkhacha@gmail.com', 'ช่างบอย (บอย อะไหล่ยนต์)', 'owner')}
                        className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-850 border border-slate-700 text-xs text-slate-200 transition cursor-pointer flex items-center gap-2"
                      >
                        <span className="w-2 h-2 rounded-full bg-amber-400" />
                        <span>sirisakkhacha@gmail.com (เจ้าของร้าน)</span>
                      </button>
                      <button
                        onClick={() => handleQuickLogin('mechanics@boyparts.garage', 'ทีมช่างซ่อมประจำอู่', 'mechanic')}
                        className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-850 border border-slate-700 text-xs text-slate-200 transition cursor-pointer flex items-center gap-2"
                      >
                        <span className="w-2 h-2 rounded-full bg-sky-400" />
                        <span>mechanics@boyparts.garage (ทีมช่าง)</span>
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                /* Logged Out View */
                <div className="text-center py-6 space-y-4">
                  <div className="w-16 h-16 rounded-full bg-white/10 border border-slate-700 mx-auto flex items-center justify-center shadow-lg">
                    <svg className="w-8 h-8" viewBox="0 0 24 24">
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
                    <h4 className="font-bold text-base text-white">เข้าสู่ระบบด้วยบัญชี Google</h4>
                    <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
                      เชื่อมต่อบัญชี Google ของท่านเพื่อจัดการงานซ่อม อะไหล่ และสิทธิ์ทีมงานในร้านบอย อะไหล่ยนต์
                    </p>
                  </div>

                  {/* Primary Google Login Button */}
                  <div className="pt-2 flex flex-col items-center gap-3">
                    <button
                      onClick={() => handleQuickLogin('sirisakkhacha@gmail.com', 'ช่างบอย (บอย อะไหล่ยนต์)', 'owner')}
                      className="w-full max-w-sm py-2.5 px-4 rounded-xl bg-white hover:bg-slate-100 text-slate-900 font-bold text-xs flex items-center justify-center gap-3 transition cursor-pointer shadow-md"
                    >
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
                      <span>ดำเนินการต่อด้วย sirisakkhacha@gmail.com</span>
                    </button>

                    <button
                      onClick={() => setShowCustomLogin(!showCustomLogin)}
                      className="text-xs text-amber-400 hover:underline cursor-pointer"
                    >
                      {showCustomLogin ? 'ซ่อนการระบุบัญชีอื่น' : 'ใช้บัญชี Google อื่น (Google Workspace / Gmail)...'}
                    </button>
                  </div>

                  {showCustomLogin && (
                    <form onSubmit={handleCustomGoogleLogin} className="max-w-sm mx-auto bg-slate-950 p-4 rounded-xl border border-slate-800 text-left space-y-3">
                      <div>
                        <label className="text-[11px] text-slate-400 block mb-1">อีเมล Google (@gmail.com / domain)</label>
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
                      <button
                        type="submit"
                        className="w-full py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs rounded-lg transition"
                      >
                        เข้าสู่ระบบด้วยบัญชีนี้
                      </button>
                    </form>
                  )}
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
