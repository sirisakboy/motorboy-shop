import React, { useState, useEffect } from 'react';
import { Settings, X, Key, Volume2, ShieldCheck, Phone, MapPin, Moon, WifiOff, Sun, Cpu, CheckCircle2, AlertTriangle, RefreshCw, Languages, Zap } from 'lucide-react';
import { useTheme } from '../contexts/ThemeContext';
import { AIConfig, AIProvider, DialectMode } from '../types';
import { aiService } from '../services/aiService';
import { speechService } from '../services/speechService';
import { MOTORBOY_LOGO } from '../assets/logo';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  apiKey: string;
  onSaveApiKey: (key: string) => void;
  ttsEnabled: boolean;
  onToggleTTS: () => void;
  isOnline?: boolean;
  onToggleOnline?: () => void;
  aiConfig?: AIConfig;
  onSaveAIConfig?: (config: AIConfig) => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  apiKey,
  onSaveApiKey,
  ttsEnabled,
  onToggleTTS,
  isOnline = true,
  onToggleOnline,
  aiConfig = {
    provider: 'gemini',
    poolsideApiKey: '',
    dialect: 'auto',
  },
  onSaveAIConfig,
}) => {
  const { nightShiftEnabled, toggleNightShift, highContrastEnabled, toggleHighContrast } = useTheme();
  const [inputKey, setInputKey] = useState(apiKey);
  const [provider, setProvider] = useState<AIProvider>(aiConfig.provider || 'gemini');
  const [poolsideApiKey, setPoolsideApiKey] = useState(aiConfig.poolsideApiKey || '');
  const [selectedDialect, setSelectedDialect] = useState<DialectMode>(aiConfig.dialect || speechService.getDialect());
  const [savedSuccess, setSavedSuccess] = useState(false);

  useEffect(() => {
    setInputKey(apiKey);
    if (aiConfig) {
      setProvider(aiConfig.provider || 'gemini');
      setPoolsideApiKey(aiConfig.poolsideApiKey || '');
      setSelectedDialect(aiConfig.dialect || speechService.getDialect());
    }
  }, [apiKey, aiConfig, isOpen]);

  if (!isOpen) return null;

  const handleSetDialect = (d: DialectMode) => {
    setSelectedDialect(d);
    speechService.setDialect(d);
    if (onSaveAIConfig) {
      onSaveAIConfig({
        ...aiConfig,
        provider,
        poolsideApiKey,
        geminiApiKey: inputKey,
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

  const handleSave = () => {
    onSaveApiKey(inputKey);
    speechService.setDialect(selectedDialect);
    if (onSaveAIConfig) {
      onSaveAIConfig({
        provider,
        poolsideApiKey,
        geminiApiKey: inputKey,
        dialect: selectedDialect,
      });
    }
    setSavedSuccess(true);
    setTimeout(() => setSavedSuccess(false), 3000);
  };

  return (
    <div id="settings-modal" className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-black/60 backdrop-blur-xs animate-fadeIn">
      <div className="bg-[var(--color-bg)] border border-[var(--color-border)] rounded-[var(--radius-2xl)] w-full max-w-lg flex flex-col max-h-[90vh] shadow-2xl text-[var(--color-text-primary)] overflow-hidden glass accent-glow">
        
        {/* Header */}
        <div className="bg-[var(--color-surface)]/50 p-5 border-b border-[var(--color-border)] flex items-center justify-between shrink-0 glass">
          <div className="flex items-center gap-2.5">
            <Settings className="w-5 h-5 text-[var(--color-accent)]" />
            <h2 className="font-black text-base text-[var(--color-text-primary)] uppercase tracking-wide">Workshop Settings</h2>
          </div>
          <button
            id="close-settings-modal-btn"
            onClick={onClose}
            className="p-2 text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] rounded-xl hover:bg-[var(--color-surface-3)] transition-all cursor-pointer border border-transparent hover:border-[var(--color-border)]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 sm:space-y-5 text-xs custom-scrollbar">
          
          {/* AI Engine & Provider Switcher */}
          <div className="bg-[var(--color-surface-2)] border border-[var(--color-border)] rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-black text-[var(--color-text-primary)] uppercase text-[11px] tracking-wide flex items-center gap-2">
                <Cpu className="w-4 h-4 text-[var(--color-accent)]" /> AI Engine Selection (เครื่องยนต์ประมวลผล)
              </span>
              <span className="text-[10px] font-mono font-bold text-amber-400">
                {provider === 'poolside' ? '🚀 Poolside AI' : provider === 'public' ? '🌐 Public AI (ฟรี)' : '✨ Gemini Pro Cloud'}
              </span>
            </div>

            {/* Provider Tabs */}
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setProvider('gemini')}
                className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
                  provider === 'gemini'
                    ? 'bg-[var(--color-accent)]/15 border-[var(--color-accent)] text-[var(--color-text-primary)] ring-1 ring-[var(--color-accent)]'
                    : 'bg-[var(--color-surface-3)] border-[var(--color-border)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-4)]'
                }`}
              >
                <div className="font-bold text-xs">✨ Google Gemini Cloud</div>
                <div className="text-[10px] opacity-70 mt-0.5">คลาวด์ความเร็วสูง + ภาพ AI Vision</div>
              </button>

              <button
                type="button"
                onClick={() => setProvider('poolside')}
                className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
                  provider === 'poolside'
                    ? 'bg-amber-500/15 border-amber-500 text-[var(--color-text-primary)] ring-1 ring-amber-500'
                    : 'bg-[var(--color-surface-3)] border-[var(--color-border)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-4)]'
                }`}
              >
                <div className="font-bold text-xs text-amber-400">🚀 Poolside AI</div>
                <div className="text-[10px] opacity-70 mt-0.5">AI หลักคู่ Gemini (Laguna)</div>
              </button>

              <button
                type="button"
                onClick={() => setProvider('public')}
                className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
                  provider === 'public'
                    ? 'bg-emerald-500/15 border-emerald-500 text-[var(--color-text-primary)] ring-1 ring-emerald-500'
                    : 'bg-[var(--color-surface-3)] border-[var(--color-border)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-4)]'
                }`}
              >
                <div className="font-bold text-xs text-emerald-400">🌐 Public AI</div>
                <div className="text-[10px] opacity-70 mt-0.5">ฟรี ไม่ใช้คีย์ สำรองยามตัวหลักล่ม</div>
              </button>
            </div>

            {/* Poolside Details Configuration */}
            {provider === 'poolside' && (
              <div className="space-y-2 pt-2 border-t border-[var(--color-border)] animate-fadeIn">
                <div>
                  <label className="text-[10px] font-bold text-slate-400 block mb-1">
                    Poolside API Key:
                  </label>
                  <input
                    type="password"
                    value={poolsideApiKey}
                    onChange={(e) => setPoolsideApiKey(e.target.value)}
                    placeholder="Enter your API Key"
                    className="w-full bg-[var(--color-bg)] border border-[var(--color-border)] rounded-xl px-3 py-2 text-xs font-mono text-slate-200 outline-none focus:border-[var(--color-accent)]"
                  />
                </div>
              </div>
            )}
          </div>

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
                  <span className="font-black text-[var(--color-text-primary)] uppercase text-[11px] block">Offline Simulator</span>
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

          {/* Voice & Speech Setting */}
          <div className="bg-[var(--color-surface-2)] border border-[var(--color-border)] rounded-xl p-3.5 flex items-center justify-between transition-all hover:border-[var(--color-border-hover)]">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-[var(--color-accent)]/10 text-[var(--color-accent)] border border-[var(--color-accent)]/20">
                <Volume2 className="w-4 h-4" />
              </div>
              <div>
                <span className="font-black text-[var(--color-text-primary)] uppercase text-[11px] block">Voice Response (TTS)</span>
                <span className="text-[10px] text-[var(--color-text-secondary)] font-bold opacity-60">อ่านคำตอบเสียงช่างน้องซิ่งให้อัตโนมัติ</span>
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
                <div className="text-xs font-black">🌾 ภาษาอีสาน</div>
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
                <div className="text-xs font-black">🇹🇭 ภาษาไทยกลาง</div>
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
                <div className="text-xs font-black">🔄 อัตโนมัติ</div>
                <div className="text-[10px] text-slate-400 mt-0.5">ตามภาษาที่คุย</div>
              </button>
            </div>

            <div className="text-[10px] text-slate-400 leading-relaxed bg-[var(--color-surface-3)]/60 p-2.5 rounded-lg border border-[var(--color-border)] space-y-1">
              <div>
                ⚡ <strong>ระบบเสียงสตรีมมิ่งตอบกลับด่วน (Zero-Delay Streaming TTS):</strong>
              </div>
              <p className="text-slate-400">
                ระบบจะอ่านออกเสียงประโยคแรกทันทีที่ AI คิดคำตอบเสร็จ โดยไม่ต้องรอให้สร้างเนื้อหาจนจบ แก้ปัญหาเสียงดีเลย์ได้อย่างมีประสิทธิภาพ
              </p>
            </div>
          </div>

          {/* Custom API Key for Gemini */}
          <div className="bg-[var(--color-surface-2)] border border-[var(--color-border)] rounded-xl p-4 space-y-3">
            <span className="font-black text-[var(--color-text-primary)] uppercase text-[11px] tracking-wide flex items-center gap-2">
              <Key className="w-4 h-4 text-[var(--color-accent)]" /> Gemini API Key
            </span>
            <p className="text-[10px] text-[var(--color-text-secondary)] font-bold opacity-70 leading-relaxed">
              สำหรับใช้งานโมเดล Gemini Cloud และ AI Vision ในโหมดสแตนด์อโลน:
            </p>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="password"
                placeholder="Gemini API Key..."
                value={inputKey}
                onChange={(e) => setInputKey(e.target.value)}
                className="flex-1 min-w-0 bg-[var(--color-bg)] border border-[var(--color-border)] focus:border-[var(--color-accent)] rounded-xl px-3.5 py-2.5 text-xs text-[var(--color-text-primary)] outline-none transition-all font-mono placeholder:opacity-30"
              />
              <button
                onClick={handleSave}
                className="w-full sm:w-auto px-4 py-2.5 bg-[var(--color-accent)] hover:opacity-90 text-white font-black text-[10px] uppercase tracking-wider rounded-xl transition-all shadow-md active:scale-95 shrink-0 cursor-pointer"
              >
                บันทึกการตั้งค่า
              </button>
            </div>
            {savedSuccess && (
              <span className="text-[var(--color-success)] text-[10px] font-black uppercase tracking-widest block animate-pulse">
                ✓ บันทึกการตั้งค่าเรียบร้อยแล้วจ้า!
              </span>
            )}
          </div>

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

        {/* Footer */}
        <div className="bg-[var(--color-surface)]/30 p-4 border-t border-[var(--color-border)] flex justify-end glass">
          <button
            onClick={onClose}
            className="w-full sm:w-auto px-8 py-3 bg-[var(--color-accent)] hover:opacity-90 text-white font-black text-[11px] uppercase tracking-[0.2em] rounded-xl transition-all shadow-lg shadow-red-950/20 cursor-pointer active:scale-95"
          >
            เรียบร้อย
          </button>
        </div>

      </div>
    </div>
  );
};
