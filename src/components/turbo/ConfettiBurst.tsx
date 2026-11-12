import React, { useEffect, useMemo, useRef, useState } from 'react';

/**
 * Celebration Burst — Confetti 1.5 วิ ครั้งเดียวแล้วจบ (ไม่วนลูป ไม่สะสม)
 * ใช้ 3 สีป๊อปของหน้า: ม่วง ชมพู ไลม์ · ไม่แสดงเมื่อผู้ใช้ตั้ง reduce motion
 */
const COLORS = ['var(--mb-turbo-violet)', 'var(--mb-turbo-pink)', 'var(--mb-turbo-lime)'];

export const ConfettiBurst: React.FC<{ onDone?: () => void }> = ({ onDone }) => {
  const [alive, setAlive] = useState(
    () => typeof window !== 'undefined' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  const pieces = useMemo(
    () =>
      Array.from({ length: 28 }, (_, i) => ({
        left: 4 + ((i * 37) % 92),
        delay: (i % 7) * 40,
        drift: ((i * 53) % 120) - 60,
        spin: 180 + ((i * 71) % 360),
        color: COLORS[i % COLORS.length],
        w: 6 + (i % 3) * 2,
      })),
    [],
  );

  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  useEffect(() => {
    const t = setTimeout(() => {
      setAlive(false);
      doneRef.current?.();
    }, 1800);
    return () => clearTimeout(t);
  }, []);

  if (!alive) return null;
  return (
    <div className="turbo-confetti" aria-hidden>
      {pieces.map((p, i) => (
        <span
          key={i}
          style={
            {
              left: `${p.left}%`,
              width: p.w,
              height: p.w * 1.6,
              background: p.color,
              animationDelay: `${p.delay}ms`,
              '--drift': `${p.drift}px`,
              '--spin': `${p.spin}deg`,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
};
