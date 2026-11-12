import React, { useEffect, useState } from 'react';
import { Timer, Volume2, VolumeX, Zap } from 'lucide-react';
import {
  TURBO_ROUND_MINUTES,
  countVisitToday,
  getTimerStart,
  isSoundOn,
  minutesLeft,
  restartTimer,
  setSoundOn,
} from '../../lib/turboSession';
import { playTurboSound } from '../../lib/turboSound';

/**
 * Party Hero — โซนบนสุด (สีจัดเต็มได้เฉพาะตรงนี้)
 * คำฉลอง 1 ประโยค (เสียง MC) + ป้ายสตรีคสนุก + Turbo Timer + ปุ่มเสียง
 * (ทางออก [ ปิดโหมดซิ่ง ] อยู่บนแถบหัวของทุกหน้า)
 * ทุกอย่าง "แค่บอกข้อมูล": ไม่นับวินาที ไม่เร่ง ไม่บังคับพัก ไม่ลงโทษ
 */
export const TurboHero: React.FC = () => {
  const [visits] = useState(countVisitToday);
  const [start, setStart] = useState(getTimerStart);
  const [left, setLeft] = useState(() => minutesLeft(start));
  const [sound, setSound] = useState(isSoundOn);

  // อัปเดตเป็นนาที (ข้อความนิ่ง ไม่เดินวินาที)
  useEffect(() => {
    setLeft(minutesLeft(start));
    const t = setInterval(() => setLeft(minutesLeft(start)), 30000);
    return () => clearInterval(t);
  }, [start]);

  const chip =
    'inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-xs font-medium bg-black/25 border border-white/10 text-[var(--mb-turbo-text)]';

  return (
    <section className="turbo-hero" aria-label="โหมดซิ่ง Turbo">
      <div className="relative z-10 space-y-2 sm:space-y-3">
        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold tracking-wide bg-black/30 border border-white/15 text-white">
          <Zap className="w-3.5 h-3.5 text-[var(--mb-turbo-lime)]" aria-hidden />
          TURBO 130% <span className="font-normal text-white/70">· Full Send, Safe Return</span>
        </div>

        <h2 className="turbo-display">ไปกันเลย! ลุยงานให้มันส์</h2>
        <p className="text-sm sm:text-base text-[var(--mb-turbo-text-muted)] leading-[1.7]">
          ซิ่งในจอเท่านั้น บนถนนขอขี่ช้าๆ นะ
        </p>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className={chip} title="ป้ายสนุกๆ ไม่มีเสียสตรีค">
            <span className="w-2 h-2 rounded-full bg-[var(--mb-turbo-lime)]" aria-hidden />
            วันนี้แวะมาครั้งที่ {visits} แล้ว มันส์ดี
          </span>

          <span className={chip} title={`รอบละ ${TURBO_ROUND_MINUTES} นาที แค่บอกเวลา อยากต่อก็ต่อได้`}>
            <Timer className="w-3.5 h-3.5 text-[var(--mb-turbo-violet-soft)]" aria-hidden />
            {left > 0 ? `โหมดซิ่งเหลืออีก ${left} นาที` : `ครบ ${TURBO_ROUND_MINUTES} นาทีแล้ว`}
            {left === 0 && (
              <button
                type="button"
                onClick={() => setStart(restartTimer())}
                className="ml-1 underline underline-offset-2 text-[var(--mb-turbo-violet-soft)] hover:text-white cursor-pointer"
              >
                ต่ออีกรอบ
              </button>
            )}
          </span>

          <button
            type="button"
            aria-pressed={sound}
            onClick={() => {
              const next = !sound;
              setSoundOn(next);
              setSound(next);
              if (next) playTurboSound('chime');
            }}
            className={`${chip} cursor-pointer hover:border-white/25`}
            title="เสียงเอฟเฟกต์โหมดซิ่ง (ปิดเป็นค่าเริ่มต้น)"
          >
            {sound ? <Volume2 className="w-3.5 h-3.5" aria-hidden /> : <VolumeX className="w-3.5 h-3.5" aria-hidden />}
            เสียงเอฟเฟกต์: {sound ? 'เปิด' : 'ปิด'}
          </button>

        </div>
      </div>
    </section>
  );
};
