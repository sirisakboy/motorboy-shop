import { apiUrl } from '../lib/apiUrl';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Settings,
  X,
  Volume2,
  Phone,
  MapPin,
  WifiOff,
  Languages,
  Zap,
  Link2,
  Store,
  Sparkles,
  Flower2,
  Globe,
  Activity,
  Save,
  Eye,
  EyeOff,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  KeyRound,
  Trash2,
  ShieldAlert,
  Cloud,
  QrCode,
} from 'lucide-react';
import { AIConfig, AIProvider, DialectMode } from '../types';
import { speechService } from '../services/speechService';
import { MOTORBOY_LOGO } from '../assets/logo';
import {
  inspectApiKey,
  isValidGeminiKey,
  keyHeaders,
  maskApiKey,
  normalizeApiKey,
  testGeminiKey,
  testKeyViaServer,
} from '../lib/apiKeyUtils';
import { clearLocalGeminiKey, getLocalGeminiKey, saveLocalGeminiKey } from '../lib/apiKeyStore';
import {
  loadPaymentSettings,
  savePaymentSettings,
  normalizePaymentUrl,
  paymentShortLabel,
  type PaymentSettings,
} from '../lib/paymentLink';
import { normalizePromptPayInput, resolvePaymentQr } from '../lib/promptPayQr';
import {
  GOV_SALARY_BASE,
  loadLaborIndexSettings,
  saveLaborIndexSettings,
  currentGovSalaryRow,
  laborIndexFactor,
  validateOverrideSalary,
  type LaborIndexSettings,
} from '../lib/laborIndex';
import { autoModelsLine, autoModelsSummary, AI_TOTAL_BUDGET_MS } from '../lib/aiModelCatalog';
// ตารางแบ่งแผนก AI — งานไหนให้ AI ตัวไหนตอบ (แหล่งเดียวกับเซิร์ฟเวอร์ทั้งสองรันไทม์)
import { AI_DEPARTMENTS, DEPARTMENT_SHORT_NAME } from '../lib/aiDepartments';
import { OFFLINE_AI_LABEL, OFFLINE_AI_MODEL } from '../lib/offlineIsanAi';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  ttsEnabled: boolean;
  onToggleTTS: () => void;
  isOnline?: boolean;
  onToggleOnline?: () => void;
  aiConfig?: AIConfig;
  onSaveAIConfig?: (config: AIConfig) => void;
}

type TabId = 'ai' | 'voice' | 'shop';
type ConnId = 'gemini' | 'workers' | 'pollinations' | 'duckchat' | 'offline';
type ConnState = 'unknown' | 'checking' | 'ok' | 'down' | 'nokey';

interface ConnDef {
  id: ConnId;
  provider: AIProvider;
  name: string;
  hint: string;
  Icon: React.ComponentType<{ className?: string }>;
  tile: string;
  needsKey: boolean;
  /** false = การ์ดสถานะ/ข้อมูลอย่างเดียว ไม่สลับproviderหลัก (เช่น Workers AI ที่เซิร์ฟเวอร์เลือกให้อัตโนมัติ) */
  primary?: boolean;
}

/** ผู้ให้บริการ AI ที่ระบบหลังบ้านรองรับจริง (ไม่ใส่เจ้าที่ยังต่อไม่ได้) */
const CONNECTIONS: ConnDef[] = [
  {
    id: 'gemini',
    provider: 'gemini',
    name: 'Google Gemini',
    hint: 'เลือกเป็นสายหลักได้ · วิเคราะห์รูป/ถอดเสียงเมื่อมีคีย์',
    Icon: Sparkles,
    tile: 'bg-cyan-500/15 text-cyan-300 border-cyan-400/30',
    needsKey: true,
  },
  {
    id: 'workers',
    provider: 'public',
    name: 'Cloudflare Workers AI',
    hint: 'สำรองฟรีจาก Cloudflare ไม่ต้องใส่คีย์',
    Icon: Cloud,
    tile: 'bg-orange-500/15 text-orange-300 border-orange-400/30',
    needsKey: false,
    primary: false,
  },
  {
    id: 'pollinations',
    provider: 'public',
    name: 'Pollinations AI',
    hint: 'สำรองฟรี ไม่ใช้คีย์',
    Icon: Flower2,
    tile: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30',
    needsKey: false,
  },
  {
    id: 'duckchat',
    provider: 'public',
    name: 'DuckDuckGo AI',
    hint: 'สำรองฟรี ไม่ใช้คีย์',
    Icon: Globe,
    tile: 'bg-pink-500/15 text-pink-300 border-pink-400/30',
    needsKey: false,
  },
  {
    // ชั้นท้ายสุดของแคสเคด: AI ของร้านเอง ตอบได้เสมอแม้ไม่มีเน็ต (เดิม API รายงานมาแต่ UI ไม่เคยแสดง)
    id: 'offline',
    provider: 'public',
    name: `${OFFLINE_AI_MODEL} — AI ออฟไลน์ของร้าน`,
    hint: 'ชั้นสุดท้าย: ตอบเสมอแม้ไม่มีเน็ต (ภาษาอีสาน)',
    Icon: WifiOff,
    tile: 'bg-yellow-500/15 text-yellow-300 border-yellow-400/30',
    needsKey: false,
    primary: false,
  },
];

const TABS: Array<{ id: TabId; label: string; Icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'ai', label: 'เชื่อมต่อ AI', Icon: Link2 },
  { id: 'voice', label: 'เสียงและภาษา', Icon: Volume2 },
  { id: 'shop', label: 'ร้านและระบบ', Icon: Store },
];

const DEFAULT_AI_CONFIG: AIConfig = { provider: 'gemini', dialect: 'auto' };

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  ttsEnabled,
  onToggleTTS,
  isOnline = true,
  onToggleOnline,
  aiConfig = DEFAULT_AI_CONFIG,
  onSaveAIConfig,
}) => {
  const provider: AIProvider = aiConfig.provider || 'gemini';
  const activeAiRouteName = provider === 'gemini'
    ? 'Google Gemini'
    : 'ไม่ใช้ Gemini · Workers AI / Public AI ตามแผนก';
  const [selectedDialect, setSelectedDialect] = useState<DialectMode>(aiConfig.dialect || speechService.getDialect());
  const [speechRate, setSpeechRate] = useState<number>(speechService.getSpeechRate());
  const [conciseVoice, setConciseVoice] = useState<boolean>(speechService.getConciseVoiceMode());
  const [tab, setTab] = useState<TabId>('ai');

  // ---- ช่องทางรับเงิน TrueMoney (เก็บในเครื่อง ไม่ซิงค์คลาวด์) ----
  const [paySettings, setPaySettings] = useState<PaymentSettings>(() => loadPaymentSettings());
  const [payDraft, setPayDraft] = useState<string>(() => loadPaymentSettings().url);
  const [payError, setPayError] = useState('');
  const [payNotice, setPayNotice] = useState('');
  const [payPpDraft, setPayPpDraft] = useState('');

  // ---- ดัชนีค่าแรงอิงรายได้ (ค่าแรงขั้นต่ำตามกฎหมาย) ----
  const [liSettings, setLiSettings] = useState<LaborIndexSettings>(() => loadLaborIndexSettings());
  const [liDraft, setLiDraft] = useState('');
  const [liError, setLiError] = useState('');
  const [liNotice, setLiNotice] = useState('');

  const handleSavePaymentUrl = () => {
    const norm = normalizePaymentUrl(payDraft);
    if (norm.ok === false) {
      setPayError(norm.reason);
      setPayNotice('');
      return;
    }
    const res = savePaymentSettings({ url: norm.url, showOnSlip: paySettings.showOnSlip });
    if (res.ok === false) {
      setPayError(res.reason);
      setPayNotice('');
      return;
    }
    setPayError('');
    setPaySettings({ url: norm.url, showOnSlip: paySettings.showOnSlip });
    setPayDraft(norm.url);
    setPayNotice('บันทึกแล้ว — บิลถัดไปจะประทับ QR รับเงินตามลิงก์นี้ครับ');
  };

  const handleTogglePayOnSlip = (next: boolean) => {
    const res = savePaymentSettings({ url: paySettings.url, showOnSlip: next });
    if (res.ok === false) {
      setPayError(res.reason);
      return;
    }
    setPayError('');
    setPaySettings({ ...paySettings, showOnSlip: next });
    setPayNotice(next ? 'เปิดประทับ QR รับเงินบนภาพสลิปแล้วครับ' : 'ปิดประทับ QR บนสลิปแล้วครับ');
  };

  const handleSavePromptPay = () => {
    const norm = normalizePromptPayInput(payPpDraft);
    if (norm.ok === false) {
      setPayError(norm.reason);
      setPayNotice('');
      return;
    }
    const res = savePaymentSettings({ ...paySettings, promptPay: norm.info });
    if (res.ok === false) {
      setPayError(res.reason);
      setPayNotice('');
      return;
    }
    setPayError('');
    setPaySettings({ ...paySettings, promptPay: norm.info });
    setPayPpDraft('');
    setPayNotice(`บันทึก ${norm.display} แล้ว — สลิปจะเปลี่ยนเป็น Thai QR ฝังยอดคงเหลือให้เองครับ`);
  };

  const handleClearPromptPay = () => {
    const res = savePaymentSettings({ ...paySettings, promptPay: null });
    if (res.ok === false) {
      setPayError(res.reason);
      return;
    }
    setPayError('');
    setPaySettings({ ...paySettings, promptPay: null });
    setPayPpDraft('');
    setPayNotice('ลบเลขพร้อมเพย์แล้ว — สลิปกลับใช้ QR ทรูมันนี่ตามเดิมครับ');
  };

  const handleToggleLaborIndex = (next: boolean) => {
    const res = saveLaborIndexSettings({ ...liSettings, auto: next });
    if (res.ok === false) {
      setLiError(res.reason);
      return;
    }
    setLiError('');
    setLiSettings({ ...liSettings, auto: next });
    setLiNotice(next ? 'เปิดปรับค่าแรงตามดัชนีรายได้แล้ว — ราคาแนะนำใหม่จะขยับเอง' : 'ปิดชั่วคราว — ราคาแนะนำใหม่ใช้ตารางเดิม');
  };

  const handleSaveLaborWage = () => {
    if (!liDraft.trim()) {
      setLiError('ยังว่างอยู่ — พิมพ์เงินเดือนราชการบาท/เดือนล่วงหน้าครับ');
      setLiNotice('');
      return;
    }
    const v = validateOverrideSalary(Number(liDraft));
    if (v.ok === false) {
      setLiError(v.reason);
      setLiNotice('');
      return;
    }
    const res = saveLaborIndexSettings({ ...liSettings, overrideWage: v.value, overrideEffective: new Date().toISOString().slice(0, 10) });
    if (res.ok === false) {
      setLiError(res.reason);
      setLiNotice('');
      return;
    }
    setLiError('');
    setLiSettings({ ...liSettings, overrideWage: v.value, overrideEffective: new Date().toISOString().slice(0, 10) });
    setLiDraft('');
    setLiNotice(`บันทึกค่าแรง ${v.value} บาท/วันแล้ว — ดัชนีใหม่ใช้กับราคาแนะนำทันทีครับ`);
  };

  const handleClearLaborWage = () => {
    const res = saveLaborIndexSettings({ ...liSettings, overrideWage: null, overrideEffective: null });
    if (res.ok === false) {
      setLiError(res.reason);
      return;
    }
    setLiError('');
    setLiSettings({ ...liSettings, overrideWage: null, overrideEffective: null });
    setLiNotice('ลบค่าที่ระบุเองแล้ว — กลับใช้ตารางกฎหมายในเครื่องครับ');
  };

  // ---- สถานะการเชื่อมต่อ (ถามจากเซิร์ฟเวอร์จริง) ----
  const [connState, setConnState] = useState<Record<ConnId, ConnState>>({
    gemini: 'unknown',
    workers: 'unknown',
    pollinations: 'unknown',
    duckchat: 'unknown',
    offline: 'unknown',
  });
  const [connNote, setConnNote] = useState<Partial<Record<ConnId, string>>>({});
  const [chatModels, setChatModels] = useState<string[]>([]);

  // ---- ฟอร์มตั้งค่าการเชื่อมต่อ ----
  const [editing, setEditing] = useState<ConnId | null>(null);
  const [draftName, setDraftName] = useState('');
  const [draftModel, setDraftModel] = useState('');
  const [showKey, setShowKey] = useState(false);
  // คีย์ที่ลูกพี่พิมพ์/วางในช่อง — ยังไม่ได้กดบันทึก (เก็บในเครื่องเท่านั้นเมื่อกดบันทึก)
  const [draftKey, setDraftKey] = useState('');
  const [keyMsg, setKeyMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [testingKey, setTestingKey] = useState(false);
  const [savedTick, setSavedTick] = useState(false);
  const editorRef = useRef<HTMLDivElement>(null);

  // เปิดฟอร์มแล้วเลื่อนให้เห็น (บนมือถือฟอร์มอยู่ใต้การ์ด)
  useEffect(() => {
    if (editing) editorRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [editing]);

  useEffect(() => {
    if (isOpen) {
      setSelectedDialect(aiConfig.dialect || speechService.getDialect());
      setSpeechRate(speechService.getSpeechRate());
      setConciseVoice(speechService.getConciseVoiceMode());
    }
  }, [aiConfig.dialect, isOpen]);

  const checkGemini = useCallback(async (clientKey?: string) => {
    setConnState((s) => ({ ...s, gemini: 'checking' }));
    try {
      // แนบคีย์ที่ตั้งไว้ในเครื่องไปด้วย (ถ้ามี) เซิร์ฟเวอร์จะได้ตอบตรงๆ ว่าเห็นคีย์จากเครื่องนี้ไหม
      const res = await fetch(apiUrl('/api/health'), { headers: keyHeaders(clientKey ?? getLocalGeminiKey()) });
      if (!res.ok) throw new Error(String(res.status));
      const data = await res.json();
      const ready = Boolean(data?.ai?.geminiKeyConfigured ?? data?.voiceNote?.geminiReady);
      const lastErr = data?.ai?.lastError;
      const lastErrMsg = String(lastErr?.message || '');
      const lastErrUpper = lastErrMsg.toUpperCase();
      const lastStatusNum = Number(lastErr?.status);
      const isAuthBlocked = Boolean(data?.ai?.geminiAuthBlocked);
      const isServiceAccountError =
        lastStatusNum === 401 ||
        lastErrUpper.includes('UNAUTHENTICATED') ||
        lastErrUpper.includes('SERVICE ACCOUNT');
      const isKeyError =
        Boolean(lastErr?.isAuthError) ||
        isAuthBlocked ||
        isServiceAccountError ||
        lastErrUpper.includes('API_KEY_INVALID') ||
        lastErrUpper.includes('PERMISSION_DENIED') ||
        lastStatusNum === 403 ||
        (lastStatusNum === 400 && lastErrMsg.includes('API key'));

      if (Array.isArray(data?.ai?.chatModels)) setChatModels(data.ai.chatModels);

      if (!ready) {
        setConnState((s) => ({ ...s, gemini: 'nokey' }));
        setConnNote((n) => ({
          ...n,
          gemini: 'ยังไม่มีคีย์ — วางคีย์ Gemini ในช่อง API Key ด้านล่างแล้วกดบันทึกได้เลย (คีย์จะอยู่ในเครื่องนี้) หรือตั้งที่เซิร์ฟเวอร์ด้วย npm run cf:secret:gemini',
        }));
      } else if (isKeyError) {
        setConnState((s) => ({ ...s, gemini: 'down' }));
        setConnNote((n) => ({
          ...n,
          gemini: isServiceAccountError
            ? 'คีย์ Gemini ไม่ผ่านการยืนยันตัวตน — คำขออาจใช้ชั้นสำรองตามแผน แต่ค่าผู้ให้บริการที่เลือกจะไม่เปลี่ยนเอง'
            : 'คีย์ Gemini ไม่ถูกต้องหรือถูกปฏิเสธ — คำขออาจใช้ชั้นสำรองตามแผน แต่ค่าผู้ให้บริการที่เลือกจะไม่เปลี่ยนเอง',
        }));
      } else {
        setConnState((s) => ({ ...s, gemini: 'ok' }));
        const fromClient = data?.ai?.geminiKeySource === 'client';
        setConnNote((n) => ({
          ...n,
          gemini: (fromClient ? 'พบคีย์ที่ตั้งไว้ในเครื่องนี้ — ' : 'พบคีย์ฝั่งเซิร์ฟเวอร์ — ') +
            'health endpoint ตอบแล้ว แต่ยังไม่ได้ทดสอบให้โมเดลสร้างคำตอบ' +
            ((data?.ai?.chatModels || [])[0] ? ` (โมเดลที่ประกาศ: ${data.ai.chatModels[0]})` : ''),
        }));
      }
    } catch {
      setConnState((s) => ({ ...s, gemini: 'down' }));
      setConnNote((n) => ({ ...n, gemini: 'ติดต่อเซิร์ฟเวอร์ของร้านไม่ได้' }));
    }
  }, []);

  // Workers AI: ไม่ต้องใส่คีย์ — มี/ไม่มีขึ้นกับรันไทม์ที่รันอยู่ (Cloudflare Pages มีให้เอง, เครื่องตัวเองไม่มี)
  const checkWorkers = useCallback(async () => {
    setConnState((s) => ({ ...s, workers: 'checking' }));
    try {
      const res = await fetch(apiUrl('/api/health'));
      const data = res.ok ? await res.json() : null;
      const ready = Boolean(data?.ai?.workersAiReady);
      if (ready) {
        setConnState((s) => ({ ...s, workers: 'ok' }));
        setConnNote((n) => ({
          ...n,
          workers: 'ฟรีโควต้ารายวันของ Cloudflare ผูกอัตโนมัติตอน deploy — ระบบใช้เองเมื่อ Gemini เกินโควต้า/ล่ม',
        }));
      } else {
        setConnState((s) => ({ ...s, workers: 'nokey' }));
        setConnNote((n) => ({
          ...n,
          workers: data?.ai?.workersAiNote || 'รันไทม์นี้ไม่มี binding AI (Workers AI มีเฉพาะตอน deploy บน Cloudflare Pages)',
        }));
      }
    } catch {
      setConnState((s) => ({ ...s, workers: 'down' }));
      setConnNote((n) => ({ ...n, workers: 'ติดต่อเซิร์ฟเวอร์ของร้านไม่ได้' }));
    }
  }, []);

  const checkPublic = useCallback(async () => {
    setConnState((s) => ({ ...s, pollinations: 'checking', duckchat: 'checking' }));
    try {
      const res = await fetch(apiUrl('/api/public-ai/status'));
      const data = res.ok ? await res.json() : { providers: [] };
      const find = (id: string) => (data.providers || []).find((p: any) => p.id === id);
      const next: Partial<Record<ConnId, ConnState>> = {};
      const notes: Partial<Record<ConnId, string>> = {};
      (['pollinations', 'duckchat'] as const).forEach((id) => {
        const p = find(id);
        next[id] = p?.reachable ? 'ok' : 'down';
        notes[id] = p?.note || 'ติดต่อไม่ได้ชั่วคราว';
      });
      // ชั้นออฟไลน์ของร้าน (Local-0.1) — เซิร์ฟเวอร์รายงานมาใน providers เดิม UI อ่านไม่ครบเลยไม่โชว์
      const off = find('offline-isan');
      next.offline = off?.reachable ? 'ok' : 'down';
      notes.offline = off?.note || OFFLINE_AI_LABEL;
      setConnState((s) => ({ ...s, ...next }));
      setConnNote((n) => ({ ...n, ...notes }));
    } catch {
      setConnState((s) => ({ ...s, pollinations: 'down', duckchat: 'down' }));
      setConnNote((n) => ({ ...n, pollinations: 'ติดต่อเซิร์ฟเวอร์ของร้านไม่ได้', duckchat: 'ติดต่อเซิร์ฟเวอร์ของร้านไม่ได้' }));
      // ต่อให้ติดต่อเซิร์ฟเวอร์ไม่ได้ ชั้นออฟไลน์ก็ยังตอบได้ในเครื่อง — อย่าขึ้นว่าล้มเหลว
      setConnState((s) => ({ ...s, offline: 'ok' }));
      setConnNote((n) => ({ ...n, offline: 'รันในเครื่องร้าน ตอบได้เสมอแม้ไม่มีเน็ต' }));
    }
  }, []);

  // เปิดหน้าต่างแล้วเช็คสถานะให้เลย 1 รอบ
  useEffect(() => {
    if (!isOpen) return;
    void checkGemini();
    void checkWorkers();
    void checkPublic();
  }, [isOpen, checkGemini, checkWorkers, checkPublic]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const displayName = (c: ConnDef) => aiConfig.connectionNames?.[c.provider]?.trim() || c.name;

  const openEditor = (c: ConnDef) => {
    setEditing(c.id);
    setDraftName(aiConfig.connectionNames?.[c.provider] || '');
    setDraftModel(aiConfig.geminiModel || '');
    setDraftKey(normalizeApiKey(c.needsKey ? aiConfig.geminiApiKey || getLocalGeminiKey() : ''));
    setShowKey(false);
    setKeyMsg(null);
    setSavedTick(false);
  };

  /** คีย์ที่เก็บไว้ในเครื่องตอนนี้ (ยังไม่รวมที่ยังพิมพ์ค้างในช่อง) */
  const storedKey = normalizeApiKey(aiConfig?.geminiApiKey || getLocalGeminiKey());
  const storedKeySummary = isValidGeminiKey(storedKey) ? maskApiKey(storedKey) : '';
  const keyVerdict = draftKey.trim() ? inspectApiKey(draftKey) : null;

  const handleSaveConnection = (c: ConnDef) => {
    // คีย์: เก็บเฉพาะที่รูปแบบผ่าน (กันเก็บของที่ใช้ไม่ได้ไว้แล้ว AI เงียบโดยไม่บอกสาเหตุ)
    // ถ้าช่องว่าง = ไม่แตะคีย์เดิม (ล้างคีย์มีปุ่มแยก)
    const typedKey = normalizeApiKey(draftKey);
    let nextKey = aiConfig?.geminiApiKey;
    if (c.needsKey && typedKey) {
      const verdict = inspectApiKey(typedKey);
      if (verdict.ok) {
        nextKey = typedKey;
        const saved = saveLocalGeminiKey(typedKey);
        setKeyMsg({ ok: true, text: saved.saved ? saved.message : `บันทึกไม่สำเร็จ — ${saved.message}` });
      } else {
        setKeyMsg({ ok: false, text: `ยังไม่ได้บันทึกคีย์: ${verdict.help}` });
      }
    }
    onSaveAIConfig?.({
      ...aiConfig,
      provider: c.primary === false ? aiConfig.provider || 'gemini' : c.provider,
      dialect: selectedDialect,
      geminiApiKey: nextKey,
      geminiModel: c.provider === 'gemini' ? draftModel || undefined : aiConfig.geminiModel,
      connectionNames: { ...aiConfig.connectionNames, [c.provider]: draftName.trim() || undefined },
    });
    setSavedTick(true);
    if (c.id === 'workers') {
      void checkWorkers();
      return;
    }
    if (c.needsKey && isValidGeminiKey(normalizeApiKey(nextKey || ''))) {
      // ตรวจซ้ำด้วยคีย์ใหม่ที่บันทึก — ให้เห็นทันทีว่าเซิร์ฟเวอร์รับคีย์นี้ไปใช้ได้
      void checkGemini(normalizeApiKey(nextKey || ''));
    }
  };

  /** เลือก Gemini ทันที โดยคงคีย์ โมเดล ภาษา และค่าตั้งค่าอื่นของเครื่องไว้ครบ */
  const handleUseGeminiAsPrimary = () => {
    if (!onSaveAIConfig) return;
    onSaveAIConfig({ ...aiConfig, provider: 'gemini', dialect: selectedDialect });
    setEditing(null);
    setSavedTick(false);
  };

  const handleClearKey = () => {
    const cleared = clearLocalGeminiKey();
    onSaveAIConfig?.({ ...aiConfig, geminiApiKey: undefined });
    setDraftKey('');
    setKeyMsg({ ok: cleared.saved, text: cleared.message });
    setSavedTick(false);
  };

  /** ทดสอบคีย์ที่ยังไม่ได้บันทึกด้วย — ยิงตรงไป Google ก่อน ถ้ายิงไม่ถึงให้เซิร์ฟเวอร์ตรวจแทน */
  const handleTestKey = async () => {
    const key = normalizeApiKey(draftKey);
    if (!isValidGeminiKey(key)) {
      setKeyMsg({ ok: false, text: inspectApiKey(key).help });
      return;
    }
    setTestingKey(true);
    setKeyMsg(null);
    try {
      let result = await testGeminiKey(key);
      if (result.via === 'network') result = await testKeyViaServer(key);
      setKeyMsg({ ok: result.ok, text: result.ok ? `${result.message} (กด "บันทึกและใช้งาน" เพื่อใช้คีย์นี้กับแชท)` : result.message });
    } finally {
      setTestingKey(false);
    }
  };

  const handleSetDialect = (d: DialectMode) => {
    setSelectedDialect(d);
    speechService.setDialect(d);
    if (onSaveAIConfig) {
      onSaveAIConfig({
        ...aiConfig,
        provider,
        dialect: d,
      });
    }
    if (ttsEnabled) {
      if (d === 'isan') {
        speechService.speak('เปลี่ยนเป็นโหมดภาษาอีสานแล้วเด้อครับลูกพี่');
      } else if (d === 'central') {
        speechService.speak('เปลี่ยนเป็นโหมดภาษาไทยกลางเรียบร้อยแล้วจ้า');
      } else {
        speechService.speak('เปลี่ยนเป็นโหมดตรวจจับภาษาอัตโนมัติแล้วจ้า');
      }
    }
  };

  const statusView = (c: ConnDef) => {
    const st = connState[c.id];
    const model = c.id === 'gemini' ? aiConfig.geminiModel || chatModels[0] : '';
    // ชั้นออฟไลน์ไม่ต้องต่อเน็ต — สถานะ "พร้อมเสมอ" ไม่ใช่ "เชื่อมต่อแล้ว"
    if (c.id === 'offline') {
      return { dot: 'bg-yellow-400', cls: 'text-yellow-300', text: 'พร้อมเสมอในเครื่อง', extra: `${OFFLINE_AI_MODEL} · ภาษาอีสาน` };
    }
    switch (st) {
      case 'ok':
        return {
          dot: 'bg-emerald-400',
          cls: 'text-emerald-400',
          text: c.id === 'gemini' ? 'พบคีย์' : 'ตรวจสถานะผ่าน',
          extra: model,
        };
      case 'nokey':
        return c.id === 'workers'
          ? { dot: 'bg-slate-500', cls: 'text-slate-400', text: 'ไม่มีในรันไทม์นี้', extra: '' }
          : { dot: 'bg-yellow-400', cls: 'text-yellow-300', text: 'ยังไม่ได้ตั้งคีย์', extra: '' };
      case 'down':
        return { dot: 'bg-rose-400', cls: 'text-rose-300', text: 'ติดต่อไม่ได้', extra: '' };
      case 'checking':
        return { dot: 'bg-cyan-400 animate-pulse', cls: 'text-cyan-300', text: 'กำลังตรวจ…', extra: '' };
      default:
        return { dot: 'bg-slate-500', cls: 'text-slate-400', text: 'ยังไม่ได้ตรวจ', extra: '' };
    }
  };

  const editingDef = CONNECTIONS.find((c) => c.id === editing) || null;
  const fieldCls =
    'w-full h-10 px-3 rounded-lg bg-[var(--color-surface-3)] border border-[var(--color-border)] text-[13px] text-[var(--color-text-primary)] placeholder:text-[var(--color-text-secondary)]/60 focus:outline-none focus:border-cyan-400 focus:ring-1 focus:ring-cyan-400/40';

  return (
    <div id="settings-modal" className="fixed inset-0 z-90 flex items-center justify-center p-2 sm:p-4 bg-black/60 backdrop-blur-xs animate-fadeIn">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="การตั้งค่า"
        className="bg-[var(--color-bg)] border border-[var(--color-border)] rounded-2xl w-full max-w-4xl flex flex-col sm:flex-row h-[92dvh] sm:h-[min(760px,92dvh)] shadow-2xl text-[var(--color-text-primary)] overflow-hidden"
      >
        {/* แถบเมนูซ้าย (มือถือ = แถบแนวนอนด้านบน) */}
        <aside className="shrink-0 sm:w-48 border-b sm:border-b-0 sm:border-r border-[var(--color-border)] bg-[var(--color-surface)]/50 flex sm:flex-col">
          <div className="hidden sm:flex items-center gap-2 px-4 h-14 border-b border-[var(--color-border)]">
            <Settings className="w-4 h-4 text-cyan-400" />
            <span className="font-bold text-sm">การตั้งค่า</span>
          </div>
          <nav className="flex sm:flex-col gap-1 p-2 overflow-x-auto flex-1 min-w-0" aria-label="หมวดการตั้งค่า">
            {TABS.map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                aria-current={tab === id ? 'page' : undefined}
                className={`flex items-center gap-2.5 px-3 h-10 rounded-lg text-[13px] font-semibold whitespace-nowrap cursor-pointer transition-colors border-l-2 ${
                  tab === id
                    ? 'bg-cyan-500/10 text-cyan-300 border-cyan-400'
                    : 'text-[var(--color-text-secondary)] border-transparent hover:bg-[var(--color-surface-3)] hover:text-[var(--color-text-primary)]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {label}
              </button>
            ))}
          </nav>
          <button
            id="close-settings-modal-btn"
            type="button"
            onClick={onClose}
            aria-label="ปิดการตั้งค่า"
            className="sm:hidden m-2 w-10 h-10 shrink-0 flex items-center justify-center rounded-lg text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-3)] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </aside>

        {/* เนื้อหา */}
        <div className="flex-1 min-w-0 min-h-0 flex flex-col">
          <div className="hidden sm:flex items-center justify-end h-14 px-4 border-b border-[var(--color-border)] shrink-0">
            <button
              type="button"
              onClick={onClose}
              aria-label="ปิดการตั้งค่า"
              className="w-9 h-9 flex items-center justify-center rounded-lg text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-surface-3)] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 text-xs custom-scrollbar">
            {tab === 'ai' && (
              <div className="space-y-4">
                <div>
                  <h2 className="text-xl sm:text-2xl font-bold tracking-tight">เชื่อมต่อ AI</h2>
                  <p className="text-[13px] text-[var(--color-text-secondary)] mt-1 leading-relaxed">
                    กรอบสีฟ้าคือค่าผู้ให้บริการที่เลือกอยู่; จุดเขียวบอกเพียงว่าตรวจพบคีย์/ปลายทางตอบ ไม่ได้ยืนยันว่าโมเดลจะตอบคำถามนี้หรือเป็นตัวหลัก
                  </p>
                </div>

                <div
                  role="group"
                  aria-label="สาย AI ที่เลือก"
                  data-testid="active-ai-route"
                  data-provider={provider}
                  className={`rounded-xl border p-3 space-y-2 ${provider === 'public'
                    ? 'border-amber-400/40 bg-amber-500/5'
                    : 'border-cyan-400/30 bg-cyan-500/5'
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-semibold text-[var(--color-text-secondary)]">สายที่เลือกใน Settings</span>
                    <span aria-live="polite" className="text-sm font-bold text-[var(--color-text-primary)]">{activeAiRouteName}</span>
                  </div>
                  {provider === 'public' ? (
                    <p className="text-[11px] leading-relaxed text-amber-200/90">
                      ค่า provider=public จะข้าม Gemini; ระบบเลือก Workers AI / Public AI ตามแผนกและสิ่งที่รันไทม์มี บางงานถามข้อมูลจริงในเครื่องก่อนหรือไม่ใช้แชทสาธารณะ
                      Pollinations กับ DuckDuckGo อยู่ในชั้น Public เดียวกัน
                    </p>
                  ) : (
                    <p className="text-[11px] leading-relaxed text-[var(--color-text-secondary)]">
                      ค่า provider=gemini เลือก Gemini เป็นสายหลักเมื่อแผนกใช้ได้; บางงานตอบจากข้อมูลในเครื่องก่อน
                      คำขออาจใช้ชั้นสำรอง แต่จะไม่เปลี่ยนค่าที่เลือกเอง และถ้าจบที่ Local-0.1 จะแสดงเหตุผลใต้ป้ายคำตอบ
                    </p>
                  )}
                  {provider === 'public' && onSaveAIConfig && (
                    <div className="space-y-1.5">
                      <button
                        type="button"
                        data-testid="select-gemini-primary"
                        onClick={handleUseGeminiAsPrimary}
                        className="min-h-12 px-4 py-3 rounded-lg border border-cyan-400/50 bg-cyan-500/10 text-cyan-200 text-[12px] font-bold hover:bg-cyan-500/20 cursor-pointer"
                      >
                        เลือก Google Gemini เป็นตัวหลัก
                      </button>
                      {connState.gemini === 'nokey' && (
                        <p className="text-[10px] leading-relaxed text-[var(--color-text-secondary)]">
                          Health endpoint ยังไม่พบคีย์ Gemini — ตั้งคีย์ได้ที่การ์ด Google Gemini ด้านล่าง; การเลือกสายนี้ไม่เปลี่ยนคีย์หรือทดสอบการสร้างคำตอบ
                        </p>
                      )}
                    </div>
                  )}
                </div>

                {/* แผนก AI ของร้าน — แยกงานให้ AI ตัวที่เก่งจริงทำ (ไม่ใช่สายเดียวทุกคำถาม)
                    จอ 360dp: เป็นรายการแถวเดียว ตัดข้อความด้วย truncate/line-clamp ไม่ใช้ตารางหลายคอลัมน์ */}
                <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-2)] p-3">
                  <div className="text-sm font-bold">แผนก AI ของร้าน — งานไหนใครรับผิดชอบ</div>
                  <p className="text-[11px] text-[var(--color-text-secondary)] mt-1 leading-relaxed">
                    ระบบอ่านคำถามแล้วส่งเข้าแผนกเอง ไม่ต้องเลือก — งานเงิน/ราคา/EV/รูป จะไม่ยกให้แชทสาธารณะเดา
                    และเรื่องคิวงาน/สต็อกตอบจากเครื่องร้านก่อน (ไม่เผาโควต้า ไม่ส่งข้อมูลร้านขึ้นคลาวด์)
                  </p>
                  <ul className="mt-2 space-y-1.5">
                    {AI_DEPARTMENTS.map((d) => (
                      <li key={d.id} className="flex items-start gap-2 text-[11px] leading-relaxed">
                        <span aria-hidden="true" className="shrink-0">{d.emoji}</span>
                        <span className="min-w-0">
                          <span className="font-semibold text-[var(--color-text-primary)]/90">{DEPARTMENT_SHORT_NAME[d.id]}</span>
                          <span className="text-[var(--color-text-secondary)]"> — {d.mission}</span>
                          {d.notUsed.length > 0 && (
                            <span className="block text-[10px] text-[var(--color-text-secondary)]/80">
                              ไม่ใช้: {d.notUsed.map((n) => n.tier).join(', ')} ({d.notUsed[0].reason})
                            </span>
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p className="text-[10px] text-[var(--color-text-secondary)]/80 mt-2">
                    รายละเอียดลำดับชั้นของแต่ละแผนก + เหตุผล: <span className="font-mono">docs/AI_DEPARTMENTS.md</span>
                  </p>
                </div>

                <div className="grid grid-cols-1 min-[520px]:grid-cols-2 min-[1024px]:grid-cols-3 gap-3">
                  {CONNECTIONS.map((c) => {
                    const st = statusView(c);
                    const active = c.primary !== false && provider === c.provider;
                    return (
                      <div
                        key={c.id}
                        className={`rounded-xl border p-3 flex flex-row items-center min-[520px]:flex-col min-[520px]:items-stretch gap-3 bg-[var(--color-surface-2)] transition-shadow ${
                          active
                            ? 'border-cyan-400 shadow-[0_0_0_1px_rgba(0,229,255,0.35),0_0_24px_-6px_rgba(0,229,255,0.45)]'
                            : 'border-[var(--color-border)]'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <div className={`w-10 h-10 shrink-0 rounded-lg border flex items-center justify-center ${c.tile}`}>
                            <c.Icon className="w-5 h-5" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-sm font-bold truncate">{displayName(c)}</div>
                            <div className="flex items-center gap-1.5 text-[11px] mt-0.5 min-w-0">
                              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${st.dot}`} />
                              <span className={`${st.cls} min-w-0 truncate font-semibold`} title={st.text}>{st.text}</span>
                              {st.extra && (
                                <span className="text-[var(--color-text-secondary)] font-mono truncate">· {st.extra}</span>
                              )}
                            </div>
                          </div>
                        </div>
                        <p className="hidden min-[520px]:block text-[11px] text-[var(--color-text-secondary)] leading-relaxed">{c.hint}</p>
                        <button
                          type="button"
                          onClick={() => openEditor(c)}
                          className={`h-10 px-4 shrink-0 rounded-lg border text-[13px] font-semibold cursor-pointer transition-colors ${
                            editing === c.id
                              ? 'border-cyan-400 bg-cyan-500/10 text-cyan-300'
                              : 'border-[var(--color-border)] text-cyan-300 hover:border-cyan-400/60 hover:bg-cyan-500/5'
                          }`}
                        >
                          {active ? 'ตั้งค่า' : 'เชื่อมต่อ'}
                        </button>
                      </div>
                    );
                  })}
                </div>

                {editingDef && (
                  <div ref={editorRef} className="scroll-mb-4 rounded-xl border border-cyan-400/60 bg-[var(--color-surface-2)] p-4 sm:p-5 space-y-4 shadow-[0_0_28px_-10px_rgba(0,229,255,0.5)]">
                    <div className="flex items-center justify-between gap-3">
                      <h3 className="text-base font-bold">ตั้งค่าการเชื่อมต่อ {editingDef.name}</h3>
                      <button
                        type="button"
                        onClick={() => setEditing(null)}
                        aria-label="ปิดฟอร์ม"
                        className="w-8 h-8 flex items-center justify-center rounded-lg text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-3)] cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-[110px_1fr] gap-x-4 gap-y-2 sm:gap-y-3 sm:items-center">
                      <label htmlFor="conn-name" className="text-[13px] font-semibold">ชื่อที่แสดง</label>
                      <input
                        id="conn-name"
                        value={draftName}
                        onChange={(e) => setDraftName(e.target.value.slice(0, 40))}
                        placeholder={editingDef.name}
                        className={fieldCls}
                      />

                      <label htmlFor="conn-key" className="text-[13px] font-semibold">API Key</label>
                      <div className="space-y-2">
                        {editingDef.needsKey ? (
                          <>
                            <div className="relative">
                              <input
                                id="conn-key"
                                type={showKey ? 'text' : 'password'}
                                value={draftKey}
                                onChange={(e) => { setDraftKey(e.target.value.slice(0, 80)); setKeyMsg(null); }}
                                onPaste={(e) => {
                                  // คัดลอกมาจากแชท/เว็บมักติด escape หรือขึ้นบรรทัดใหม่มาด้วย — ล้างให้ก่อนวาง
                                  const pasted = e.clipboardData?.getData('text') || '';
                                  if (pasted.trim()) {
                                    e.preventDefault();
                                    setDraftKey(normalizeApiKey(pasted));
                                    setKeyMsg(null);
                                  }
                                }}
                                autoComplete="off"
                                autoCapitalize="off"
                                autoCorrect="off"
                                spellCheck={false}
                                placeholder="วางคีย์ Gemini (ขึ้นต้น AIza รวม 39 ตัว)"
                                aria-describedby="conn-key-help"
                                className={`${fieldCls} pr-10 font-mono tracking-wide`}
                              />
                              <button
                                type="button"
                                onClick={() => setShowKey((v) => !v)}
                                aria-label={showKey ? 'ซ่อนคีย์' : 'ดูคีย์'}
                                className="absolute right-1 top-1 w-8 h-8 flex items-center justify-center rounded-md text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] cursor-pointer"
                              >
                                {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                              </button>
                            </div>

                            <p id="conn-key-help" className="text-[11px] text-[var(--color-text-secondary)] leading-relaxed">
                              ใส่คีย์เองจากหน้านี้ได้เลย — คีย์ถูกเก็บไว้ในเครื่องนี้ (localStorage) และส่งไปเฉพาะตอนที่เราถาม AI ไม่ซิงก์ขึ้นคลาวด์ ไม่เข้า git สร้างคีย์ฟรีที่{' '}
                              <span className="font-mono">aistudio.google.com/app/apikey</span>
                              {storedKeySummary && (
                                <>
                                  {' '}· คีย์ในเครื่องตอนนี้: <span className="font-mono text-cyan-300">{storedKeySummary}</span>
                                </>
                              )}
                            </p>

                            {keyVerdict && (
                              <p className={`text-[11px] leading-relaxed ${keyVerdict.ok ? 'text-emerald-300' : 'text-yellow-300'}`}>
                                {keyVerdict.ok ? '✓ ' : '! '}
                                {keyVerdict.ok ? keyVerdict.label : `${keyVerdict.label} — ${keyVerdict.help}`}
                              </p>
                            )}

                            {keyMsg && (
                              <div
                                role="status"
                                className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-[12px] leading-relaxed ${
                                  keyMsg.ok ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' : 'border-rose-400/30 bg-rose-400/10 text-rose-300'
                                }`}
                              >
                                {keyMsg.ok ? <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" /> : <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />}
                                <span>{keyMsg.text}</span>
                              </div>
                            )}

                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() => void handleTestKey()}
                                disabled={testingKey}
                                className="h-9 px-3 rounded-lg border border-[var(--color-border)] text-[12px] font-semibold flex items-center gap-2 cursor-pointer hover:bg-[var(--color-surface-3)] disabled:opacity-60 disabled:cursor-wait"
                              >
                                {testingKey ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
                                {testingKey ? 'กำลังทดสอบคีย์…' : 'ทดสอบคีย์นี้'}
                              </button>
                              {storedKeySummary && (
                                <button
                                  type="button"
                                  onClick={handleClearKey}
                                  className="h-9 px-3 rounded-lg border border-rose-400/40 text-rose-300 text-[12px] font-semibold flex items-center gap-2 cursor-pointer hover:bg-rose-500/10"
                                >
                                  <Trash2 className="w-4 h-4" />
                                  ล้างคีย์ออกจากเครื่อง
                                </button>
                              )}
                            </div>

                            <p className="flex items-start gap-1.5 text-[11px] text-[var(--color-text-secondary)]/90 leading-relaxed">
                              <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5 text-yellow-400" />
                              <span>
                                พูดตรงๆ: คีย์ที่เก็บในเบราว์เซอร์เครื่องนี้ ใครที่เปิดเครื่อง/เบราว์เซอร์นี้ดูได้ ถ้าเครื่องร้านมีคนอื่นใช้ด้วย แนะนำตั้งคีย์ไว้ที่เซิร์ฟเวอร์แทน (
                                <span className="font-mono">npm run cf:secret:gemini</span>) — ทั้งสองทางใช้ได้ ระบบเลือกคีย์ในเครื่องก่อนเสมอ
                              </span>
                            </p>
                          </>
                        ) : (
                          <input id="conn-key" readOnly value="ไม่ต้องใช้คีย์" className={`${fieldCls} text-[var(--color-text-secondary)]`} />
                        )}
                      </div>

                      <label htmlFor="conn-model" className="text-[13px] font-semibold">โมเดล</label>
                      {editingDef.provider === 'gemini' ? (
                        <select
                          id="conn-model"
                          value={draftModel}
                          onChange={(e) => setDraftModel(e.target.value)}
                          className={`${fieldCls} font-mono cursor-pointer`}
                        >
                          <option value="">อัตโนมัติ (ตามลำดับของเซิร์ฟเวอร์)</option>
                          {chatModels.map((m) => (
                            <option key={m} value={m}>
                              {m}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input id="conn-model" readOnly value="ระบบเลือกให้อัตโนมัติ" className={`${fieldCls} text-[var(--color-text-secondary)]`} />
                      )}
                    </div>

                    {(editingDef.id === 'pollinations' || editingDef.id === 'duckchat') && (
                      <p className="text-[11px] text-[var(--color-text-secondary)] leading-relaxed">
                        Pollinations และ DuckDuckGo ทำงานเป็นชุดสำรองเดียวกัน ระบบจะลองทีละเจ้าแล้วข้ามตัวที่ไม่ตอบให้เอง ชุดนี้วิเคราะห์รูปและถอดเสียงไม่ได้
                        — {autoModelsLine('public')}
                      </p>
                    )}

                    {editingDef.id === 'offline' && (
                      <p className="text-[11px] text-[var(--color-text-secondary)] leading-relaxed">
                        {OFFLINE_AI_LABEL} (โมเดล <span className="font-mono">{OFFLINE_AI_MODEL}</span>) คือชั้นสุดท้ายของแคสเคด —
                        รันในเครื่องร้านล้วน ไม่ต้องใช้คีย์ ไม่ต้องมีเน็ต จึงตอบได้เสมอเมื่อชั้นบนล้มเหลวหรือใช้งบเวลารวมเกิน{' '}
                        {Math.round(AI_TOTAL_BUDGET_MS / 1000)} วิ พูดภาษาอีสานและอ้างแนวราคาจากบิลจริงของร้าน
                        แต่วิเคราะห์รูป/วิดีโอ/เสียงไม่ได้ (ระบบจะบอกตรงๆ ในคำตอบเสมอ) ตั้งเป็นสายหลักไม่ได้
                      </p>
                    )}

                    {editingDef.id === 'workers' && (
                      <p className="text-[11px] text-[var(--color-text-secondary)] leading-relaxed">
                        Workers AI เป็นโควต้าฟรีรายวัน (Neurons) ของ Cloudflare — ไม่ต้องใส่คีย์และตั้งเป็นสายหลักไม่ได้
                        แต่ต้องประกาศ binding เองใน wrangler.toml ([ai] binding = "AI") แล้ว deploy ใหม่ เพราะ Pages ไม่ผูกให้อัตโนมัติ
                        (หน้า Bindings ในแดชบอร์ดกดไม่ได้ขึ้น "managed through wrangler.toml") — ตรวจว่ามีผลจริงด้วย `npm run cf:ai:check`
                        ระบบจะเรียกเองอัตโนมัติตามแผนก เมื่อ Gemini ตอบไม่ได้ (เช่น เกินลิมิตโทเคน) — {autoModelsLine('workers')}
                      </p>
                    )}

                    {editingDef.id !== 'pollinations' && editingDef.id !== 'duckchat' && (
                      <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-3)]/40 p-3 space-y-1">
                        <div className="text-[11px] font-semibold text-[var(--color-text-primary)]">
                          โมเดลฟรีที่ระบบเลือกให้อัตโนมัติตามฟังก์ชัน (ไม่ต้องเลือกเอง โควต้าตัวไหนหมดขึ้นตัวถัดไป)
                        </div>
                        {autoModelsSummary().map((row) => (
                          <div key={row.task} className="text-[11px] text-[var(--color-text-secondary)] leading-relaxed">
                            <span className="font-semibold text-[var(--color-text-primary)]/90">{row.label}:</span>{' '}
                            Gemini <span className="font-mono">{row.gemini}</span>
                            {editingDef.id === 'workers' && row.workersAi !== '—' && (
                              <>
                                {' '}· Workers AI <span className="font-mono">{row.workersAi}</span>
                              </>
                            )}
                            {editingDef.id === 'gemini' && row.publicAi !== '—' && <> · สำรองไม่ใช้คีย์: {row.publicAi}</>}
                            {row.workersAi === '—' && editingDef.id === 'workers' && <> · สายนี้ไม่มีใน Workers AI (ใช้ Gemini/ไมค์เบราว์เซอร์)</>}
                          </div>
                        ))}
                      </div>
                    )}

                    {connNote[editingDef.id] && connState[editingDef.id] !== 'checking' && connState[editingDef.id] !== 'unknown' && (
                      <div
                        role="status"
                        className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-[12px] leading-relaxed ${
                          connState[editingDef.id] === 'ok'
                            ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                            : 'border-yellow-400/30 bg-yellow-400/10 text-yellow-300'
                        }`}
                      >
                        {connState[editingDef.id] === 'ok' ? (
                          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                        ) : (
                          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                        )}
                        <span>{connNote[editingDef.id]}</span>
                      </div>
                    )}

                    <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => void (editingDef.provider === 'gemini' ? checkGemini() : checkPublic())}
                        disabled={connState[editingDef.id] === 'checking'}
                        className="h-10 px-4 rounded-lg border border-[var(--color-border)] text-[13px] font-semibold flex items-center justify-center gap-2 cursor-pointer hover:bg-[var(--color-surface-3)] disabled:opacity-60 disabled:cursor-wait"
                      >
                        {connState[editingDef.id] === 'checking' ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Activity className="w-4 h-4" />
                        )}
                        ทดสอบการเชื่อมต่อ
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSaveConnection(editingDef)}
                        className="h-10 px-5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-[13px] font-bold flex items-center justify-center gap-2 cursor-pointer"
                      >
                        {savedTick && provider === editingDef.provider ? <CheckCircle2 className="w-4 h-4" /> : <Save className="w-4 h-4" />}
                        {savedTick && provider === editingDef.provider ? 'บันทึกแล้ว' : 'บันทึกและใช้งาน'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {tab === 'voice' && (
              <div className="space-y-4">
                <h2 className="text-xl sm:text-2xl font-bold tracking-tight">เสียงและภาษา</h2>
          {/* Voice & Speech Setting */}
          <div className="bg-[var(--color-surface-2)] border border-[var(--color-border)] rounded-xl p-3.5 flex items-center justify-between transition-all hover:border-[var(--color-border-hover)]">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-[var(--color-accent)]/10 text-[var(--color-accent)] border border-[var(--color-accent)]/20">
                <Volume2 className="w-4 h-4" />
              </div>
              <div>
                <span className="font-black text-[var(--color-text-primary)] uppercase text-[11px] block">Voice Response (TTS)</span>
                <span className="text-[10px] text-[var(--color-text-secondary)] font-bold opacity-60">อ่านคำตอบเสียง Racing MotorBoy (RCMB) ให้อัตโนมัติ</span>
              </div>
            </div>
            <button
              onClick={onToggleTTS}
              className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase transition-all flex items-center gap-1.5 cursor-pointer shrink-0 border ${
                ttsEnabled
                  ? 'bg-[var(--color-accent)] text-white border-[var(--color-accent)] '
                  : 'bg-[var(--color-surface-3)] text-[var(--color-text-secondary)] border-[var(--color-border)] hover:bg-[var(--color-surface-4)]'
              }`}
            >
              {ttsEnabled ? 'ENABLED' : 'DISABLED'}
            </button>
          </div>

          {/* Dialect & Voice Language Selection */}
          <div className="bg-[var(--color-surface-2)] border border-[var(--color-border)] rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-lg bg-amber-500/10 text-amber-400 border border-amber-500/20">
                  <Languages className="w-4 h-4" />
                </div>
                <div>
                  <span className="font-black text-[var(--color-text-primary)] uppercase text-[11px] block">
                    ภาษาและสำเนียงเสียง (Language & Voice Dialect)
                  </span>
                  <span className="text-[10px] text-[var(--color-text-secondary)] font-bold opacity-60">
                    เลือกภาษาข้อความและเสียงตอบกลับของ AI
                  </span>
                </div>
              </div>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 flex items-center gap-1">
                <Zap className="w-3 h-3 text-emerald-400" /> Low Latency
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
              <button
                type="button"
                onClick={() => handleSetDialect('isan')}
                className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
                  selectedDialect === 'isan'
                    ? 'bg-amber-500/20 border-amber-500 text-amber-300 shadow-md ring-1 ring-amber-500/40'
                    : 'bg-[var(--color-surface-3)] border-[var(--color-border)] text-slate-300 hover:border-amber-500/40'
                }`}
              >
                <div className="text-xs font-black">ภาษาอีสาน</div>
                <div className="text-[10px] text-slate-400 mt-0.5">ช่างบอย หนองตาไก้</div>
              </button>

              <button
                type="button"
                onClick={() => handleSetDialect('central')}
                className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
                  selectedDialect === 'central'
                    ? 'bg-cyan-500/20 border-cyan-500 text-cyan-300 shadow-md ring-1 ring-cyan-500/40'
                    : 'bg-[var(--color-surface-3)] border-[var(--color-border)] text-slate-300 hover:border-cyan-500/40'
                }`}
              >
                <div className="text-xs font-black">ภาษาไทยกลาง</div>
                <div className="text-[10px] text-slate-400 mt-0.5">มาตรฐานทางการ</div>
              </button>

              <button
                type="button"
                onClick={() => handleSetDialect('auto')}
                className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
                  selectedDialect === 'auto'
                    ? 'bg-emerald-500/20 border-emerald-500 text-emerald-300 shadow-md ring-1 ring-emerald-500/40'
                    : 'bg-[var(--color-surface-3)] border-[var(--color-border)] text-slate-300 hover:border-emerald-500/40'
                }`}
              >
                <div className="text-xs font-black">อัตโนมัติ</div>
                <div className="text-[10px] text-slate-400 mt-0.5">ตามภาษาที่คุย</div>
              </button>
            </div>

            <div className="pt-2 border-t border-[var(--color-border)] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <span className="font-bold text-[var(--color-text-primary)] text-xs block">
                    ความเร็วเสียงพูดตอบกลับ (TTS Speech Rate)
                  </span>
                  <span className="text-[11px] text-[var(--color-text-secondary)]">
                    ปรับความเร็วการอ่านเสียงให้งานหน้างานเดินไวไม่ช้า
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => speechService.speak('สวัสดีครับลูกพี่ ทดสอบความเร็วเสียงพูดของน้องเรซซิ่ง มอเตอร์บอยครับ')}
                  className="px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 text-xs font-semibold cursor-pointer shrink-0 whitespace-nowrap"
                >
                  ทดสอบฟังเสียง
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {[
                  { rate: 0.9, label: '0.9x ปกติ', sub: 'ฟังชัด ช้าลง' },
                  { rate: 1.15, label: '1.15x กระชับไว', sub: 'ค่าแนะนำประจำอู่' },
                  { rate: 1.35, label: '1.35x เร่งด่วน', sub: 'อ่านสรุปรวดเร็ว' },
                ].map((opt) => (
                  <button
                    key={opt.rate}
                    type="button"
                    onClick={() => {
                      setSpeechRate(opt.rate);
                      speechService.setSpeechRate(opt.rate);
                    }}
                    className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
                      Math.abs(speechRate - opt.rate) < 0.05
                        ? 'bg-amber-500/20 border-amber-500 text-amber-300 ring-1 ring-amber-500/40'
                        : 'bg-[var(--color-surface-3)] border-[var(--color-border)] text-slate-300 hover:border-amber-500/40'
                    }`}
                  >
                    <div className="text-xs font-bold font-mono tabular-nums">{opt.label}</div>
                    <div className="text-[10px] text-slate-400 mt-0.5">{opt.sub}</div>
                  </button>
                ))}
              </div>
            </div>

            <div className="pt-2 border-t border-[var(--color-border)] flex items-center justify-between gap-3">
              <div>
                <span className="font-bold text-[var(--color-text-primary)] text-xs block">
                  โหมดสรุปสั้นตอนอ่านเสียง (Concise Voice Mode)
                </span>
                <span className="text-[11px] text-[var(--color-text-secondary)]">
                  ให้ AI ขึ้นต้นด้วยสรุป 1–2 ประโยคสำคัญเพื่อให้เสียงตอบกลับทันที
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  const next = !conciseVoice;
                  setConciseVoice(next);
                  speechService.setConciseVoiceMode(next);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition cursor-pointer shrink-0 border ${
                  conciseVoice
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                    : 'bg-[var(--color-surface-3)] text-slate-400 border-[var(--color-border)]'
                }`}
              >
                {conciseVoice ? 'เปิดใช้งาน' : 'ปิดไว้'}
              </button>
            </div>

            <div className="text-[11px] text-slate-400 leading-relaxed bg-[var(--color-surface-3)]/60 p-2.5 rounded-lg border border-[var(--color-border)] space-y-1">
              <div>
                <strong>ระบบเสียงสตรีมมิ่งตอบกลับไว (Low-Latency Streaming TTS):</strong>
              </div>
              <p className="text-slate-400">
                ระบบจะเริ่มอ่านออกเสียงประโยคแรกทันทีที่ AI ส่งข้อมูลครบวลีโดยไม่ต้องรอจนจบข้อความทั้งหมด
              </p>
            </div>
          </div>

              </div>
            )}

            {tab === 'shop' && (
              <div className="space-y-4">
                <h2 className="text-xl sm:text-2xl font-bold tracking-tight">ร้านและระบบ</h2>
          {/* Shop Information & Contact */}
          <div className="bg-[var(--color-surface-2)] border border-[var(--color-border)] rounded-xl p-4 flex items-center gap-3.5">
            <img
              src={MOTORBOY_LOGO}
              alt="บอย อะไหล่ยนต์"
              className="w-12 h-12 rounded-xl object-cover border border-amber-500/40 shadow-md shrink-0"
              referrerPolicy="no-referrer"
            />
            <div className="space-y-1">
              <span className="font-black text-[var(--color-accent)] block text-[10px] uppercase tracking-[0.2em]">Workshop Identity</span>
              <p className="text-[11px] text-[var(--color-text-primary)] font-bold flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-[var(--color-accent)] shrink-0" /> ช่างบอย หนองตาไก้ (บอย อะไหล่ยนต์)
              </p>
              <p className="text-[11px] text-[var(--color-text-primary)] font-bold flex items-center gap-1.5 font-mono">
                <Phone className="w-3.5 h-3.5 text-[var(--color-success)] shrink-0" /> <a href="tel:0822134904" className="hover:text-[var(--color-accent)] transition-colors underline decoration-dotted decoration-[var(--color-accent)]/50">082-213-4904</a>
              </p>
            </div>
          </div>

          {/* Labor Index: ดัชนีค่าแรงอิงรายได้ — ไม่อิงรายจ่าย/ราคาน้ำมัน */}
          <div className="bg-[var(--color-surface-2)] border border-[var(--color-border)] rounded-xl p-4 space-y-3">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-500 border border-emerald-500/20 shrink-0">
                <Activity className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-bold">ดัชนีค่าแรง (อิงเงินเดือนราชการ)</div>
                <div className="text-[10px] text-[var(--color-text-secondary)] opacity-70">
                  ราคาแนะนำใหม่ปรับตามเงินเดือนราชการ ป.ตรีแรกบรรจุ — รัฐบาลคุมฐาน · บิลเก่าไม่ย้อนแก้
                </div>
              </div>
            </div>
            {(() => {
              const row = currentGovSalaryRow(liSettings);
              const factor = laborIndexFactor(liSettings);
              return (
                <div className="grid grid-cols-2 min-[768px]:grid-cols-3 gap-2 text-center">
                  <div className="min-w-0 rounded-lg bg-[var(--color-surface-1)] border border-[var(--color-border)] p-2">
                    <div className="text-[10px] opacity-60">เงินเดือนราชการ</div>
                    <div className="text-xs sm:text-sm font-extrabold font-mono tabular-nums break-words">{row.monthly.toLocaleString()} ฿/ด.</div>
                  </div>
                  <div className="min-w-0 rounded-lg bg-[var(--color-surface-1)] border border-[var(--color-border)] p-2">
                    <div className="text-[10px] opacity-60 break-words">ดัชนี (ฐาน {GOV_SALARY_BASE.monthly.toLocaleString()}฿)</div>
                    <div className="text-xs sm:text-sm font-extrabold font-mono tabular-nums">×{factor.toFixed(2)}</div>
                  </div>
                  <div className="min-w-0 rounded-lg bg-[var(--color-surface-1)] border border-[var(--color-border)] p-2">
                    <div className="text-[10px] opacity-60">มีผลตั้งแต่</div>
                    <div className="text-[11px] font-bold font-mono break-words">{row.effective}</div>
                  </div>
                </div>
              );
            })()}
            <div className="text-[10px] text-[var(--color-text-secondary)] opacity-70 leading-relaxed">
              {currentGovSalaryRow(liSettings).source}
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-[10px] font-bold text-[var(--color-text-secondary)] opacity-70">
                ปรับราคาแนะนำใหม่ตามดัชนีอัตโนมัติ (บาทถ้วน ไม่มีเศษสตางค์)
              </span>
              <button
                type="button"
                onClick={() => handleToggleLaborIndex(!liSettings.auto)}
                className={`min-h-[48px] px-4 rounded-lg text-xs font-bold whitespace-nowrap border transition cursor-pointer ${
                  liSettings.auto
                    ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40'
                    : 'bg-[var(--color-surface-1)] text-[var(--color-text-secondary)] border-[var(--color-border)]'
                }`}
              >
                {liSettings.auto ? 'เปิดอยู่' : 'ปิดอยู่'}
              </button>
            </div>
            <div className="space-y-2 pt-2 border-t border-[var(--color-border)]">
              <div className="text-[10px] font-bold text-[var(--color-text-secondary)] opacity-70">
                เงินเดือนราชการล่วงหน้าตอนรัฐบาลประกาศขึ้น (ไม่พิมพ์ = ใช้ตารางในเครื่อง)
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  value={liDraft}
                  onChange={(e) => { setLiDraft(e.target.value); setLiError(''); setLiNotice(''); }}
                  placeholder="เช่น 19965"
                  inputMode="numeric"
                  className="flex-1 min-w-0 bg-[var(--color-surface-1)] border border-[var(--color-border)] rounded-lg px-3 py-2 text-xs font-mono text-[var(--color-text-primary)] focus:outline-none focus:border-emerald-500"
                />
                <button
                  type="button"
                  onClick={handleSaveLaborWage}
                  className="min-h-[48px] px-4 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 border border-emerald-500/40 text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer shrink-0"
                >
                  <span>บันทึกค่าแรง</span>
                </button>
                {liSettings.overrideWage !== null && (
                  <button
                    type="button"
                    onClick={handleClearLaborWage}
                    className="min-h-[48px] px-4 rounded-lg bg-[var(--color-surface-1)] text-[var(--color-text-secondary)] border border-[var(--color-border)] text-xs font-bold transition cursor-pointer shrink-0"
                  >
                    ลบค่าที่ระบุ
                  </button>
                )}
              </div>
              {liError && <p className="text-[11px] text-rose-400 font-bold">{liError}</p>}
              {liNotice && !liError && <p className="text-[11px] text-emerald-400 font-bold">{liNotice}</p>}
            </div>
          </div>

          {/* Payment Channel: TrueMoney — QR บนสลิป + ปุ่มรับเงินในโมดัลบิล */}
          <div className="bg-[var(--color-surface-2)] border border-[var(--color-border)] rounded-xl p-4 space-y-3">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-lg bg-orange-500/10 text-orange-500 border border-orange-500/20 shrink-0">
                <QrCode className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-bold">ช่องทางรับเงิน (TrueMoney)</div>
                <div className="text-[10px] text-[var(--color-text-secondary)] opacity-70">
                  QR ประทับบนภาพสลิป + ปุ่มรับเงินในเมนูบิล — เก็บในเครื่องนี้ ไม่ซิงค์ขึ้นคลาวด์
                </div>
              </div>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                value={payDraft}
                onChange={(e) => { setPayDraft(e.target.value); setPayError(''); setPayNotice(''); }}
                placeholder="https://profile.truemoney.com/XXXX"
                className="flex-1 min-w-0 bg-[var(--color-surface-1)] border border-[var(--color-border)] rounded-lg px-3 py-2 text-xs font-mono text-[var(--color-text-primary)] focus:outline-none focus:border-orange-500"
              />
              <button
                type="button"
                onClick={handleSavePaymentUrl}
                className="min-h-[48px] px-4 rounded-lg bg-orange-500 hover:bg-orange-400 text-slate-950 text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer shrink-0"
              >
                <Save className="w-3.5 h-3.5" />
                <span>บันทึกลิงก์</span>
              </button>
            </div>
            {payError && <p className="text-[11px] text-rose-400 font-bold">{payError}</p>}
            {payNotice && !payError && <p className="text-[11px] text-emerald-400 font-bold">{payNotice}</p>}
            <div className="flex items-center justify-between gap-3">
              <span className="text-[10px] font-bold text-[var(--color-text-secondary)] opacity-70">
                ประทับ QR ลงภาพสลิปที่ส่งลูกค้า
              </span>
              <button
                type="button"
                onClick={() => handleTogglePayOnSlip(!paySettings.showOnSlip)}
                className={`min-h-[48px] px-4 rounded-lg text-xs font-bold whitespace-nowrap border transition cursor-pointer ${
                  paySettings.showOnSlip
                    ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40'
                    : 'bg-[var(--color-surface-1)] text-[var(--color-text-secondary)] border-[var(--color-border)]'
                }`}
              >
                {paySettings.showOnSlip ? 'เปิดอยู่' : 'ปิดอยู่'}
              </button>
            </div>
            <div className="space-y-2 pt-2 border-t border-[var(--color-border)]">
              <div className="text-[10px] font-bold text-[var(--color-text-secondary)] opacity-70">
                เลขพร้อมเพย์ (ไม่บังคับ) — ตั้งแล้วสลิปจะเปลี่ยนเป็น Thai QR ฝังยอดคงเหลือใน QR ให้เอง
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  value={payPpDraft}
                  onChange={(e) => { setPayPpDraft(e.target.value); setPayError(''); setPayNotice(''); }}
                  placeholder="082-213-4904 หรือเลขบัตร 13 หลัก"
                  className="flex-1 min-w-0 bg-[var(--color-surface-1)] border border-[var(--color-border)] rounded-lg px-3 py-2 text-xs font-mono text-[var(--color-text-primary)] focus:outline-none focus:border-orange-500"
                />
                <button
                  type="button"
                  onClick={handleSavePromptPay}
                  className="min-h-[48px] px-4 rounded-lg bg-orange-500/15 hover:bg-orange-500/25 text-orange-400 border border-orange-500/40 text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer shrink-0"
                >
                  <span>บันทึกเลขพร้อมเพย์</span>
                </button>
                {paySettings.promptPay && (
                  <button
                    type="button"
                    onClick={handleClearPromptPay}
                    className="min-h-[48px] px-4 rounded-lg bg-[var(--color-surface-1)] text-[var(--color-text-secondary)] border border-[var(--color-border)] text-xs font-bold transition cursor-pointer shrink-0"
                  >
                    ลบเลข
                  </button>
                )}
              </div>
              {paySettings.promptPay && (
                <div className="text-[10px] font-mono text-emerald-400">
                  ใช้อยู่: {paySettings.promptPay.kind === 'phone' ? 'เบอร์มือถือ' : 'เลขบัตร 13 หลัก'} {paySettings.promptPay.value}
                </div>
              )}
            </div>
            {normalizePaymentUrl(payDraft).ok && (
              <div className="flex items-center gap-3 pt-1">
                <div
                  className="shrink-0 rounded-lg border border-[var(--color-border)] overflow-hidden bg-white"
                  dangerouslySetInnerHTML={{ __html: resolvePaymentQr({ url: (normalizePaymentUrl(payDraft) as { ok: true; url: string }).url, promptPay: paySettings.promptPay }, undefined, 96).svg }}
                />
                <div className="min-w-0 text-[10px] text-[var(--color-text-secondary)] space-y-1">
                  <div className="font-bold text-orange-400">
                    QR ที่ใช้จริงตอนนี้: {paySettings.promptPay ? 'พร้อมเพย์ (Thai QR)' : 'TrueMoney Wallet'}
                  </div>
                  <div className="font-mono break-all">{paymentShortLabel((normalizePaymentUrl(payDraft) as { ok: true; url: string }).url)}</div>
                  <p className="opacity-70 leading-relaxed">
                    ตัวอย่าง QR บนสลิป — ตั้งเลขพร้อมเพย์แล้วลูกค้าสแกนยอดเด้งทันที ไม่ตั้งก็ยังสแกนหน้าทรูมันนี่ได้
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Offline Mode Status Simulation Toggle */}
          {onToggleOnline && (
            <div className="bg-[var(--color-surface-2)] border border-[var(--color-border)] rounded-xl p-3.5 flex items-center justify-between transition-all hover:border-[var(--color-border-hover)]">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-amber-500/10 text-amber-500 border border-amber-500/20">
                  <WifiOff className="w-4 h-4" />
                </div>
                <div>
                  <span className="font-black text-[var(--color-text-primary)] uppercase text-[11px] block">Offline Simulator (สำหรับทดสอบ)</span>
                  <span className="text-[10px] text-[var(--color-text-secondary)] font-bold opacity-60">ทดสอบสถานะออฟไลน์</span>
                </div>
              </div>
              <button
                onClick={onToggleOnline}
                className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase transition-all flex items-center gap-1.5 cursor-pointer shrink-0 border ${
                  !isOnline
                    ? 'bg-amber-600 text-white border-amber-600 '
                    : 'bg-[var(--color-surface-3)] text-[var(--color-text-secondary)] border-[var(--color-border)] hover:bg-[var(--color-surface-4)]'
                }`}
              >
                {!isOnline ? 'OFFLINE' : 'ONLINE'}
              </button>
            </div>
          )}

              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
