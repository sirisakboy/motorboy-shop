import { apiUrl } from '../lib/apiUrl';
import React, { useCallback, useEffect, useState } from 'react';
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
  Activity,
  Cloud,
  QrCode,
  Save,
} from 'lucide-react';
import { AIConfig, AIProvider, DialectMode } from '../types';
import { speechService } from '../services/speechService';
import { MOTORBOY_LOGO } from '../assets/logo';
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
import { autoModelsSummary } from '../lib/aiModelCatalog';
// ตารางแบ่งแผนก AI — งานไหนให้ AI ตัวไหนตอบ (แหล่งเดียวกับเซิร์ฟเวอร์ทั้งสองรันไทม์)
import { AI_DEPARTMENTS, DEPARTMENT_SHORT_NAME } from '../lib/aiDepartments';
import { OFFLINE_AI_MODEL } from '../lib/offlineIsanAi';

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
type RuntimeStatus = 'unknown' | 'checking' | 'ready' | 'unavailable' | 'down';
type GeminiProbeState = 'idle' | 'checking' | 'success' | 'failure';

const DEFAULT_AI_CONFIG: AIConfig = { provider: 'gemini' };
const TABS: Array<{ id: TabId; label: string; Icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'ai', label: 'เชื่อมต่อ AI', Icon: Link2 },
  { id: 'voice', label: 'เสียงและภาษา', Icon: Volume2 },
  { id: 'shop', label: 'ร้านและระบบ', Icon: Store },
];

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
  // Chat provider is fixed; the key is configured in server secrets and never entered/stored by this browser.
  const provider: AIProvider = 'gemini';
  const activeAiRouteName = 'Google Gemini (server key) → Local-0.1';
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

  // ---- Runtime capability checks (chat and transcription are separate paths) ----
  const [geminiStatus, setGeminiStatus] = useState<RuntimeStatus>('unknown');
  const [geminiNote, setGeminiNote] = useState('');
  const [geminiRuntime, setGeminiRuntime] = useState('');
  const [geminiProbeState, setGeminiProbeState] = useState<GeminiProbeState>('idle');
  const [geminiProbeMessage, setGeminiProbeMessage] = useState('');
  const [geminiProbeNextStep, setGeminiProbeNextStep] = useState('');
  const [geminiProbeRetryUntil, setGeminiProbeRetryUntil] = useState(0);
  const [geminiProbeRetrySeconds, setGeminiProbeRetrySeconds] = useState(0);
  const [transcriptionStatus, setTranscriptionStatus] = useState<RuntimeStatus>('unknown');
  const [transcriptionNote, setTranscriptionNote] = useState('');
  const [transcriptionMaxBytes, setTranscriptionMaxBytes] = useState(300_000);

  useEffect(() => {
    if (!geminiProbeRetryUntil) {
      setGeminiProbeRetrySeconds(0);
      return;
    }
    const updateCountdown = () => {
      const remaining = Math.max(0, Math.ceil((geminiProbeRetryUntil - Date.now()) / 1000));
      setGeminiProbeRetrySeconds(remaining);
      if (remaining === 0) setGeminiProbeRetryUntil(0);
    };
    updateCountdown();
    const timer = window.setInterval(updateCountdown, 250);
    return () => window.clearInterval(timer);
  }, [geminiProbeRetryUntil]);

  const refreshRuntimeStatus = useCallback(async () => {
    setGeminiStatus('checking');
    setTranscriptionStatus('checking');
    try {
      const [healthResponse, voiceResponse] = await Promise.all([
        fetch(apiUrl('/api/health')),
        fetch(apiUrl('/api/voice-note/status')),
      ]);
      if (!healthResponse.ok || !voiceResponse.ok) throw new Error('status unavailable');
      const [health, voice] = await Promise.all([healthResponse.json(), voiceResponse.json()]);
      setGeminiRuntime(String(health?.runtime || 'ไม่ทราบ'));
      const geminiReady = health?.ai?.geminiReady === true;
      setGeminiStatus(geminiReady ? 'ready' : 'unavailable');
      setGeminiNote(geminiReady
        ? health?.ai?.geminiNote || 'ตั้งค่า GEMINI_API_KEY ฝั่งเซิร์ฟเวอร์แล้ว; การเรียกจริงตรวจเมื่อส่งคำขอ'
        : health?.ai?.geminiNote || 'ยังไม่ได้ตั้ง GEMINI_API_KEY ฝั่งเซิร์ฟเวอร์ — ใช้ Local-0.1');

      const transcriptionReady = voice?.workersAiReady === true;
      setTranscriptionStatus(transcriptionReady ? 'ready' : 'unavailable');
      setTranscriptionMaxBytes(Number(voice?.maxRawBytes) || 300_000);
      setTranscriptionNote(transcriptionReady
        ? `Workers AI Whisper binding พร้อมรับคำขอ${voice?.model ? ` (${voice.model})` : ''}; ผลจริงยืนยันเมื่อส่งคลิป`
        : voice?.note || 'ถอดเสียงไม่พร้อมในรันไทม์นี้ — พิมพ์ข้อความแทนได้');
    } catch {
      setGeminiStatus('down');
      setGeminiNote('ตรวจสถานะเซิร์ฟเวอร์ไม่ได้');
      setTranscriptionStatus('down');
      setTranscriptionNote('ตรวจสถานะการถอดเสียงไม่ได้ — พิมพ์ข้อความแทนได้');
    }
  }, []);

  const runGeminiProbe = useCallback(async () => {
    if (geminiProbeState === 'checking' || geminiProbeRetryUntil > Date.now()) return;
    setGeminiProbeState('checking');
    setGeminiProbeMessage('กำลังส่งคำทดสอบสั้น ๆ จาก runtime นี้ไปยัง Gemini…');
    setGeminiProbeNextStep('');
    try {
      const response = await fetch(apiUrl('/api/ai/check'), {
        method: 'POST',
        headers: { Accept: 'application/json' },
      });
      const result = await response.json().catch(() => null);
      if (response.status === 429) {
        const headerSeconds = Number(response.headers.get('Retry-After'));
        const bodySeconds = Number(result?.retryAfterSeconds);
        const retrySeconds = Math.min(60, Math.max(1, Math.ceil(
          Number.isFinite(headerSeconds) && headerSeconds > 0
            ? headerSeconds
            : Number.isFinite(bodySeconds) && bodySeconds > 0 ? bodySeconds : 60,
        )));
        const probeLimited = result?.code === 'rate_limited';
        setGeminiProbeState('failure');
        setGeminiProbeMessage(probeLimited
          ? 'ถึงขีดจำกัดการทดสอบของ runtime — คำขอนี้ยังไม่ได้เรียก Gemini'
          : String(result?.message || result?.error || 'runtime จำกัดคำขอชั่วคราว — คำขอนี้ยังไม่ได้เรียก Gemini'));
        setGeminiProbeNextStep(probeLimited
          ? 'รอ countdown บนปุ่มก่อนลองใหม่; VPN/เครือข่ายที่แชร์ IP อาจใช้โควตาร่วมกัน'
          : String(result?.nextStep || 'รอ countdown บนปุ่มก่อนลองใหม่'));
        setGeminiProbeRetryUntil(Date.now() + retrySeconds * 1000);
        return;
      }
      if (!response.ok && response.status === 404) {
        setGeminiProbeState('failure');
        setGeminiProbeMessage('runtime นี้ไม่มีเส้นทางทดสอบ Gemini — อาจกำลังใช้ deploy รุ่นเก่า');
        setGeminiProbeNextStep('ตรวจ URL/runtime ที่เปิดและ deploy เวอร์ชันที่มี /api/ai/check');
        return;
      }
      if (result?.ok === true) {
        setGeminiProbeState('success');
        setGeminiProbeMessage(String(result.message || 'Gemini ตอบคำทดสอบจาก runtime นี้ได้'));
        const versionNote = result.modelVersion ? ` · version: ${String(result.modelVersion)}` : '';
        const usage = result.usageMetadata as { totalTokenCount?: number; promptTokenCount?: number; candidatesTokenCount?: number } | undefined;
        const usageNote = usage && typeof usage.totalTokenCount === 'number'
          ? ` · tokens: ${usage.totalTokenCount} (in ${usage.promptTokenCount || 0} / out ${usage.candidatesTokenCount || 0})`
          : '';
        setGeminiProbeNextStep(`runtime: ${String(result.runtime || geminiRuntime || 'ไม่ทราบ')} · model: ${String(result.model || 'ไม่ทราบ')}${versionNote}${usageNote}`);
        return;
      }
      setGeminiProbeState('failure');
      setGeminiProbeMessage(String(result?.message || `เส้นทางทดสอบตอบ HTTP ${response.status} โดยไม่มีรายละเอียด`));
      setGeminiProbeNextStep(String(result?.nextStep || 'ตรวจ runtime และ server/Function logs โดยไม่เปิดเผยค่า API key'));
    } catch {
      setGeminiProbeState('failure');
      setGeminiProbeMessage('เรียกเส้นทางทดสอบ Gemini ไม่ถึง — ยังแยกไม่ได้ว่าเป็นปัญหาเซิร์ฟเวอร์หรือเครือข่าย');
      setGeminiProbeNextStep('ตรวจว่าแอปชี้ไปยัง runtime ที่ถูกต้องและเปิดใช้งาน API ได้; ไม่ต้องส่ง API key มา');
    }
  }, [geminiProbeRetryUntil, geminiProbeState, geminiRuntime]);

  useEffect(() => {
    if (isOpen) void refreshRuntimeStatus();
  }, [isOpen, refreshRuntimeStatus]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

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
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-xl sm:text-2xl font-bold tracking-tight">เชื่อมต่อ AI</h2>
                    <p className="text-[13px] text-[var(--color-text-secondary)] mt-1 leading-relaxed">
                      แชทใช้ Gemini ผ่านคีย์ฝั่งเซิร์ฟเวอร์เมื่อพร้อม แล้ว fallback เป็น Local-0.1 ในเครื่อง
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void refreshRuntimeStatus()}
                    className="h-9 px-3 rounded-lg border border-[var(--color-border)] text-[12px] font-semibold flex items-center gap-2 cursor-pointer hover:bg-[var(--color-surface-3)]"
                  >
                    <Activity className="w-4 h-4" /> ตรวจสถานะอีกครั้ง
                  </button>
                </div>

                <div
                  role="group"
                  aria-label="เส้นทางแชท AI"
                  data-testid="active-ai-route"
                  data-provider={provider}
                  className="rounded-xl border border-cyan-400/30 bg-cyan-500/5 p-3 space-y-2"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-semibold text-[var(--color-text-secondary)]">เส้นทางแชท (กำหนดตายตัว)</span>
                    <span aria-live="polite" className="text-sm font-bold text-[var(--color-text-primary)]">{activeAiRouteName}</span>
                  </div>
                  <p className="text-[11px] leading-relaxed text-[var(--color-text-secondary)]">
                    คีย์ GEMINI_API_KEY ตั้งบนเซิร์ฟเวอร์เท่านั้น ไม่เก็บในแอปหรือ localStorage; คำถามช่างทั่วไปใช้ Gemini ก่อนเมื่อพร้อม แต่คำถามที่ตอบได้จากข้อมูลร้านจริง เช่น คิว/สต็อก อาจตั้งใจให้ Local-0.1 ตอบก่อนเพื่อไม่ส่งข้อมูลขึ้นคลาวด์
                  </p>
                </div>

                <div className="grid grid-cols-1 min-[520px]:grid-cols-2 gap-3">
                  <div className="rounded-xl border border-[var(--color-border)] p-3 bg-[var(--color-surface-2)] space-y-2">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-lg border flex items-center justify-center bg-orange-500/15 text-orange-300 border-orange-400/30">
                        <Cloud className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="text-sm font-bold">Google Gemini</div>
                        <div className={`text-[11px] font-semibold ${geminiStatus === 'ready' ? 'text-emerald-300' : geminiStatus === 'checking' ? 'text-cyan-300' : 'text-amber-300'}`}>
                          {geminiStatus === 'ready' ? 'พบ server key · ยังไม่ยืนยันการเรียก API' : geminiStatus === 'checking' ? 'กำลังตรวจ…' : geminiStatus === 'down' ? 'ตรวจไม่ได้' : 'ยังไม่พบ server key ใน runtime นี้'}
                        </div>
                      </div>
                    </div>
                    <p role="status" className="text-[11px] text-[var(--color-text-secondary)] leading-relaxed">{geminiNote || 'สถานะนี้ตรวจเฉพาะว่าพบ GEMINI_API_KEY ฝั่งเซิร์ฟเวอร์หรือไม่'}</p>
                    <p className="text-[10px] text-[var(--color-text-secondary)]">runtime ที่แอปเรียกอยู่: <span className="font-mono">{geminiRuntime || 'กำลังตรวจ…'}</span></p>
                    <button
                      type="button"
                      onClick={() => void runGeminiProbe()}
                      disabled={geminiProbeState === 'checking' || geminiProbeRetrySeconds > 0}
                      data-testid="test-gemini-connection"
                      className="h-9 px-3 rounded-lg border border-orange-400/40 bg-orange-500/10 text-[11px] font-semibold text-orange-100 inline-flex items-center gap-2 cursor-pointer hover:bg-orange-500/20 disabled:opacity-60 disabled:cursor-wait"
                    >
                      <Zap className="w-3.5 h-3.5" />
                      {geminiProbeState === 'checking'
                        ? 'กำลังทดสอบ Gemini…'
                        : geminiProbeRetrySeconds > 0
                          ? `รอ ${geminiProbeRetrySeconds} วินาที`
                          : 'ทดสอบเรียก Gemini จริง'}
                    </button>
                    {geminiProbeState !== 'idle' && (
                      <div
                        role="status"
                        aria-live="polite"
                        data-testid="gemini-connectivity-result"
                        className={`rounded-lg border p-2 text-[11px] leading-relaxed ${geminiProbeState === 'success' ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-100' : geminiProbeState === 'checking' ? 'border-cyan-400/30 bg-cyan-500/10 text-cyan-100' : 'border-amber-400/30 bg-amber-500/10 text-amber-100'}`}
                      >
                        <div>{geminiProbeMessage}</div>
                        {geminiProbeNextStep && <div className="mt-1 opacity-90">{geminiProbeNextStep}</div>}
                      </div>
                    )}
                    <p className="text-[10px] text-[var(--color-text-secondary)]">ทดสอบนี้เรียก generateContent ของ chat model จริงด้วย prompt สั้น ไม่มีข้อมูลร้าน และใช้โควต้า provider เล็กน้อย; ไม่ได้ส่งภาพเพื่อทดสอบ vision. จำกัด 3 ครั้งต่อนาทีต่อ IP (VPN/เครือข่ายแชร์อาจใช้โควตาร่วมกัน) · ห้ามใส่ key ในแอปหรือ localStorage</p>
                  </div>

                  <div className="rounded-xl border border-[var(--color-border)] p-3 bg-[var(--color-surface-2)] space-y-2">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-lg border flex items-center justify-center bg-yellow-500/15 text-yellow-300 border-yellow-400/30">
                        <WifiOff className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="text-sm font-bold">{OFFLINE_AI_MODEL} — AI ในเครื่องร้าน</div>
                        <div className="text-[11px] font-semibold text-emerald-300">พร้อมเสมอในแอป</div>
                      </div>
                    </div>
                    <p className="text-[11px] text-[var(--color-text-secondary)] leading-relaxed">
                      เป็นชั้นสำรองเมื่อไม่มีคีย์/เน็ต หรือ Gemini ตอบไม่สำเร็จ; ไม่ต้องใช้คีย์หรืออินเทอร์เน็ต
                    </p>
                  </div>

                  <div className="rounded-xl border border-[var(--color-border)] p-3 bg-[var(--color-surface-2)] space-y-2 min-[520px]:col-span-2">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-lg border flex items-center justify-center bg-cyan-500/15 text-cyan-300 border-cyan-400/30">
                        <Sparkles className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="text-sm font-bold">Notebook / Android — ถอดเสียง Whisper</div>
                        <div className={`text-[11px] font-semibold ${transcriptionStatus === 'ready' ? 'text-emerald-300' : transcriptionStatus === 'checking' ? 'text-cyan-300' : 'text-amber-300'}`}>
                          {transcriptionStatus === 'ready' ? 'Workers AI binding พร้อม' : transcriptionStatus === 'checking' ? 'กำลังตรวจ…' : transcriptionStatus === 'down' ? 'ตรวจไม่ได้' : 'ไม่พร้อมใน runtime นี้'}
                        </div>
                      </div>
                    </div>
                    <p role="status" className="text-[11px] text-[var(--color-text-secondary)] leading-relaxed">{transcriptionNote || 'ตรวจสถานะการถอดเสียงแยกจาก chat'}</p>
                    <p className="text-[10px] text-[var(--color-text-secondary)]">ถ้ามี binding รองรับไฟล์เสียงดิบไม่เกิน {transcriptionMaxBytes.toLocaleString()} ไบต์; ไม่มีระบบถอดเสียงออฟไลน์ และพิมพ์ข้อความแทนได้เสมอ</p>
                  </div>
                </div>

                <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-2)] p-3">
                  <div className="text-sm font-bold">โมเดลที่ตั้งไว้ตามงาน</div>
                  <p className="mt-1 text-[10px] leading-relaxed text-[var(--color-text-secondary)]">Chat และ vision pin ไปที่ Gemini Helium รุ่นเดียว; หากตอบผิดพลาดรวมถึง 404/429 จะใช้ Local-0.1 โดยไม่ retry Gemini รุ่นอื่น. ข้อความโควต้าเป็นคำแนะนำ ไม่ใช่ตัวเลขคงเหลือหรือ spend cap.</p>
                  <div className="mt-2 space-y-1">
                    {autoModelsSummary().map((row) => (
                      <div key={row.task} className="text-[11px] text-[var(--color-text-secondary)] leading-relaxed">
                        <span className="font-semibold text-[var(--color-text-primary)]/90">{row.label}:</span>{' '}
                        <span className="font-mono">{row.provider} · {row.model}{row.modelFallbacks.length ? ` → ${row.modelFallbacks.join(' → ')}` : ''}</span>
                        <span> · fallback: {row.fallback}</span>
                        <div className="text-[10px] text-[var(--color-text-secondary)]/80">{row.quotaNote}</div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-2)] p-3">
                  <div className="text-sm font-bold">แผนก AI ของร้าน</div>
                  <ul className="mt-2 space-y-1.5">
                    {AI_DEPARTMENTS.map((d) => (
                      <li key={d.id} className="flex items-start gap-2 text-[11px] leading-relaxed">
                        <span aria-hidden="true" className="shrink-0">{d.emoji}</span>
                        <span className="min-w-0">
                          <span className="font-semibold text-[var(--color-text-primary)]/90">{DEPARTMENT_SHORT_NAME[d.id]}</span>
                          <span className="text-[var(--color-text-secondary)]"> — {d.mission}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p className="text-[10px] text-[var(--color-text-secondary)]/80 mt-2">
                    สถานะนี้ไม่ทดสอบการเชื่อมต่อ Gemini และไม่ส่งข้อความผู้ใช้ (`/api/public-ai/status`)
                  </p>
                </div>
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
