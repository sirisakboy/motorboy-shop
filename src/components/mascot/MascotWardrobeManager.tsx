import React, { useMemo, useState } from 'react';
import { AlertTriangle, ArrowLeft, CalendarDays, LockKeyhole, RotateCw, ShieldCheck, Shuffle } from 'lucide-react';
import { RCMB_MASCOT_WARDROBE_ASSETS } from '../../assets/mascotWardrobe';
import {
  MASCOT_WARDROBE_CATALOG,
  chooseManualWardrobeLook,
  formatBangkokDate,
  getBangkokDateKey,
  getLocalWardrobeStorage,
  readWardrobeState,
  resolveDailyWardrobe,
  setDailyWardrobeRotation,
  type MascotWardrobeCategory,
  type MascotWardrobeId,
  type WardrobeResult,
} from '../../services/mascotWardrobe';

const CHECKERBOARD = {
  backgroundColor: '#11151d',
  backgroundImage: 'linear-gradient(45deg, #1b202b 25%, transparent 25%), linear-gradient(-45deg, #1b202b 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #1b202b 75%), linear-gradient(-45deg, transparent 75%, #1b202b 75%)',
  backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0',
  backgroundSize: '16px 16px',
} as const;

const REVIEW_LABEL = {
  candidate: 'ภาพร่าง',
  'needs-review': 'รอตรวจ',
} as const;

const MascotWardrobeManager: React.FC = () => {
  const storage = useMemo(() => getLocalWardrobeStorage(), []);
  const [snapshot, setSnapshot] = useState<WardrobeResult>(() => resolveDailyWardrobe(storage, getBangkokDateKey()));
  const [category, setCategory] = useState<'all' | MascotWardrobeCategory>('all');
  const [notice, setNotice] = useState('');
  const selected = MASCOT_WARDROBE_CATALOG.find((look) => look.id === snapshot.selectedLookId) ?? MASCOT_WARDROBE_CATALOG[0];
  const selectedVersionDailyCount = MASCOT_WARDROBE_CATALOG.filter((look) => look.category === 'daily' && look.mascotVersion === selected.mascotVersion).length;
  const canRotateSelectedVersion = selectedVersionDailyCount > 1;
  const isAuto = snapshot.state.dailyRotationEnabled && !snapshot.state.locked && !snapshot.state.manualLookId;
  const visibleLooks = category === 'all'
    ? MASCOT_WARDROBE_CATALOG
    : MASCOT_WARDROBE_CATALOG.filter((look) => look.category === category);

  const commit = (next: WardrobeResult, successText: string) => {
    setSnapshot(next);
    setNotice(next.message ?? successText);
  };

  const chooseLook = (id: MascotWardrobeId) => {
    const next = chooseManualWardrobeLook(storage, id);
    commit(next, next.persisted ? 'เลือกและล็อกลุคนี้ไว้ในเครื่องแล้ว' : 'เลือกไว้สำหรับ session นี้ แต่ browser storage ใช้งานไม่ได้');
  };

  const toggleRotation = () => {
    const next = setDailyWardrobeRotation(storage, !isAuto, getBangkokDateKey());
    commit(next, isAuto ? 'ล็อกลุคปัจจุบันไว้ ไม่สุ่มเปลี่ยน' : 'เปิดทดลองสุ่มลุควันปกติในเครื่องนี้แล้ว');
  };

  const refreshToday = () => {
    const next = resolveDailyWardrobe(storage, getBangkokDateKey());
    commit(next, 'ตรวจลุคของวันนี้จากข้อมูลในเครื่องแล้ว');
  };

  return (
    <main className="min-h-dvh bg-[#0b0e14] text-[#f1f0ea]">
      <div className="mx-auto max-w-7xl px-4 py-5 sm:px-6 sm:py-8">
        <header className="flex flex-col gap-4 border-b border-white/10 pb-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <a href="/" className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-amber-300">
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden /> กลับ MotorBoy Shop
            </a>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <h1 className="font-kanit-display text-2xl font-bold sm:text-3xl">RCMB · ชุดมาสคอต 10 ลุค</h1>
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/25 bg-emerald-400/10 px-2.5 py-1 font-mono text-[10px] font-bold tracking-wide text-emerald-300">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden /> LOCAL ONLY
              </span>
            </div>
            <p className="mt-1 max-w-3xl text-sm leading-relaxed text-slate-400">
              Lookbook สำหรับตรวจชุดเท่านั้น — ภาพถูก bundle ไว้ในแอป การเลือกและล็อกเก็บใน localStorage ของอุปกรณ์นี้ ไม่มีการเรียก AI, API, CDN หรือปฏิทินภายนอก; เปิดหน้าใน PWA ขณะออนไลน์อย่างน้อยหนึ่งครั้งเพื่อให้ service worker แคชภาพไว้ใช้ต่อแบบออฟไลน์
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-slate-300">
            <CalendarDays className="h-4 w-4 text-amber-300" aria-hidden />
            <span>วันนี้ · {formatBangkokDate()}</span>
          </div>
        </header>

        <section className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]" aria-label="ตัวอย่างชุดที่เลือก">
          <div className="overflow-hidden rounded-3xl border border-white/10 bg-[#11151d]">
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
              <div>
                <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-amber-300">Selected look · mascot {selected.mascotVersion}</div>
                <h2 className="mt-0.5 font-kanit-display text-lg font-semibold">{selected.label}</h2>
              </div>
              <span className={`rounded-full border px-2.5 py-1 text-[10px] font-semibold ${selected.review === 'needs-review' ? 'border-orange-300/30 bg-orange-300/10 text-orange-200' : 'border-slate-400/20 bg-white/5 text-slate-300'}`}>
                {REVIEW_LABEL[selected.review]}
              </span>
            </div>
            <div className="grid min-h-[390px] place-items-center p-4 sm:min-h-[460px]" style={CHECKERBOARD}>
              <img
                src={RCMB_MASCOT_WARDROBE_ASSETS[selected.id]}
                alt={`RCMB — ${selected.label}`}
                className="max-h-[430px] w-full object-contain drop-shadow-[0_12px_30px_rgba(0,0,0,0.55)]"
                draggable={false}
              />
            </div>
            <div className="space-y-2 border-t border-white/10 p-4">
              <p className="text-sm text-slate-300">{selected.description}</p>
              {'reviewNote' in selected && selected.reviewNote && (
                <p className="flex gap-2 rounded-xl border border-orange-300/20 bg-orange-300/[0.07] p-3 text-xs leading-relaxed text-orange-100">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> {selected.reviewNote}
                </p>
              )}
            </div>
          </div>

          <div className="space-y-4">
            <section className="rounded-3xl border border-white/10 bg-[#11151d] p-4 sm:p-5" aria-label="การควบคุมในเครื่อง">
              <div className="flex items-start gap-3">
                <div className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-emerald-300/10 text-emerald-300">
                  <LockKeyhole className="h-5 w-5" aria-hidden />
                </div>
                <div>
                  <h2 className="font-kanit-display text-lg font-semibold">ควบคุมจากเครื่องนี้</h2>
                  <p className="mt-0.5 text-xs leading-relaxed text-slate-400">
                    เลือกการ์ดด้านล่างเพื่อล็อกชุดเอง หรือทดลองสุ่มเฉพาะชุดที่ใช้ mascot version เดียวกันในเครื่องนี้ — ไม่มีการสุ่มข้าม version; ชุดวันสำคัญยังไม่ผูกกับวันจริง
                  </p>
                </div>
              </div>
              <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                <button
                  type="button"
                  onClick={toggleRotation}
                  aria-pressed={isAuto}
                  disabled={!isAuto && !canRotateSelectedVersion}
                  title={!canRotateSelectedVersion ? `Mascot ${selected.mascotVersion} มีลุควันปกติเพียงชุดเดียว` : undefined}
                  className={`inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-semibold transition ${isAuto ? 'border-amber-300/40 bg-amber-300/10 text-amber-100' : 'border-white/10 bg-white/[0.03] text-slate-200 hover:bg-white/[0.07]'} disabled:cursor-not-allowed disabled:opacity-40`}
                >
                  {isAuto ? <LockKeyhole className="h-4 w-4" aria-hidden /> : <Shuffle className="h-4 w-4" aria-hidden />}
                  {isAuto ? 'ล็อกลุคที่แสดงอยู่' : canRotateSelectedVersion ? 'ทดลองสุ่มในเวอร์ชันนี้' : 'มีลุคเดียว — ยังสุ่มไม่ได้'}
                </button>
                <button
                  type="button"
                  onClick={refreshToday}
                  disabled={!isAuto || !snapshot.storageAvailable}
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-white/10 px-3 py-2.5 text-sm text-slate-300 transition hover:bg-white/[0.07] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <RotateCw className="h-4 w-4" aria-hidden /> ตรวจวันนี้
                </button>
              </div>
              <div className="mt-3 flex flex-wrap gap-2 text-[11px]">
                <span className={`rounded-full px-2.5 py-1 ${snapshot.storageAvailable ? 'bg-emerald-300/10 text-emerald-200' : 'bg-orange-300/10 text-orange-200'}`}>
                  {snapshot.storageAvailable ? 'บันทึกในอุปกรณ์ได้' : 'พื้นที่บันทึกใช้ไม่ได้ — ไม่สุ่มอัตโนมัติ'}
                </span>
                <span className="rounded-full bg-white/[0.05] px-2.5 py-1 text-slate-400">
                  {isAuto ? `สุ่มใน mascot ${selected.mascotVersion} · วันที่ ${getBangkokDateKey()}` : `ล็อกไว้ · ${selected.id} · mascot ${selected.mascotVersion}`}
                </span>
              </div>
              {!canRotateSelectedVersion && selected.mascotVersion === 'v2' && (
                <p className="mt-3 rounded-xl border border-fuchsia-300/20 bg-fuchsia-300/[0.06] p-3 text-xs leading-relaxed text-fuchsia-100">
                  ลุค 02 เป็น candidate เดียวของ mascot v2 จึงล็อกอยู่กับภาพเวอร์ชันนี้และยังปิดการสุ่มไว้ก่อน; จะเพิ่มชุด v2 ทีละลุคหลัง review และไม่สลับกับ v1 อัตโนมัติ
                </p>
              )}
              {notice && <p className="mt-3 text-xs text-slate-400" role="status">{notice}</p>}
            </section>

            <section className="rounded-3xl border border-amber-300/15 bg-amber-300/[0.04] p-4 sm:p-5" aria-label="ขอบเขตการเปิดใช้">
              <h2 className="flex items-center gap-2 font-kanit-display text-base font-semibold text-amber-100">
                <AlertTriangle className="h-4 w-4" aria-hidden /> ยังไม่เปลี่ยนมาสคอตในหน้าใช้งานจริง
              </h2>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
                ทั้ง 10 ภาพเป็น candidate แบบท่ายืนเดียว ยังไม่มีชุดภาพครบ 6 pose ต่อ outfit จึงคงชุดและท่าเดิมของแอปไว้ก่อน การสุ่มบนหน้านี้เป็นเพียงการทดสอบ selector ออฟไลน์ ไม่ส่งผลต่อแชท งาน บิล หรือสต็อก
              </p>
              <p className="mt-2 text-xs leading-relaxed text-slate-400">
                08–10 เป็นชุดพิเศษที่เลือกดูเองเท่านั้น; วันที่ชุดไทย/เทศกาล/ไว้ทุกข์ยังไม่ถูกยืนยัน จึงไม่มีการเลือกจากปฏิทิน
              </p>
            </section>
          </div>
        </section>

        <section className="mt-7" aria-label="เลือกชุด">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="font-kanit-display text-xl font-semibold">Wardrobe catalog</h2>
              <p className="mt-0.5 text-xs text-slate-400">แตะเลือกเพื่อแสดงและล็อกลุคนี้ในเครื่อง — สถานะ “รอตรวจ” ยังห้ามนำไปใช้จริง</p>
            </div>
            <div className="flex flex-wrap gap-2" role="group" aria-label="กรองประเภทชุด">
              {([
                ['all', 'ทั้งหมด 10'],
                ['daily', 'วันปกติ 7'],
                ['special', 'วันสำคัญ 3'],
              ] as const).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setCategory(id)}
                  aria-pressed={category === id}
                  className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${category === id ? 'border-amber-300/40 bg-amber-300/10 text-amber-100' : 'border-white/10 text-slate-400 hover:text-slate-200'}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {visibleLooks.map((look, index) => {
              const active = look.id === snapshot.selectedLookId;
              return (
                <button
                  key={look.id}
                  type="button"
                  onClick={() => chooseLook(look.id)}
                  aria-pressed={active}
                  className={`group overflow-hidden rounded-2xl border text-left transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300 ${active ? 'border-amber-300/60 bg-amber-300/[0.08] shadow-[0_0_0_1px_rgba(252,211,77,0.12)]' : 'border-white/10 bg-[#11151d] hover:border-white/25 hover:bg-white/[0.04]'}`}
                >
                  <div className="relative grid h-48 place-items-center overflow-hidden p-2 sm:h-56" style={CHECKERBOARD}>
                    <img
                      src={RCMB_MASCOT_WARDROBE_ASSETS[look.id]}
                      alt=""
                      loading="eager"
                      className="h-full w-full object-contain transition-transform duration-300 group-hover:scale-[1.03]"
                      draggable={false}
                    />
                    <span className="absolute left-2 top-2 rounded-full border border-white/10 bg-black/70 px-2 py-1 font-mono text-[9px] text-white/80">{String(index + 1).padStart(2, '0')}</span>
                    <span className={`absolute right-2 top-2 rounded-full px-2 py-1 text-[9px] font-semibold ${look.review === 'needs-review' ? 'bg-orange-300/90 text-[#251508]' : 'bg-black/70 text-white/80'}`}>{REVIEW_LABEL[look.review]}</span>
                  </div>
                  <div className="space-y-1 p-3">
                    <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wide text-slate-500">
                      {active ? <LockKeyhole className="h-3 w-3 text-amber-300" aria-hidden /> : null}
                      {look.category === 'daily' ? 'ลุควันปกติ' : 'ลุคพิเศษ'} · mascot {look.mascotVersion}
                    </div>
                    <h3 className="min-h-10 font-kanit-display text-sm font-semibold leading-snug text-slate-100">{look.label}</h3>
                    {'reviewNote' in look && look.reviewNote && <p className="line-clamp-2 text-[10px] leading-relaxed text-orange-200/80">{look.reviewNote}</p>}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        <footer className="mt-8 border-t border-white/10 pt-4 text-[11px] leading-relaxed text-slate-500">
          RCMB Wardrobe v1 · ภาพ local bundle · selector localStorage · ไม่มี remote wardrobe config · ไม่มีการส่งข้อมูลร้านหรือวันที่ไป server
        </footer>
      </div>
    </main>
  );
};

export default MascotWardrobeManager;
