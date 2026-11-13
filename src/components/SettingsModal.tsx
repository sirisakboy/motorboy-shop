import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Settings,
  X,
  Volume2,
  Phone,
  MapPin,
  Moon,
  WifiOff,
  Sun,
  Languages,
  Zap,
  Link2,
  Monitor,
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
} from 'lucide-react';
import { useTheme } from '../contexts/ThemeContext';
import { AIConfig, AIProvider, DialectMode } from '../types';
import { speechService } from '../services/speechService';
import { MOTORBOY_LOGO } from '../assets/logo';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  apiKey?: string;
  onSaveApiKey?: (key: string) => void;
  ttsEnabled: boolean;
  onToggleTTS: () => void;
  isOnline?: boolean;
  onToggleOnline?: () => void;
  aiConfig?: AIConfig;
  onSaveAIConfig?: (config: AIConfig) => void;
}

type TabId = 'ai' | 'voice' | 'display' | 'shop';
type ConnId = 'gemini' | 'pollinations' | 'duckchat';
type ConnState = 'unknown' | 'checking' | 'ok' | 'down' | 'nokey';

interface ConnDef {
  id: ConnId;
  provider: AIProvider;
  name: string;
  hint: string;
  Icon: React.ComponentType<{ className?: string }>;
  tile: string;
  needsKey: boolean;
}

/** ผู้ให้บริการ AI ที่ระบบหลังบ้านรองรับจริง (ไม่ใส่เจ้าที่ยังต่อไม่ได้) */
const CONNECTIONS: ConnDef[] = [
  {
    id: 'gemini',
    provider: 'gemini',
    name: 'Google Gemini',
    hint: 'ตัวหลัก: วิเคราะห์รูป + ถอดเสียง',
    Icon: Sparkles,
    tile: 'bg-sky-500/15 text-sky-300 border-sky-400/30',
    needsKey: true,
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
    tile: 'bg-amber-500/15 text-amber-300 border-amber-400/30',
    needsKey: false,
  },
];

const TABS: Array<{ id: TabId; label: string; Icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'ai', label: 'เชื่อมต่อ AI', Icon: Link2 },
  { id: 'voice', label: 'เสียงและภาษา', Icon: Volume2 },
  { id: 'display', label: 'หน้าจอ', Icon: Monitor },
  { id: 'shop', label: 'ข้อมูลร้าน', Icon: Store },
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
  const { nightShiftEnabled, toggleNightShift, highContrastEnabled, toggleHighContrast } = useTheme();
  const provider: AIProvider = aiConfig.provider || 'gemini';
  const [selectedDialect, setSelectedDialect] = useState<DialectMode>(aiConfig.dialect || speechService.getDialect());
  const [tab, setTab] = useState<TabId>('ai');

  // ---- สถานะการเชื่อมต่อ (ถามจากเซิร์ฟเวอร์จริง) ----
  const [connState, setConnState] = useState<Record<ConnId, ConnState>>({
    gemini: 'unknown',
    pollinations: 'unknown',
    duckchat: 'unknown',
  });
  const [connNote, setConnNote] = useState<Partial<Record<ConnId, string>>>({});
  const [chatModels, setChatModels] = useState<string[]>([]);

  // ---- ฟอร์มตั้งค่าการเชื่อมต่อ ----
  const [editing, setEditing] = useState<ConnId | null>(null);
  const [draftName, setDraftName] = useState('');
  const [draftModel, setDraftModel] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [savedTick, setSavedTick] = useState(false);
  const editorRef = useRef<HTMLDivElement>(null);

  // เปิดฟอร์มแล้วเลื่อนให้เห็น (บนมือถือฟอร์มอยู่ใต้การ์ด)
  useEffect(() => {
    if (editing) editorRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [editing]);

  useEffect(() => {
    if (isOpen) setSelectedDialect(aiConfig.dialect || speechService.getDialect());
  }, [aiConfig.dialect, isOpen]);

  const checkGemini = useCallback(async () => {
    setConnState((s) => ({ ...s, gemini: 'checking' }));
    try {
      const res = await fetch('/api/health');
      if (!res.ok) throw new Error(String(res.status));
      const data = await res.json();
      const ready = Boolean(data?.ai?.geminiKeyConfigured ?? data?.voiceNote?.geminiReady);
      if (Array.isArray(data?.ai?.chatModels)) setChatModels(data.ai.chatModels);
      setConnState((s) => ({ ...s, gemini: ready ? 'ok' : 'nokey' }));
      setConnNote((n) => ({
        ...n,
        gemini: ready
          ? 'เซิร์ฟเวอร์ตอบสนอง และมีคีย์ Gemini ตั้งไว้แล้ว (ยังไม่ได้ยิงคำถามจริงไปที่ Gemini)'
          : 'เซิร์ฟเวอร์ยังไม่มีคีย์ Gemini ให้ใส่ GEMINI_API_KEY ในไฟล์ .env ของเซิร์ฟเวอร์',
      }));
    } catch {
      setConnState((s) => ({ ...s, gemini: 'down' }));
      setConnNote((n) => ({ ...n, gemini: 'ติดต่อเซิร์ฟเวอร์ของร้านไม่ได้' }));
    }
  }, []);

  const checkPublic = useCallback(async () => {
    setConnState((s) => ({ ...s, pollinations: 'checking', duckchat: 'checking' }));
    try {
      const res = await fetch('/api/public-ai/status');
      const data = res.ok ? await res.json() : { providers: [] };
      const find = (id: string) => (data.providers || []).find((p: any) => p.id === id);
      const next: Partial<Record<ConnId, ConnState>> = {};
      const notes: Partial<Record<ConnId, string>> = {};
      (['pollinations', 'duckchat'] as const).forEach((id) => {
        const p = find(id);
        next[id] = p?.reachable ? 'ok' : 'down';
        notes[id] = p?.note || 'ติดต่อไม่ได้ชั่วคราว';
      });
      setConnState((s) => ({ ...s, ...next }));
      setConnNote((n) => ({ ...n, ...notes }));
    } catch {
      setConnState((s) => ({ ...s, pollinations: 'down', duckchat: 'down' }));
      setConnNote((n) => ({ ...n, pollinations: 'ติดต่อเซิร์ฟเวอร์ของร้านไม่ได้', duckchat: 'ติดต่อเซิร์ฟเวอร์ของร้านไม่ได้' }));
    }
  }, []);

  // เปิดหน้าต่างแล้วเช็คสถานะให้เลย 1 รอบ
  useEffect(() => {
    if (!isOpen) return;
    void checkGemini();
    void checkPublic();
  }, [isOpen, checkGemini, checkPublic]);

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
    setShowKey(false);
    setSavedTick(false);
  };

  const handleSaveConnection = (c: ConnDef) => {
    onSaveAIConfig?.({
      ...aiConfig,
      provider: c.provider,
      dialect: selectedDialect,
      geminiModel: c.provider === 'gemini' ? draftModel || undefined : aiConfig.geminiModel,
      connectionNames: { ...aiConfig.connectionNames, [c.provider]: draftName.trim() || undefined },
    });
    setSavedTick(true);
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
    switch (st) {
      case 'ok':
        return { dot: 'bg-emerald-400', cls: 'text-emerald-400', text: 'เชื่อมต่อแล้ว', extra: model };
      case 'nokey':
        return { dot: 'bg-amber-400', cls: 'text-amber-300', text: 'ยังไม่ได้ตั้งคีย์', extra: '' };
      case 'down':
        return { dot: 'bg-rose-400', cls: 'text-rose-300', text: 'ติดต่อไม่ได้', extra: '' };
      case 'checking':
        return { dot: 'bg-sky-400 animate-pulse', cls: 'text-sky-300', text: 'กำลังตรวจ…', extra: '' };
      default:
        return { dot: 'bg-slate-500', cls: 'text-slate-400', text: 'ยังไม่ได้ตรวจ', extra: '' };
    }
  };

  const editingDef = CONNECTIONS.find((c) => c.id === editing) || null;
  const fieldCls =
    'w-full h-10 px-3 rounded-lg bg-[var(--color-surface-3)] border border-[var(--color-border)] text-[13px] text-[var(--color-text-primary)] placeholder:text-[var(--color-text-secondary)]/60 focus:outline-none focus:border-sky-400 focus:ring-1 focus:ring-sky-400/40';

  return (
    <div id="settings-modal" className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/60 backdrop-blur-xs animate-fadeIn">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="การตั้งค่า"
        className="bg-[var(--color-bg)] border border-[var(--color-border)] rounded-2xl w-full max-w-4xl flex flex-col sm:flex-row h-[92dvh] sm:h-[min(760px,92dvh)] shadow-2xl text-[var(--color-text-primary)] overflow-hidden"
      >
        {/* แถบเมนูซ้าย (มือถือ = แถบแนวนอนด้านบน) */}
        <aside className="shrink-0 sm:w-48 border-b sm:border-b-0 sm:border-r border-[var(--color-border)] bg-[var(--color-surface)]/50 flex sm:flex-col">
          <div className="hidden sm:flex items-center gap-2 px-4 h-14 border-b border-[var(--color-border)]">
            <Settings className="w-4 h-4 text-sky-400" />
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
                    ? 'bg-sky-500/10 text-sky-300 border-sky-400'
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
        <div className="flex-1 min-w-0 flex flex-col">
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

          <div className="flex-1 overflow-y-auto p-4 sm:p-6 text-xs custom-scrollbar">
            {tab === 'ai' && (
              <div className="space-y-4">
                <div>
                  <h2 className="text-xl sm:text-2xl font-bold tracking-tight">เชื่อมต่อ AI</h2>
                  <p className="text-[13px] text-[var(--color-text-secondary)] mt-1 leading-relaxed">
                    เลือกผู้ให้บริการ AI ที่ผู้ช่วยของร้านจะใช้ตอบ ตัวที่ใช้งานอยู่มีกรอบสีฟ้า
                  </p>
                </div>

                <div className="grid grid-cols-1 min-[520px]:grid-cols-3 gap-3">
                  {CONNECTIONS.map((c) => {
                    const st = statusView(c);
                    const active = provider === c.provider;
                    return (
                      <div
                        key={c.id}
                        className={`rounded-xl border p-3 flex flex-row items-center min-[520px]:flex-col min-[520px]:items-stretch gap-3 bg-[var(--color-surface-2)] transition-shadow ${
                          active
                            ? 'border-sky-400 shadow-[0_0_0_1px_rgba(56,189,248,0.35),0_0_24px_-6px_rgba(56,189,248,0.45)]'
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
                              <span className={`${st.cls} font-semibold whitespace-nowrap`}>{st.text}</span>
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
                              ? 'border-sky-400 bg-sky-500/10 text-sky-300'
                              : 'border-[var(--color-border)] text-sky-300 hover:border-sky-400/60 hover:bg-sky-500/5'
                          }`}
                        >
                          {active ? 'ตั้งค่า' : 'เชื่อมต่อ'}
                        </button>
                      </div>
                    );
                  })}
                </div>

                {editingDef && (
                  <div ref={editorRef} className="scroll-mb-4 rounded-xl border border-sky-400/60 bg-[var(--color-surface-2)] p-4 sm:p-5 space-y-4 shadow-[0_0_28px_-10px_rgba(56,189,248,0.5)]">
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
                      <div>
                        {editingDef.needsKey ? (
                          <div className="relative">
                            <input
                              id="conn-key"
                              readOnly
                              value={
                                connState.gemini === 'ok'
                                  ? showKey
                                    ? 'เก็บไว้บนเซิร์ฟเวอร์ ไม่ส่งมาที่เครื่องนี้'
                                    : '••••••••••••••••••••••••'
                                  : 'ยังไม่ได้ตั้งคีย์บนเซิร์ฟเวอร์'
                              }
                              className={`${fieldCls} pr-10 text-[var(--color-text-secondary)]`}
                            />
                            <button
                              type="button"
                              onClick={() => setShowKey((v) => !v)}
                              aria-label="ดูสถานะคีย์"
                              className="absolute right-1 top-1 w-8 h-8 flex items-center justify-center rounded-md text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] cursor-pointer"
                            >
                              {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                            </button>
                          </div>
                        ) : (
                          <input id="conn-key" readOnly value="ไม่ต้องใช้คีย์" className={`${fieldCls} text-[var(--color-text-secondary)]`} />
                        )}
                        {editingDef.needsKey && (
                          <p className="text-[11px] text-[var(--color-text-secondary)] mt-1.5 leading-relaxed">
                            เพื่อความปลอดภัย คีย์ตั้งที่ไฟล์ <span className="font-mono">.env</span> ของเซิร์ฟเวอร์ (
                            <span className="font-mono">GEMINI_API_KEY</span>) แก้จากหน้านี้ไม่ได้
                          </p>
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

                    {editingDef.provider === 'public' && (
                      <p className="text-[11px] text-[var(--color-text-secondary)] leading-relaxed">
                        Pollinations และ DuckDuckGo ทำงานเป็นชุดสำรองเดียวกัน ระบบจะลองทีละเจ้าแล้วข้ามตัวที่ไม่ตอบให้เอง ชุดนี้วิเคราะห์รูปและถอดเสียงไม่ได้
                      </p>
                    )}

                    {connNote[editingDef.id] && connState[editingDef.id] !== 'checking' && connState[editingDef.id] !== 'unknown' && (
                      <div
                        role="status"
                        className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-[12px] leading-relaxed ${
                          connState[editingDef.id] === 'ok'
                            ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                            : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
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
                        className="h-10 px-5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-[13px] font-bold flex items-center justify-center gap-2 cursor-pointer"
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
                  ? 'bg-[var(--color-accent)] text-white border-[var(--color-accent)] shadow-lg shadow-red-900/20'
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

            <div className="grid grid-cols-3 gap-2 pt-1">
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
                    ? 'bg-sky-500/20 border-sky-500 text-sky-300 shadow-md ring-1 ring-sky-500/40'
                    : 'bg-[var(--color-surface-3)] border-[var(--color-border)] text-slate-300 hover:border-sky-500/40'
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

            <div className="text-[10px] text-slate-400 leading-relaxed bg-[var(--color-surface-3)]/60 p-2.5 rounded-lg border border-[var(--color-border)] space-y-1">
              <div>
                <strong>ระบบเสียงสตรีมมิ่งตอบกลับไว (Zero-Delay Streaming TTS):</strong>
              </div>
              <p className="text-slate-400">
                ระบบจะอ่านออกเสียงประโยคแรกทันทีที่ AI คิดคำตอบเสร็จ โดยไม่ต้องรอให้สร้างเนื้อหาจนจบ แก้ปัญหาเสียงดีเลย์ได้อย่างมีประสิทธิภาพ
              </p>
            </div>
          </div>

              </div>
            )}

            {tab === 'display' && (
              <div className="space-y-4">
                <h2 className="text-xl sm:text-2xl font-bold tracking-tight">หน้าจอ</h2>
          {/* Night Shift Mode Toggle */}
          <div className="bg-[var(--color-surface-2)] border border-[var(--color-border)] rounded-xl p-3.5 flex items-center justify-between transition-all hover:border-[var(--color-border-hover)]">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-[var(--color-accent)]/10 text-[var(--color-accent)] border border-[var(--color-accent)]/20">
                <Moon className="w-4 h-4" />
              </div>
              <div>
                <span className="font-black text-[var(--color-text-primary)] uppercase text-[11px] block">Night Shift</span>
                <span className="text-[10px] text-[var(--color-text-secondary)] font-bold opacity-60">ถนอมสายตาสำหรับงานซ่อมกะดึก</span>
              </div>
            </div>
            <button
              id="toggle-night-shift-btn"
              onClick={toggleNightShift}
              className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase transition-all flex items-center gap-1.5 cursor-pointer shrink-0 border ${
                nightShiftEnabled
                  ? 'bg-[var(--color-accent)] text-white border-[var(--color-accent)] shadow-lg shadow-red-900/20'
                  : 'bg-[var(--color-surface-3)] text-[var(--color-text-secondary)] border-[var(--color-border)] hover:bg-[var(--color-surface-4)]'
              }`}
            >
              {nightShiftEnabled ? 'ON' : 'OFF'}
            </button>
          </div>

          {/* High Contrast Mode Toggle (Outdoor Mode) */}
          <div className="bg-[var(--color-surface-2)] border border-[var(--color-border)] rounded-xl p-3.5 flex items-center justify-between transition-all hover:border-[var(--color-border-hover)]">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-[var(--color-accent)]/10 text-[var(--color-accent)] border border-[var(--color-accent)]/20">
                <Sun className="w-4 h-4" />
              </div>
              <div>
                <span className="font-black text-[var(--color-text-primary)] uppercase text-[11px] block">High Contrast</span>
                <span className="text-[10px] text-[var(--color-text-secondary)] font-bold opacity-60">สำหรับใช้งานกลางแดดจัด</span>
              </div>
            </div>
            <button
              id="toggle-high-contrast-btn"
              onClick={toggleHighContrast}
              className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase transition-all flex items-center gap-1.5 cursor-pointer shrink-0 border ${
                highContrastEnabled
                  ? 'bg-white text-black border-white shadow-lg shadow-white/10'
                  : 'bg-[var(--color-surface-3)] text-[var(--color-text-secondary)] border-[var(--color-border)] hover:bg-[var(--color-surface-4)]'
              }`}
            >
              {highContrastEnabled ? 'ON' : 'OFF'}
            </button>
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
                    ? 'bg-amber-600 text-white border-amber-600 shadow-lg shadow-amber-900/20'
                    : 'bg-[var(--color-surface-3)] text-[var(--color-text-secondary)] border-[var(--color-border)] hover:bg-[var(--color-surface-4)]'
                }`}
              >
                {!isOnline ? 'OFFLINE' : 'ONLINE'}
              </button>
            </div>
          )}

              </div>
            )}

            {tab === 'shop' && (
              <div className="space-y-4">
                <h2 className="text-xl sm:text-2xl font-bold tracking-tight">ข้อมูลร้าน</h2>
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

              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
