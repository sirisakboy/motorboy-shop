import { apiUrl } from '../lib/apiUrl';
import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  Mic,
  Square,
  Trash2,
  Send,
  Pencil,
  Check,
  Plus,
  Play,
  NotebookPen,
  Loader2,
} from 'lucide-react';
import {
  startVoiceNoteRecording,
  transcribeVoiceNote,
  stripStopPhrase,
  suggestCategory,
  loadNotes,
  saveNotes,
  NOTE_CATEGORY_LABEL,
  type VoiceNote,
  type NoteCategory,
  type RecordingController,
} from '../services/voiceNoteService';

interface NotebookModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** เปิดมาแล้วอัดเลย (เมื่อสั่ง "จดงาน" ด้วยเสียง/ปุ่มลัด) */
  autoRecord?: boolean;
  /** ป้ายเคสปัจจุบัน เช่น "Wave110i • คุณสมชาย" */
  caseLabel?: string;
  onSendToChat: (prompt: string) => void;
  /** ส่งชื่ออะไหล่จากโน้ตลงเคสงานซ่อม */
  onAddPartToJob?: (name: string) => void;
}

const CATEGORIES: NoteCategory[] = ['general', 'broken-tool', 'need-tool', 'parts'];

function formatElapsed(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export const NotebookModal: React.FC<NotebookModalProps> = ({
  isOpen,
  onClose,
  autoRecord = false,
  caseLabel = '',
  onSendToChat,
  onAddPartToJob,
}) => {
  const [notes, setNotes] = useState<VoiceNote[]>(() => loadNotes());
  const [isRecording, setIsRecording] = useState(false);
  const [isStartingRecording, setIsStartingRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [recError, setRecError] = useState<string | null>(null);
  const [manualText, setManualText] = useState('');
  const [manualCategory, setManualCategory] = useState<NoteCategory>('general');
  const [filter, setFilter] = useState<'all' | NoteCategory>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [providerStatus, setProviderStatus] = useState<string>('กำลังตรวจสถานะการถอดเสียง…');
  const [transcriptionAvailable, setTranscriptionAvailable] = useState(false);
  const [checkingTranscription, setCheckingTranscription] = useState(false);

  const controllerRef = useRef<RecordingController | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const autoStartedRef = useRef(false);
  const startPendingRef = useRef(false);
  const isOpenRef = useRef(isOpen);
  isOpenRef.current = isOpen;

  useEffect(() => {
    saveNotes(notes);
  }, [notes]);

  // เปิดสมุด -> เช็ค Workers AI Whisper; Express/local server ไม่มี binding นี้และใช้การพิมพ์แทน
  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    setCheckingTranscription(true);
    fetch(apiUrl('/api/voice-note/status'))
      .then((r) => r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`)))
      .then((s) => {
        if (!active) return;
        const ready = s?.workersAiReady === true;
        setTranscriptionAvailable(ready);
        setProviderStatus(ready
          ? `Workers AI Whisper พร้อม · ไฟล์ไม่เกิน ${Number(s.maxRawBytes || 300000).toLocaleString()} ไบต์`
          : s?.note || 'Cloudflare Workers AI Whisper ไม่พร้อม · พิมพ์โน้ตเองได้');
      })
      .catch(() => {
        if (!active) return;
        setTranscriptionAvailable(false);
        setProviderStatus('ตรวจสถานะการถอดเสียงไม่ได้ · พิมพ์โน้ตเองได้');
      })
      .finally(() => { if (active) setCheckingTranscription(false); });
    return () => { active = false; };
  }, [isOpen]);

  // ปิดหน้าต่างกลางคัน -> ยกเลิกการอัด (ไม่บันทึกขยะ)
  useEffect(() => {
    if (!isOpen && controllerRef.current) {      try {
        controllerRef.current.cancel();
      } catch {
        // ignore
      }
      controllerRef.current = null;
      setIsRecording(false);
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    }
    if (isOpen && !autoRecord) autoStartedRef.current = false;
    if (!isOpen) autoStartedRef.current = false;
  }, [isOpen, autoRecord]);

  const stopTimer = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  const addNote = (text: string, source: VoiceNote['source'], audioUrl?: string) => {
    const clean = source === 'voice-browser' ? stripStopPhrase(text) : text;
    if (!clean.trim()) return;
    const note: VoiceNote = {
      id: `note-${Date.now()}`,
      text: clean.trim(),
      category: suggestCategory(clean),
      caseLabel: caseLabel || undefined,
      createdAt: new Date().toISOString(),
      source,
      audioUrl,
    };
    setNotes((prev) => [note, ...prev]);
  };

  const finishRecording = async () => {
    const controller = controllerRef.current;
    controllerRef.current = null;
    stopTimer();
    setIsRecording(false);
    if (!controller) return;

    setIsTranscribing(true);
    setRecError(null);
    try {
      const { blob, mimeType } = await controller.stop();
      if (!blob.size) throw new Error('ไม่พบเสียงที่บันทึก — ลองพูดใกล้ไมค์แล้วบันทึกใหม่');
      const audioUrl = URL.createObjectURL(blob);
      try {
        const { text } = await transcribeVoiceNote(blob, mimeType);
        addNote(text, 'voice-server', audioUrl);
      } catch (err: any) {
        URL.revokeObjectURL(audioUrl);
        setRecError(err?.message || 'เซิร์ฟเวอร์ถอดเสียงไม่ได้ — ลองใหม่หรือพิมพ์โน้ตเองได้');
      }
    } catch (err: any) {
      setRecError(err?.message || 'อัดเสียงไม่สำเร็จ ลองใหม่นะจ๊ะ');
    } finally {
      setIsTranscribing(false);
    }
  };

  const startRecording = async () => {
    if (isRecording || isStartingRecording || isTranscribing || startPendingRef.current) return;
    if (checkingTranscription || !transcriptionAvailable) {
      setRecError(checkingTranscription ? 'กำลังตรวจสถานะการถอดเสียง — ลองอีกครั้งเมื่อพร้อม' : (providerStatus || 'ถอดเสียงไม่พร้อม — พิมพ์โน้ตเองได้'));
      return;
    }
    startPendingRef.current = true;
    setIsStartingRecording(true);
    setRecError(null);
    setElapsed(0);
    try {
      const controller = await startVoiceNoteRecording();
      // If the permission prompt resolves after the modal was closed, do not leave the mic recording.
      if (!isOpenRef.current) {
        controller.cancel();
        return;
      }
      controllerRef.current = controller;
      setIsRecording(true);
      timerRef.current = setInterval(() => setElapsed((e) => e + 1), 1000);
    } catch (err: any) {
      setRecError(err?.message || 'เปิดไมค์ไม่ได้ ตรวจสิทธิ์ไมโครโฟนจ้า');
    } finally {
      startPendingRef.current = false;
      setIsStartingRecording(false);
    }
  };

  // สั่ง "จดงาน" มา -> เปิดปุ๊บอัดปั๊บ (รอบเดียวต่อการเปิด)
  useEffect(() => {
    if (isOpen && autoRecord && transcriptionAvailable && !checkingTranscription && !autoStartedRef.current && !isRecording && !isTranscribing) {
      autoStartedRef.current = true;
      void startRecording();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, autoRecord, transcriptionAvailable, checkingTranscription]);

  const handleAddManual = () => {
    if (!manualText.trim()) return;
    const note: VoiceNote = {
      id: `note-${Date.now()}`,
      text: manualText.trim(),
      category: manualCategory,
      caseLabel: caseLabel || undefined,
      createdAt: new Date().toISOString(),
      source: 'typed',
    };
    setNotes((prev) => [note, ...prev]);
    setManualText('');
  };

  const handleSaveEdit = (id: string) => {
    if (!editingText.trim()) return;
    setNotes((prev) => prev.map((n) => (n.id === id ? { ...n, text: editingText.trim() } : n)));
    setEditingId(null);
    setEditingText('');
  };

  const filtered = filter === 'all' ? notes : notes.filter((n) => n.category === filter);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/80 backdrop-blur-xs">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-xl max-h-[92dvh] min-h-0 flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="p-3.5 border-b border-slate-800 flex items-center justify-between gap-2 bg-slate-950/80 shrink-0">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <div className="p-2 rounded-xl bg-amber-500/10 text-amber-400 border border-amber-500/20 shrink-0">
              <NotebookPen className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="font-bold text-sm text-white break-words">สมุดโน้ตช่าง {caseLabel ? <span className="text-amber-300">• {caseLabel}</span> : null}</h3>
              {providerStatus && (
                <p role="status" className={`text-xs break-words ${transcriptionAvailable ? 'text-emerald-300' : 'text-amber-300'}`}>
                  {providerStatus}
                </p>
              )}
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Record bar — ปุ่มเดียว toggle ไม่ต้องกดค้าง */}
        <div className="p-3.5 border-b border-slate-800 bg-slate-950/60 space-y-2">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={isRecording ? () => void finishRecording() : () => void startRecording()}
              disabled={isStartingRecording || isTranscribing || checkingTranscription || !transcriptionAvailable}
              className={`w-16 h-16 rounded-full border-4 flex items-center justify-center transition shadow-xl cursor-pointer shrink-0 disabled:opacity-50 ${
                isRecording
                  ? 'bg-red-500/20 border-red-400 text-red-300 animate-pulse ring-8 ring-red-500/10'
                  : 'bg-slate-800 border-slate-700 text-slate-200 hover:border-red-500/60 hover:text-white'
              }`}
              title={isRecording ? 'สิ้นสุดการบันทึก' : 'เริ่มจดงานด้วยเสียง'}
            >
              {isRecording ? <Square className="w-7 h-7" /> : isStartingRecording ? <Loader2 className="w-7 h-7 animate-spin" /> : <Mic className="w-7 h-7" />}
            </button>
            <div className="flex-1 min-w-0">
              {isRecording ? (
                <>
                  <div className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-red-400 animate-pulse" />
                    <span className="text-sm font-bold text-white font-mono">{formatElapsed(elapsed)}</span>
                    <span className="text-xs text-slate-300">กำลังบันทึก · แตะเพื่อหยุด</span>
                  </div>
                </>
              ) : isStartingRecording ? (
                <div className="flex items-center gap-2 text-xs text-sky-300">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>กำลังขอใช้ไมโครโฟน...</span>
                </div>
              ) : isTranscribing ? (
                <div className="flex items-center gap-2 text-xs text-sky-300">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>กำลังถอดเสียงเป็นข้อความ...</span>
                </div>
              ) : (
                <>
                  <div className="text-sm font-bold text-white">แตะไมค์เพื่อเริ่มหรือหยุด (ไม่ต้องกดค้าง)</div>
                </>
              )}
            </div>
          </div>
          <p className="text-[11px] text-slate-400">แตะปุ่มเพื่อหยุดได้เลย · ระบบถอดเสียงหลังอัดเสร็จ</p>
          {recError && <div role="alert" className="text-sm font-medium text-amber-100 bg-amber-950/60 border-2 border-amber-500/50 rounded-lg px-3 py-2 leading-relaxed">{recError}</div>}

          {/* พิมพ์เอง */}
          <div className="flex flex-wrap gap-1.5">
            <input
              type="text"
              value={manualText}
              onChange={(e) => setManualText(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleAddManual()}
              placeholder="หรือพิมพ์จดเอง..."
              className="w-full min-w-0 sm:flex-1 sm:w-auto bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-500"
            />
            <select
              value={manualCategory}
              onChange={(e) => setManualCategory(e.target.value as NoteCategory)}
              aria-label="หมวดหมู่โน้ต"
              className="min-w-0 flex-1 sm:flex-none bg-slate-900 border border-slate-700 rounded-lg px-1.5 py-1.5 text-xs text-slate-200 focus:outline-none"
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>{NOTE_CATEGORY_LABEL[c]}</option>
              ))}
            </select>
            <button type="button" onClick={handleAddManual} className="px-3 py-1.5 bg-amber-600 hover:bg-amber-500 text-white rounded-lg text-xs font-bold transition cursor-pointer">
              <Plus className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Filter */}
        <div className="px-3.5 pt-2.5 flex items-center gap-1.5 overflow-x-auto custom-scrollbar">
          {(['all', ...CATEGORIES] as const).map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setFilter(c)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap transition cursor-pointer ${
                filter === c ? 'bg-amber-600 text-white' : 'bg-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              {c === 'all' ? `ทั้งหมด (${notes.length})` : NOTE_CATEGORY_LABEL[c]}
            </button>
          ))}
        </div>

        {/* Notes list */}
        <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar p-3.5 space-y-2">
          {filtered.length === 0 ? (
            <div className="text-center py-8 text-slate-500 text-xs">
              {notes.length === 0 ? 'ยังไม่มีโน้ต' : 'ไม่มีโน้ตในหมวดนี้'}
            </div>
          ) : (
            filtered.map((note) => (
              <div key={note.id} className="p-2.5 rounded-xl bg-slate-950/70 border border-slate-800 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <button
                      type="button"
                      onClick={() => setNotes((prev) => prev.map((n) => (n.id === note.id ? { ...n, category: CATEGORIES[(CATEGORIES.indexOf(n.category) + 1) % CATEGORIES.length] } : n)))}
                      className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-800 text-amber-300 border border-slate-700 hover:border-amber-500/50 transition cursor-pointer shrink-0"
                      title="แตะเพื่อเปลี่ยนหมวด"
                    >
                      {NOTE_CATEGORY_LABEL[note.category]}
                    </button>
                    {note.caseLabel && <span className="text-[10px] text-slate-500 truncate">{note.caseLabel}</span>}
                  </div>
                  <span className="text-[10px] text-slate-500 font-mono shrink-0">
                    {new Date(note.createdAt).toLocaleString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>

                {editingId === note.id ? (
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={editingText}
                      onChange={(e) => setEditingText(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && handleSaveEdit(note.id)}
                      className="flex-1 bg-slate-900 border border-amber-500 rounded-lg px-2 py-1 text-xs text-white focus:outline-none"
                      autoFocus
                    />
                    <button type="button" onClick={() => handleSaveEdit(note.id)} className="p-1.5 bg-emerald-600 rounded-lg text-white cursor-pointer">
                      <Check className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <p className="text-xs text-slate-200 leading-relaxed">{note.text}</p>
                )}

                <div className="flex items-center gap-1.5 pt-0.5">
                  {note.audioUrl && (
                    <button
                      type="button"
                      onClick={() => new Audio(note.audioUrl).play().catch(() => undefined)}
                      className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-sky-300 transition cursor-pointer"
                      title="ฟังเสียงต้นฉบับ"
                    >
                      <Play className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => { setEditingId(note.id); setEditingText(note.text); }}
                    className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 transition cursor-pointer"
                    title="แก้ไขข้อความ"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const promptText =
                        note.category === 'parts'
                          ? `ช่างจดบันทึกรายการอะไหล่ไว้ว่า: "${note.text}"${caseLabel ? ` (เคส: ${caseLabel})` : ''}\n\nช่วยจัดการข้อมูลอะไหล่นี้อย่างเป็นระบบ:\n1) รหัสพาร์ท OEM แท้ศูนย์ และเบอร์เทียบชั้นนำในไทย\n2) ราคาประเมินมาตรฐาน (ราคาทุนส่ง vs ราคาขายหน้าร้าน)\n3) รุ่นรถที่สามารถใช้ร่วมกันได้ (Cross-compatibility)\n4) หากต้องการสั่งซื้อหรือเติมสต็อก แนบ action card \`\`\`garage_action สำหรับ update_stock หรือ open_tool: 'parts_diagram' ให้ด้วยครับ`
                          : note.category === 'broken-tool'
                          ? `ช่างบันทึกแจ้งเครื่องมือชำรุดในอู่: "${note.text}"\n\nช่วยวิเคราะห์และให้แนวทางแก้ไข:\n1) วิธีซ่อมแซม บำรุงรักษา หรือฟื้นฟูเบื้องต้นให้ใช้งานต่อได้\n2) สาเหตุที่ทำให้เครื่องมือพังและวิธีป้องกัน\n3) แนะนำยี่ห้อและสเปกเครื่องมือทดแทนเกรดช่างซ่อมมืออาชีพที่ทนทานและคุ้มค่า\n4) แนบ action card \`\`\`garage_action (open_tool: 'tool_maintenance') ให้ด้วยครับ`
                          : note.category === 'need-tool'
                          ? `ช่างบันทึกความต้องการเครื่องมือเพิ่มสำหรับงานอู่: "${note.text}"\n\nช่วยวางแผนจัดซื้อเครื่องมืออย่างมีประสิทธิภาพ:\n1) สเปก ขนาดเบอร์ และคุณสมบัติที่จำเป็นสำหรับงานซ่อมมอเตอร์ไซค์\n2) เปรียบเทียบยี่ห้อและเกรดใช้งาน (เกรดทั่วไป vs เกรดงานหนักมืออาชีพ)\n3) ช่วงราคามาตรฐานและแหล่งจัดซื้อที่คุ้มค่าสูงสุดสำหรับอู่ซ่อม`
                          : `ช่างจดบันทึกหน้างานไว้ว่า: "${note.text}"${caseLabel ? ` (เคส: ${caseLabel})` : ''}\n\nช่วยวิเคราะห์งานซ่อมนี้ในฐานะผู้ช่วยช่างระดับสูง:\n1) วิเคราะห์อาการเสียและจุดที่ต้องตรวจเช็คเป็นพิเศษ\n2) ลำดับขั้นตอนการปฏิบัติงานและเทคนิคการถอดประกอบ\n3) สเปกสำคัญที่เกี่ยวข้อง (เช่น ค่าแรงขันน็อต หรือระยะห่างวาล์ว)\n4) แนบ action card \`\`\`garage_action สำหรับ create_job หรือเครื่องมือที่เกี่ยวข้องมาให้กดยืนยันได้ทันทีครับ`;
                      onSendToChat(promptText);
                      onClose();
                    }}
                    className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-emerald-300 transition cursor-pointer"
                    title="ส่งเข้าแชทให้ AI วิเคราะห์อย่างละเอียด"
                  >
                    <Send className="w-3.5 h-3.5" />
                  </button>
                  {note.category === 'parts' && onAddPartToJob && (
                    <button
                      type="button"
                      onClick={() => onAddPartToJob(note.text)}
                      className="px-2 py-1.5 rounded-lg bg-sky-600/20 hover:bg-sky-600/30 text-sky-300 border border-sky-500/30 text-[11px] font-bold transition cursor-pointer"
                      title="ส่งชื่อนี้ลงรายการอะไหล่ในเคส"
                    >
                      + ลงเคส
                    </button>
                  )}
                  <span className="flex-1" />
                  <span className="text-[9px] text-slate-600 font-mono">
                    {note.source === 'voice-server' ? '🎙️ AI' : note.source === 'voice-browser' ? '🎙️ เครื่อง' : '⌨️'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setNotes((prev) => prev.filter((n) => n.id !== note.id))}
                    className="p-1.5 rounded-lg bg-slate-800 hover:bg-red-950/60 text-slate-500 hover:text-red-400 transition cursor-pointer"
                    title="ลบโน้ต"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
