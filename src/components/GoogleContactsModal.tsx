import React, { useState, useEffect } from 'react';
import {
  X,
  Search,
  UserPlus,
  RefreshCw,
  Phone,
  Mail,
  Building2,
  Trash2,
  Check,
  AlertTriangle,
  UploadCloud,
  ShieldCheck,
  LogOut,
  Sparkles
} from 'lucide-react';
import {
  googleSignIn,
  initAuth,
  logoutGoogle,
  getAccessToken,
} from '../services/googleAuthService';
import {
  googleContactsService,
  GoogleContactPerson,
} from '../services/googleContactsService';
import { Customer } from '../types';

interface GoogleContactsModalProps {
  isOpen: boolean;
  onClose: () => void;
  garageCustomers: Customer[];
  onImportCustomer: (customer: Omit<Customer, 'id' | 'totalSpent' | 'repairCount' | 'lastVisit'>) => void;
  onSelectCustomerForNewCase?: (customer: Customer) => void;
  onSelectCustomerForInvoice?: (customer: Customer) => void;
}

export const GoogleContactsModal: React.FC<GoogleContactsModalProps> = ({
  isOpen,
  onClose,
  garageCustomers,
  onImportCustomer,
  onSelectCustomerForNewCase,
  onSelectCustomerForInvoice,
}) => {
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [userName, setUserName] = useState<string | null>(null);
  const [contacts, setContacts] = useState<GoogleContactPerson[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Tabs: 'contacts' | 'export_garage' | 'create_new'
  const [activeTab, setActiveTab] = useState<'contacts' | 'export_garage' | 'create_new'>('contacts');

  // New Contact Form
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPlate, setNewPlate] = useState('');
  const [newModel, setNewModel] = useState('');
  const [newNotes, setNewNotes] = useState('');

  // Confirmation Modal state for destructive/mutating actions
  const [confirmDialog, setConfirmDialog] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    confirmLabel: string;
    isDestructive?: boolean;
    action: () => Promise<void>;
  } | null>(null);

  // Check auth state on mount
  useEffect(() => {
    if (!isOpen) return;

    const unsubscribe = initAuth(
      (user, token) => {
        setIsAuthenticated(true);
        setUserEmail(user.email);
        setUserName(user.displayName || user.email);
        fetchContactsList();
      },
      () => {
        getAccessToken().then((token) => {
          if (token) {
            setIsAuthenticated(true);
            fetchContactsList();
          } else {
            setIsAuthenticated(false);
          }
        });
      }
    );

    return () => unsubscribe();
  }, [isOpen]);

  const handleGoogleSignIn = async () => {
    setError(null);
    setLoading(true);
    try {
      const res = await googleSignIn();
      if (res) {
        setIsAuthenticated(true);
        setUserEmail(res.user.email);
        setUserName(res.user.displayName || res.user.email);
        setSuccessMsg('เข้าสู่ระบบ Google Contacts สำเร็จแล้ว!');
        fetchContactsList();
      }
    } catch (err: any) {
      console.error('Sign-in error:', err);
      setError(err?.message || 'การเข้าสู่ระบบ Google ล้มเหลว');
    } finally {
      setLoading(false);
    }
  };

  const handleSignOut = async () => {
    await logoutGoogle();
    setIsAuthenticated(false);
    setUserEmail(null);
    setUserName(null);
    setContacts([]);
    setSuccessMsg('ออกจากระบบ Google Contacts แล้ว');
  };

  const fetchContactsList = async (forceRefresh = false) => {
    setLoading(true);
    setError(null);
    try {
      const data = await googleContactsService.listContacts(60, forceRefresh);
      setContacts(data.connections);
    } catch (err: any) {
      console.error('Fetch contacts error:', err);
      setError(err?.message || 'ไม่สามารถโหลดรายชื่อจาก Google Contacts ได้');
    } finally {
      setLoading(false);
    }
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) {
      fetchContactsList();
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const results = await googleContactsService.searchContacts(searchQuery);
      setContacts(results);
    } catch (err: any) {
      console.error('Search error:', err);
      setError(err?.message || 'ค้นหา Contacts ล้มเหลว');
    } finally {
      setLoading(false);
    }
  };

  const handleImportToGarage = (contact: GoogleContactPerson) => {
    const name =
      contact.names?.[0]?.displayName ||
      `${contact.names?.[0]?.givenName || ''} ${contact.names?.[0]?.familyName || ''}`.trim() ||
      'ลูกค้า Google Contacts';
    const phone = contact.phoneNumbers?.[0]?.value || '';
    const email = contact.emailAddresses?.[0]?.value || '';

    // Extract licensePlate or bikeModel if stored in userDefined or notes
    let licensePlate = '';
    let bikeModel = 'Honda Wave 110i';
    let notes = '';

    contact.userDefined?.forEach((ud) => {
      if (ud.key === 'ทะเบียนรถ' && ud.value) licensePlate = ud.value;
      if (ud.key === 'รุ่นรถมอเตอร์ไซค์' && ud.value) bikeModel = ud.value;
    });

    const bio = contact.biographies?.[0]?.value || '';
    if (bio) {
      notes = bio;
      // Try to parse plate/model if in notes
      const plateMatch = bio.match(/ทะเบียน:\s*([^\n\r]+)/);
      if (plateMatch && !licensePlate) licensePlate = plateMatch[1].trim();
      const modelMatch = bio.match(/รุ่นรถ:\s*([^\n\r]+)/);
      if (modelMatch) bikeModel = modelMatch[1].trim();
    }

    if (!notes && email) {
      notes = `Email: ${email}`;
    }

    onImportCustomer({
      name,
      phone,
      licensePlate,
      bikeModel,
      notes,
    });

    setSuccessMsg(`นำเข้าคุณ "${name}" เข้าสู่ฐานข้อมูลลูกค้าในอู่เรียบร้อยแล้ว!`);
    setTimeout(() => setSuccessMsg(null), 4000);
  };

  const confirmCreateContact = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;

    setConfirmDialog({
      isOpen: true,
      title: 'ยืนยันการเพิ่มรายชื่อลง Google Contacts',
      message: `คุณต้องการบันทึกรายชื่อ "${newName.trim()}" (เบอร์: ${newPhone || '-'}, ทะเบียน: ${newPlate || '-'}) ไปยัง Google Contacts ของบัญชี ${userEmail || 'เจ้าของร้าน'} ใช่หรือไม่?`,
      confirmLabel: 'ยืนยันบันทึก',
      action: async () => {
        setLoading(true);
        try {
          await googleContactsService.createContact({
            name: newName,
            phone: newPhone,
            email: newEmail,
            licensePlate: newPlate,
            bikeModel: newModel,
            notes: newNotes,
          });
          setSuccessMsg(`เพิ่มคุณ "${newName}" ลงใน Google Contacts สำเร็จแล้ว!`);
          setNewName('');
          setNewPhone('');
          setNewEmail('');
          setNewPlate('');
          setNewModel('');
          setNewNotes('');
          setActiveTab('contacts');
          fetchContactsList();
        } catch (err: any) {
          setError(err?.message || 'ไม่สามารถสร้างรายชื่อได้');
        } finally {
          setLoading(false);
          setConfirmDialog(null);
        }
      },
    });
  };

  const confirmExportGarageCustomer = (customer: Customer) => {
    setConfirmDialog({
      isOpen: true,
      title: 'ส่งออกลูกค้าไปยัง Google Contacts',
      message: `คุณต้องการบันทึกข้อมูลลูกค้า "${customer.name}" (เบอร์: ${customer.phone}, ทะเบียน: ${customer.licensePlate}) ไปยัง Google Contacts เพื่อให้ซิงค์ลงมือถือใช่หรือไม่?`,
      confirmLabel: 'ส่งออกไปยัง Google Contacts',
      action: async () => {
        setLoading(true);
        try {
          await googleContactsService.createContact({
            name: customer.name,
            phone: customer.phone,
            licensePlate: customer.licensePlate,
            bikeModel: customer.bikeModel,
            notes: customer.notes,
          });
          setSuccessMsg(`ส่งออกคุณ "${customer.name}" ไปยัง Google Contacts สำเร็จแล้ว!`);
          fetchContactsList();
        } catch (err: any) {
          setError(err?.message || 'ส่งออกล้มเหลว');
        } finally {
          setLoading(false);
          setConfirmDialog(null);
        }
      },
    });
  };

  const confirmDeleteContact = (contact: GoogleContactPerson) => {
    const name = contact.names?.[0]?.displayName || 'รายชื่อนี้';
    setConfirmDialog({
      isOpen: true,
      title: 'ยืนยันการลบรายชื่อจาก Google Contacts',
      message: `คุณแน่ใจหรือไม่ที่จะลบ "${name}" ออกจาก Google Contacts? การกระทำนี้ไม่สามารถย้อนกลับได้`,
      confirmLabel: 'ลบรายชื่อ',
      isDestructive: true,
      action: async () => {
        setLoading(true);
        try {
          await googleContactsService.deleteContact(contact.resourceName);
          setSuccessMsg(`ลบ "${name}" จาก Google Contacts สำเร็จแล้ว`);
          setContacts((prev) => prev.filter((c) => c.resourceName !== contact.resourceName));
        } catch (err: any) {
          setError(err?.message || 'ลบรายชื่อล้มเหลว');
        } finally {
          setLoading(false);
          setConfirmDialog(null);
        }
      },
    });
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-xs">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-4xl max-h-[92dvh] flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="p-4 border-b border-slate-800 flex items-center justify-between bg-slate-950/80">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-blue-500/10 text-blue-400 border border-blue-500/20">
              <svg className="w-5 h-5" viewBox="0 0 24 24" fill="currentColor">
                <path d="M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm-7 3c1.93 0 3.5 1.57 3.5 3.5S13.93 13 12 13s-3.5-1.57-3.5-3.5S10.07 6 12 6zm7 13H5v-.23c0-.62.28-1.2.76-1.58C7.47 15.82 9.64 15 12 15s4.53.82 6.24 2.19c.48.38.76.97.76 1.58V19z" />
              </svg>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-bold text-base text-white">Google Contacts (สมุดรายชื่อลูกค้า)</h3>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-300 border border-blue-500/30">
                  Google Workspace
                </span>
              </div>
              <p className="text-xs text-slate-400">
                เชื่อมต่อสมุดรายชื่อ Google เข้ากับอู่ นำเข้ารายชื่อลูกค้า และซิงค์เบอร์โทร-ทะเบียนรถลงโทรศัพท์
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

        {/* Auth Bar & Status */}
        <div className="px-4 py-3 bg-slate-950/50 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
          {isAuthenticated ? (
            <div className="flex items-center gap-2">
              <div className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse"></div>
              <span className="text-slate-300">
                เชื่อมต่อบัญชี Google:{' '}
                <strong className="text-emerald-400 font-mono">{userEmail}</strong>
              </span>
              <button
                onClick={handleSignOut}
                className="ml-2 text-slate-400 hover:text-rose-400 text-[11px] flex items-center gap-1 transition cursor-pointer"
                title="ออกจากระบบ Google"
              >
                <LogOut className="w-3 h-3" />
                <span>ออกจากระบบ</span>
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2 text-slate-300">
              <div className="w-2.5 h-2.5 rounded-full bg-amber-400"></div>
              <span>ยังไม่ได้เชื่อมต่อ Google Contacts เพื่อดึงหรือบันทึกรายชื่อ</span>
            </div>
          )}

          {/* Official Sign in with Google Button (Styled per guidelines) */}
          {!isAuthenticated && (
            <button
              onClick={handleGoogleSignIn}
              disabled={loading}
              className="inline-flex items-center justify-center gap-2 px-3 py-1.5 bg-white text-slate-800 hover:bg-slate-100 rounded-lg text-xs font-semibold shadow-sm transition cursor-pointer border border-slate-300"
            >
              <svg className="w-4 h-4" viewBox="0 0 48 48">
                <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
              </svg>
              <span>{loading ? 'กำลังเข้าสู่ระบบ...' : 'Sign in with Google (Contacts)'}</span>
            </button>
          )}

          {isAuthenticated && (
            <button
              onClick={() => fetchContactsList(true)}
              disabled={loading}
              className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white text-xs flex items-center gap-1.5 transition cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-blue-400' : ''}`} />
              <span>รีเฟรชรายชื่อ</span>
            </button>
          )}
        </div>

        {/* Notifications */}
        {error && (
          <div className="mx-4 mt-3 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>{error}</span>
            </div>
            <button onClick={() => setError(null)} className="text-rose-400 hover:text-white">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {successMsg && (
          <div className="mx-4 mt-3 p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Check className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>{successMsg}</span>
            </div>
            <button onClick={() => setSuccessMsg(null)} className="text-emerald-400 hover:text-white">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Tab Navigation */}
        <div className="flex border-b border-slate-800 bg-slate-950/30 px-4 pt-2 gap-2 text-xs">
          <button
            onClick={() => setActiveTab('contacts')}
            className={`pb-2.5 px-3 font-semibold border-b-2 transition cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'contacts'
                ? 'border-blue-500 text-blue-400'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <span>รายชื่อใน Google Contacts</span>
            <span className="text-[10px] px-1.5 py-px rounded-full bg-slate-800 text-slate-300 font-mono">
              {contacts.length}
            </span>
          </button>

          <button
            onClick={() => setActiveTab('export_garage')}
            className={`pb-2.5 px-3 font-semibold border-b-2 transition cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'export_garage'
                ? 'border-blue-500 text-blue-400'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <UploadCloud className="w-3.5 h-3.5" />
            <span>ส่งออกลูกค้าในอู่ ({garageCustomers.length})</span>
          </button>

          <button
            onClick={() => setActiveTab('create_new')}
            className={`pb-2.5 px-3 font-semibold border-b-2 transition cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'create_new'
                ? 'border-blue-500 text-blue-400'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>เพิ่มรายชื่อใหม่</span>
          </button>
        </div>

        {/* Tab 1: Google Contacts List */}
        {activeTab === 'contacts' && (
          <div className="flex-1 flex flex-col min-h-0">
            {/* Search Input */}
            <div className="p-3 border-b border-slate-800/80 bg-slate-950/20">
              <form onSubmit={handleSearch} className="flex gap-2">
                <div className="flex-1 relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    placeholder="ค้นหารายชื่อใน Google Contacts (ชื่อ, เบอร์โทร, อีเมล)..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl pl-9 pr-3 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-semibold cursor-pointer transition shadow-xs"
                >
                  ค้นหา
                </button>
              </form>
            </div>

            {/* List */}
            <div className="flex-1 overflow-y-auto custom-scrollbar p-4 space-y-2.5">
              {!isAuthenticated ? (
                <div className="text-center py-12 space-y-3">
                  <div className="w-12 h-12 rounded-2xl bg-blue-500/10 text-blue-400 border border-blue-500/20 flex items-center justify-center mx-auto">
                    <ShieldCheck className="w-6 h-6" />
                  </div>
                  <div>
                    <h4 className="font-bold text-white text-sm">เข้าสู่ระบบเพื่อใช้งาน Google Contacts</h4>
                    <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto">
                      เชื่อมต่อกับบัญชี Google เพื่อดึงรายชื่อลูกค้า โทรออก หรือซิงค์ข้อมูลรถกับโทรศัพท์มือถือของคุณ
                    </p>
                  </div>
                  <button
                    onClick={handleGoogleSignIn}
                    className="px-4 py-2 bg-white text-slate-900 rounded-xl text-xs font-bold hover:bg-slate-100 transition inline-flex items-center gap-2 cursor-pointer shadow-md"
                  >
                    <span>Sign in with Google</span>
                  </button>
                </div>
              ) : loading && contacts.length === 0 ? (
                <div className="text-center py-12 text-slate-400 text-xs">
                  <RefreshCw className="w-6 h-6 animate-spin mx-auto text-blue-400 mb-2" />
                  <span>กำลังโหลดรายชื่อจาก Google Contacts...</span>
                </div>
              ) : contacts.length === 0 ? (
                <div className="text-center py-12 text-slate-500 text-xs space-y-2">
                  <p>ไม่พบรายชื่อใน Google Contacts</p>
                  <p className="text-[11px] text-slate-600">
                    คุณสามารถกดแท็บ "ส่งออกลูกค้าในอู่" หรือ "เพิ่มรายชื่อใหม่" เพื่อเริ่มบันทึกลง Google Contacts ได้ครับ
                  </p>
                </div>
              ) : (
                contacts.map((c) => {
                  const name =
                    c.names?.[0]?.displayName ||
                    `${c.names?.[0]?.givenName || ''} ${c.names?.[0]?.familyName || ''}`.trim() ||
                    'ไม่ระบุชื่อ';
                  const phone = c.phoneNumbers?.[0]?.value || '';
                  const email = c.emailAddresses?.[0]?.value || '';
                  const org = c.organizations?.[0]?.name || '';
                  const bio = c.biographies?.[0]?.value || '';

                  // Check if already in garage customers
                  const isImported = garageCustomers.some(
                    (gc) =>
                      gc.name.toLowerCase() === name.toLowerCase() ||
                      (phone && gc.phone && gc.phone.replace(/\D/g, '') === phone.replace(/\D/g, ''))
                  );

                  return (
                    <div
                      key={c.resourceName}
                      className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800 hover:border-blue-500/40 transition flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <h4 className="font-bold text-sm text-white">{name}</h4>
                          {isImported ? (
                            <span className="text-[9px] px-1.5 py-px rounded-md bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 flex items-center gap-1">
                              <Check className="w-2.5 h-2.5" /> ในฐานข้อมูลอู่แล้ว
                            </span>
                          ) : (
                            <span className="text-[9px] px-1.5 py-px rounded-md bg-blue-500/20 text-blue-300 border border-blue-500/30">
                              Google
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
                          {phone && (
                            <span className="flex items-center gap-1 text-slate-300">
                              <Phone className="w-3.5 h-3.5 text-blue-400" />
                              <a href={`tel:${phone}`} className="hover:underline">
                                {phone}
                              </a>
                            </span>
                          )}
                          {email && (
                            <span className="flex items-center gap-1 text-slate-400">
                              <Mail className="w-3.5 h-3.5 text-slate-500" />
                              {email}
                            </span>
                          )}
                          {org && (
                            <span className="flex items-center gap-1 text-amber-300">
                              <Building2 className="w-3.5 h-3.5 text-amber-400" />
                              {org}
                            </span>
                          )}
                        </div>

                        {bio && (
                          <p className="text-[11px] text-slate-400 bg-slate-900/60 px-2 py-1 rounded border border-slate-800/80 max-w-xl truncate">
                            {bio}
                          </p>
                        )}
                      </div>

                      {/* Action buttons */}
                      <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                        <button
                          onClick={() => handleImportToGarage(c)}
                          className="px-2.5 py-1.5 rounded-lg bg-blue-600/20 hover:bg-blue-600 text-blue-300 hover:text-white text-xs font-semibold flex items-center gap-1 transition cursor-pointer border border-blue-500/30"
                          title="นำเข้าข้อมูลเป็นลูกค้าประจำของอู่"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>{isImported ? 'อัปเดตลงอู่' : 'นำเข้าลงอู่'}</span>
                        </button>

                        <button
                          onClick={() => confirmDeleteContact(c)}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 transition cursor-pointer"
                          title="ลบรายชื่อนี้ออกจาก Google Contacts"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* Tab 2: Export Garage Customers to Google Contacts */}
        {activeTab === 'export_garage' && (
          <div className="flex-1 overflow-y-auto custom-scrollbar p-4 space-y-3">
            <div className="p-3 bg-blue-500/10 border border-blue-500/20 rounded-xl text-xs text-blue-300 flex items-start gap-2">
              <Sparkles className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
              <div>
                <strong>ซิงค์ข้อมูลลูกค้าและทะเบียนรถลงมือถือ:</strong> เมื่อส่งออกลูกค้าไปยัง Google Contacts ข้อมูลชื่อ, เบอร์โทร, ทะเบียนรถ, และรุ่นรถจะซิงค์ลงในแอป Contacts บนโทรศัพท์ของช่างบอยทันที เวลาลูกค้าโทรเข้ามาจะขึ้นชื่อและรุ่นรถชัดเจน!
              </div>
            </div>

            <div className="space-y-2">
              {garageCustomers.map((gc) => (
                <div
                  key={gc.id}
                  className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 hover:border-blue-500/40 transition flex items-center justify-between gap-3 text-xs"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-white text-sm">{gc.name}</span>
                      {gc.licensePlate && (
                        <span className="font-mono text-[10px] px-1.5 py-px rounded bg-slate-800 text-slate-300 border border-slate-700">
                          {gc.licensePlate}
                        </span>
                      )}
                    </div>
                    <div className="text-slate-400 flex items-center gap-3 mt-1">
                      <span>เบอร์: {gc.phone || '-'}</span>
                      <span className="text-amber-400">รุ่น: {gc.bikeModel}</span>
                    </div>
                  </div>

                  <button
                    onClick={() => confirmExportGarageCustomer(gc)}
                    disabled={!isAuthenticated || loading}
                    className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold flex items-center gap-1.5 transition cursor-pointer shadow-xs disabled:opacity-50"
                  >
                    <UploadCloud className="w-3.5 h-3.5" />
                    <span>ส่งออกไป Google</span>
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Tab 3: Create New Contact */}
        {activeTab === 'create_new' && (
          <div className="flex-1 overflow-y-auto custom-scrollbar p-4">
            <form onSubmit={confirmCreateContact} className="max-w-2xl mx-auto space-y-3.5">
              <div className="text-xs font-bold text-blue-400 flex items-center gap-1.5">
                <UserPlus className="w-4 h-4" />
                <span>กรอกข้อมูลเพื่อบันทึกลง Google Contacts โดยตรง</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-semibold text-slate-400 block mb-1">ชื่อ-นามสกุล *</label>
                  <input
                    type="text"
                    required
                    placeholder="เช่น คุณเอกชัย สายซิ่ง"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-slate-400 block mb-1">เบอร์โทรศัพท์</label>
                  <input
                    type="tel"
                    placeholder="เช่น 089-xxx-xxxx"
                    value={newPhone}
                    onChange={(e) => setNewPhone(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-slate-400 block mb-1">อีเมล (ถ้ามี)</label>
                  <input
                    type="email"
                    placeholder="customer@email.com"
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-slate-400 block mb-1">ป้ายทะเบียนรถ</label>
                  <input
                    type="text"
                    placeholder="เช่น 1กข 4567 กทม."
                    value={newPlate}
                    onChange={(e) => setNewPlate(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="text-[11px] font-semibold text-slate-400 block mb-1">รุ่นรถจักรยานยนต์</label>
                  <input
                    type="text"
                    placeholder="เช่น Yamaha Aerox 155"
                    value={newModel}
                    onChange={(e) => setNewModel(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="text-[11px] font-semibold text-slate-400 block mb-1">หมายเหตุบันทึก</label>
                  <textarea
                    rows={2}
                    placeholder="เช่น ช่างซ่อมประจำ: ช่างบอย, ลูกค้าช่างเครื่องยนต์"
                    value={newNotes}
                    onChange={(e) => setNewNotes(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setActiveTab('contacts')}
                  className="px-3.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-xs font-semibold cursor-pointer"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  disabled={!isAuthenticated || loading}
                  className="px-4 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-bold transition cursor-pointer shadow-md disabled:opacity-50 flex items-center gap-1.5"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>บันทึกลง Google Contacts</span>
                </button>
              </div>
            </form>
          </div>
        )}
      </div>

      {/* Explicit User Confirmation Dialog (MANDATORY per Workspace Integration skill) */}
      {confirmDialog && (
        <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-black/85 backdrop-blur-xs">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-md w-full p-5 space-y-4 shadow-2xl">
            <div className="flex items-center gap-3">
              <div
                className={`p-2.5 rounded-xl ${
                  confirmDialog.isDestructive
                    ? 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                    : 'bg-blue-500/10 text-blue-400 border border-blue-500/20'
                }`}
              >
                {confirmDialog.isDestructive ? (
                  <AlertTriangle className="w-5 h-5" />
                ) : (
                  <ShieldCheck className="w-5 h-5" />
                )}
              </div>
              <h4 className="font-bold text-base text-white">{confirmDialog.title}</h4>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">{confirmDialog.message}</p>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                onClick={() => setConfirmDialog(null)}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold transition cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                onClick={() => confirmDialog.action()}
                className={`px-4 py-1.5 rounded-lg text-white text-xs font-bold transition cursor-pointer shadow-md ${
                  confirmDialog.isDestructive
                    ? 'bg-rose-600 hover:bg-rose-500'
                    : 'bg-blue-600 hover:bg-blue-500'
                }`}
              >
                {confirmDialog.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
