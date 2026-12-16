import React, { useCallback, useEffect, useRef, useState } from 'react';
import { MessageCircle, Sparkles, Volume2 } from 'lucide-react';
import { MascotBubble } from './MascotBubble';
import {
  isMascotActivityPending,
  MASCOT_ACTIVITY_PRESENTATION,
  MASCOT_SUCCESS_HOLD_MS,
  mascotStateForActivity,
  mascotTransitionDuration,
} from './mascot.activity';
import { computeMascotBubbleLayout } from './mascot.layout';
import { MASCOT_RUNTIME_DEFAULT_CONFIG } from './mascot.runtime';
import type { MascotActivity, MascotOverlayProps, MascotPose } from './mascot.types';
import { MASCOT_CHARACTER_ASPECT } from './mascot.character';
import './mascot.css';

interface Pos {
  /** ระยะจากขอบขวา / ขอบล่างของจอ (px) */
  right: number;
  bottom: number;
}

const EDGE = 8;
/** อยู่เหนือ OEM workspace (z-90); ซ่อนเมื่อมีโมดัลเต็มจอ เว้นแต่หน้าต่างจะอนุญาตให้ใช้มาสคอต */
const Z = 95;
/* ซ่อนมาสคอตเมื่อมีโมดัล/แผงเต็มจอ เพื่อไม่ให้บังฟอร์มและปุ่มท้ายหน้าต่าง
   ยกเว้น OEM workspace ซึ่งอนุญาตให้มาสคอตช่วยตอบคำถามระหว่างดูผังได้ */
const VEIL_SELECTOR = 'div.fixed.inset-0:not([data-mascot-may-show="true"])';
let liveInstances = 0;

const isSmUp = (w: number) => w >= 640;

function defaultPos(vw: number): Pos {
  // มือถือมีแถบเมนูล่าง ~56px — ให้ยืนเหนือแถบ
  return { right: 12, bottom: vw < 1024 ? 68 : 12 };
}

function loadPos(key: string, vw: number): Pos {
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const p = JSON.parse(raw);
      if (typeof p?.right === 'number' && typeof p?.bottom === 'number') return p;
    }
  } catch {
    // ignore
  }
  return defaultPos(vw);
}

/**
 * AI Mascot Overlay — ตัวละครลอยอิสระ + กล่องข้อความ (UI ล้วน รับสถานะทาง props)
 * - ลากย้ายได้ทั่วจอ (ไม่ล้นจอ จำตำแหน่งไว้) · ลูกศรเลื่อน 16px (Shift = 48px)
 * - กด/Enter/Space = เปิด-ปิดกล่องข้อความ · Esc = ปิดกล่อง
 * - กล่องสลับฝั่งเอง (ซ้าย/ขวา/บน/ล่าง) ตามที่ว่างบนจอ
 */
export const MascotOverlay: React.FC<MascotOverlayProps> = (props) => {
  const {
    state,
    characterSrc,
    characterVariant,
    companionSrc,
    companionVariant,
    poses,
    pose: poseOverride,
    activity: activityOverride,
    runtimeSnapshot,
    hasUnread,
    onToggleBubble,
    onMinimize,
    onHide,
    onRestore,
    storageKey = 'motorboy:mascot_pos_v2',
    ...bubble
  } = props;
  const { name, accent, accentLabel, isBusy, isSpeaking, focusTitle } = bubble;

  const [vp, setVp] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  const [pos, setPos] = useState<Pos>(() => loadPos(storageKey, window.innerWidth));
  const [dragging, setDragging] = useState(false);
  // RCMB's 12 canonical assets are square 1024×1024 canvases; image load confirms the ratio.
  const [ratio, setRatio] = useState(1);
  const [focusPill, setFocusPill] = useState<string | null>(null);
  const [successComplete, setSuccessComplete] = useState(false);
  const dragRef = useRef<{ sx: number; sy: number; right: number; bottom: number; moved: boolean } | null>(null);

  // มีมาสคอตได้ตัวเดียวบนจอ
  useEffect(() => {
    liveInstances += 1;
    if (liveInstances > 1) console.warn('[Mascot] พบมาสคอตมากกว่า 1 ตัวบนหน้าจอ — ควรมีตัวเดียว');
    return () => {
      liveInstances -= 1;
    };
  }, []);

  useEffect(() => {
    setSuccessComplete(false);
    // The live P3 runtime owns once-hold timing; retain this fallback for the standalone DEV demo.
    if (runtimeSnapshot?.state || activityOverride !== 'success') return;
    const timer = window.setTimeout(() => setSuccessComplete(true), MASCOT_SUCCESS_HOLD_MS);
    return () => window.clearTimeout(timer);
  }, [activityOverride, runtimeSnapshot?.state]);

  useEffect(() => {
    const onResize = () => setVp({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // ขนาดตัวละคร: จอใหญ่ 190/220/88 · มือถือ 140/160/76 (ไม่บังงาน)
  const sm = isSmUp(vp.w);
  // จอแคบ ≤480px (มือถือส่วนใหญ่) → ย่อตัวละครลง ~20% ไม่บังปุ่ม/การ์ดในแอป
  const xs = vp.w <= 480;
  const charH = state === 'minimized' ? (sm ? 88 : 76)
    : state === 'talking' ? (xs ? 132 : sm ? 220 : 160)
    : xs ? 112 : sm ? 190 : 140;
  const mainRatio = characterVariant ? MASCOT_CHARACTER_ASPECT[characterVariant] : ratio;
  const partnerRatio = companionVariant ? MASCOT_CHARACTER_ASPECT[companionVariant] : mainRatio;
  const mainFigureH = companionSrc ? Math.round(charH * 0.84) : charH;
  const partnerFigureH = companionSrc ? Math.round(charH * 0.78) : 0;
  const mainFigureW = Math.round(mainFigureH * mainRatio);
  const partnerFigureW = companionSrc ? Math.round(partnerFigureH * partnerRatio) : 0;
  const duoGap = companionSrc ? Math.max(4, Math.round(charH * 0.02)) : 0;
  const charW = companionSrc ? mainFigureW + partnerFigureW - duoGap : Math.round(charH * mainRatio);

  const clamp = useCallback(
    (p: Pos): Pos => ({
      right: Math.min(Math.max(p.right, EDGE), Math.max(EDGE, vp.w - charW - EDGE)),
      bottom: Math.min(Math.max(p.bottom, EDGE), Math.max(EDGE, vp.h - charH - EDGE)),
    }),
    [vp.w, vp.h, charW, charH],
  );
  const p = clamp(pos);

  const persist = (next: Pos) => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  // เปลี่ยนหน้า → ขึ้นป้ายโฟกัสสั้นๆ 4 วิ (เฉพาะตอนไม่ได้เปิดกล่อง)
  const firstFocus = useRef(true);
  useEffect(() => {
    if (firstFocus.current) {
      firstFocus.current = false;
      return;
    }
    if (!focusTitle) return;
    setFocusPill(focusTitle);
    const t = setTimeout(() => setFocusPill(null), 4000);
    return () => clearTimeout(t);
  }, [focusTitle]);

  // Esc = ปิดกล่องข้อความ
  useEffect(() => {
    if (state !== 'talking') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onToggleBubble();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [state, onToggleBubble]);

  // โมดัลเต็มจอเปิดอยู่ → เก็บมาสคอตก่อน (กันตัวลอยทับฟิลด์กรอก / ทะลุฉากทึบบน WebView เก่า)
  const [veiled, setVeiled] = useState(false);
  useEffect(() => {
    let raf = 0;
    const scan = () => {
      raf = 0;
      setVeiled(!!document.querySelector(VEIL_SELECTOR));
    };
    const queue = () => {
      if (!raf) raf = requestAnimationFrame(scan);
    };
    queue();
    const obs = new MutationObserver(queue);
    obs.observe(document.documentElement, { childList: true, subtree: true });
    return () => {
      obs.disconnect();
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);
  if (veiled) return null;
  if (state === 'hidden') return null;

  const safeBottom = (px: number) => `calc(${px}px + env(safe-area-inset-bottom, 0px))`;
  const safeRight = (px: number) => `calc(${px}px + env(safe-area-inset-right, 0px))`;

  // ---------- โหมดเงียบ: ชิปเล็กปุ่มเดียว ----------
  if (state === 'quiet') {
    return (
      <div className="mascot-root fixed pointer-events-none" data-accent={accent} style={{ zIndex: Z, right: safeRight(p.right), bottom: safeBottom(p.bottom) }}>
        <button
          type="button"
          onClick={onRestore}
          aria-label={`เรียก ${name} กลับมา`}
          title="กดเพื่อเรียกมาสคอตกลับ"
          className="pointer-events-auto inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-black/70 backdrop-blur border border-white/10 font-mono text-[11px] text-[var(--m-ink-2)] hover:text-[var(--m-ink)] transition-colors cursor-pointer"
        >
          <span className={`w-1.5 h-1.5 rounded-full bg-[var(--m-accent)] ${hasUnread || accent === 'critical' ? 'mascot-alert-beacon' : ''}`} aria-hidden />
          AI · เงียบ{hasUnread ? ' · มีคำตอบใหม่' : ''}
        </button>
      </div>
    );
  }

  // ---------- ตำแหน่งตัวละคร + กล่องข้อความ ----------
  const charLeft = vp.w - p.right - charW;
  const charTop = vp.h - p.bottom - charH;
  const bubbleLayout = computeMascotBubbleLayout({
    viewportWidth: vp.w,
    viewportHeight: vp.h,
    charLeft,
    charTop,
    charWidth: charW,
    charHeight: charH,
    right: p.right,
    bottom: p.bottom,
  });
  const bubbleW = bubbleLayout.width;
  const placement = bubbleLayout.placement;
  const alignTop = bubbleLayout.alignTop;
  const bubbleStyle: React.CSSProperties = {
    left: bubbleLayout.left,
    ...(bubbleLayout.top !== undefined ? { top: bubbleLayout.top } : {}),
    ...(bubbleLayout.bottom !== undefined ? { bottom: safeBottom(bubbleLayout.bottom) } : {}),
  };
  const bubbleMaxH = bubbleLayout.maxHeight;

  // ---------- ลากย้าย ----------
  const onPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    dragRef.current = { sx: e.clientX, sy: e.clientY, right: p.right, bottom: p.bottom, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.sx;
    const dy = e.clientY - d.sy;
    if (!d.moved && Math.hypot(dx, dy) < 6) return;
    d.moved = true;
    if (!dragging) setDragging(true);
    setPos(clamp({ right: d.right - dx, bottom: d.bottom - dy }));
  };
  const onPointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    const d = dragRef.current;
    dragRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    setDragging(false);
    if (d?.moved) {
      persist(clamp(pos));
      return;
    }
    if (d) onToggleBubble();
  };
  const onKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onToggleBubble();
      return;
    }
    const step = e.shiftKey ? 48 : 16;
    const delta: Record<string, [number, number]> = {
      ArrowLeft: [step, 0],
      ArrowRight: [-step, 0],
      ArrowUp: [0, step],
      ArrowDown: [0, -step],
    };
    const mv = delta[e.key];
    if (!mv) return;
    e.preventDefault();
    const next = clamp({ right: p.right + mv[0], bottom: p.bottom + mv[1] });
    setPos(next);
    persist(next);
  };

  const inferredActivity: MascotActivity = isBusy
    ? 'working'
    : accent === 'critical'
    ? 'error'
    : accent === 'warning'
    ? 'tired'
    : state === 'talking'
    ? hasUnread ? 'welcome' : 'explain'
    : hasUnread
    ? 'happy'
    : 'idle';
  const activity = activityOverride === 'success' && successComplete && !runtimeSnapshot?.state
    ? 'idle'
    : activityOverride ?? inferredActivity;
  const runtimeConfig = runtimeSnapshot?.config ?? MASCOT_RUNTIME_DEFAULT_CONFIG;
  const runtimeSpeed = runtimeSnapshot?.speed ?? runtimeConfig.global.speed;
  const runtimeState = mascotStateForActivity(activity);
  const stateConfig = runtimeConfig.states[runtimeState];
  const activityPresentation = {
    ...MASCOT_ACTIVITY_PRESENTATION[activity],
    label: stateConfig.labelTH || MASCOT_ACTIVITY_PRESENTATION[activity].label,
  };
  const stateTint = runtimeSnapshot?.state === runtimeState ? runtimeSnapshot.tint ?? stateConfig.tint : stateConfig.tint;
  const rootStateStyle = stateTint ? ({ '--m-state-accent': stateTint } as React.CSSProperties) : undefined;
  const poseTransitionMs = mascotTransitionDuration(activity, runtimeConfig, runtimeSpeed);
  const showActivityProgress = isBusy || isMascotActivityPending(activity);
  const stateLabel = isSpeaking ? 'กำลังพูด' : activityPresentation.label;

  const dot: React.ReactNode = showActivityProgress ? (
    <span className="mascot-activity-led" />
  ) : accent !== 'normal' ? (
    '!'
  ) : hasUnread ? (
    <MessageCircle className="w-2.5 h-2.5" />
  ) : isSpeaking ? (
    <Volume2 className="w-2.5 h-2.5" />
  ) : null;

  // Activity status selects the closest reviewed pose; user overrides remain available for the demo.
  const pose: MascotPose = poseOverride ?? activityPresentation.pose;
  const poseEntries = poses ? (Object.entries(poses) as Array<[MascotPose, string]>).filter(([, src]) => !!src) : [];
  const activePose: MascotPose | null = poseEntries.some(([k]) => k === pose) ? pose : null;

  const renderFigure = (
    src: string,
    variant: typeof characterVariant,
    className: string,
    height: number,
    width: number,
    isPrimary: boolean,
  ) => {
    const imageLayers = isPrimary && activePose !== null
      ? poseEntries
          .filter(([key]) => runtimeConfig.global.preloadAll || key === activePose)
          .map(([key, poseSrc]) => ({ key, src: poseSrc, pose: key as MascotPose }))
      : [{ key: 'base', src, pose: undefined as MascotPose | undefined }];

    return (
      <span
        className={`mascot-figure ${className} ${variant ? `mascot-figure--${variant}` : ''}`}
        data-character={variant}
        style={{ height, width }}
        aria-hidden="true"
      >
        {imageLayers.map((layer) => (
          <img
            key={layer.key}
            src={layer.src}
            alt=""
            draggable={false}
            data-pose={layer.pose}
            className={`mascot-figure__image ${layer.pose ? 'mascot-pose' : ''}`}
            style={{
              opacity: layer.pose && layer.pose !== activePose ? 0 : 1,
              transitionDuration: `${Math.round(
                (layer.pose === activePose
                  ? (runtimeConfig.states[layer.pose ?? runtimeState]?.enterMs ?? runtimeConfig.global.enterMs)
                  : (runtimeConfig.states[layer.pose ?? runtimeState]?.exitMs ?? runtimeConfig.global.exitMs)) / runtimeSpeed,
              )}ms`,
            }}
            onLoad={(e) => {
              const image = e.currentTarget;
              if (isPrimary && !variant && image.naturalHeight > 0 && (!layer.pose || layer.pose === activePose)) {
                setRatio(image.naturalWidth / image.naturalHeight);
              }
            }}
          />
        ))}
        {variant && (
          <>
            <img
              src={src}
              alt=""
              draggable={false}
              className={`mascot-hair-layer mascot-hair-layer--${variant}`}
            />
            <span className={`mascot-eye-blink mascot-eye-blink--${variant}`} />
          </>
        )}
      </span>
    );
  };

  const pillOnLeft = charLeft + charW / 2 > vp.w / 2;

  return (
    <div className="mascot-root" data-accent={accent} data-activity={activity} data-state={runtimeState} style={rootStateStyle}>
      {state === 'talking' && (
        <div className="fixed pointer-events-none" style={{ zIndex: Z, width: bubbleW, ...bubbleStyle }}>
          <MascotBubble
            {...bubble}
            activity={activity}
            activityLabel={activityPresentation.label}
            onMinimize={onMinimize}
            onHide={onHide}
            side={placement === 'right' ? 'right' : 'left'}
            tail={placement === 'above' || placement === 'below' ? 'none' : alignTop ? 'top' : 'bottom'}
            maxHeight={bubbleMaxH}
          />
        </div>
      )}

      <div
        className="fixed pointer-events-none"
        style={{ zIndex: Z, right: safeRight(p.right), bottom: safeBottom(p.bottom), transition: dragging ? 'none' : undefined }}
      >
        {activity !== 'idle' && state !== 'talking' && !dragging && (
          <div
            aria-hidden="true"
            className={`mascot-activity-pill absolute bottom-full mb-1.5 ${pillOnLeft ? 'right-0' : 'left-0'} inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-1 text-[11px] text-[var(--m-ink)]`}
            data-activity={activity}
          >
            <span className="mascot-activity-beacon" />
            <span>{activityPresentation.label}</span>
            {showActivityProgress && <span className="mascot-activity-track"><span /></span>}
          </div>
        )}
        {/* ป้ายโฟกัสสั้นๆ เมื่อเปลี่ยนหน้า */}
        {focusPill && state !== 'talking' && activity === 'idle' && !dragging && (
          <div
            className={`absolute bottom-full mb-1.5 ${pillOnLeft ? 'right-0' : 'left-0'} whitespace-nowrap inline-flex items-center gap-1 px-2 py-1 rounded-full bg-black/70 backdrop-blur border border-white/10 text-[11px] text-[var(--m-ink)]`}
            style={{ animation: 'mascot-bubble-in 300ms var(--m-ease) both' }}
          >
            <Sparkles className="w-3 h-3 text-[var(--m-accent)]" aria-hidden />
            โฟกัส: {focusPill}
          </div>
        )}

        <button
          type="button"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={() => {
            dragRef.current = null;
            setDragging(false);
          }}
          onKeyDown={onKeyDown}
          aria-label={`${name} — ${stateLabel}.${companionSrc ? ' AI โหมดสำรอง มีตัวช่วยสองคน' : ''} ลากเพื่อย้าย กดเพื่อเปิดกล่องข้อความ`}
          aria-expanded={state === 'talking'}
          title="กดเพื่อคุย • ลากเพื่อย้าย"
          data-dragging={dragging}
          data-activity={activity}
          data-state={runtimeState}
          data-pose={pose}
          data-animation={stateConfig.animation}
          data-transition-ms={poseTransitionMs}
          data-motion={activityPresentation.motion}
          data-character-variant={characterVariant}
          data-has-companion={companionSrc ? 'true' : 'false'}
          className={`mascot-character pointer-events-auto relative block bg-transparent ${companionSrc ? 'mascot-character--duo' : ''} ${dragging ? 'cursor-grabbing' : 'cursor-grab'}`}
          style={{ height: charH, width: charW, '--m-state-duration': `${poseTransitionMs}ms` } as React.CSSProperties}
        >
          {companionSrc ? (
            <span className="mascot-duo-art" aria-hidden="true">
              {renderFigure(characterSrc, characterVariant, 'mascot-figure--primary', mainFigureH, mainFigureW, true)}
              {renderFigure(companionSrc, companionVariant, 'mascot-figure--companion', partnerFigureH, partnerFigureW, false)}
              <span className="mascot-duo-banter" aria-hidden="true">
                <span className="mascot-duo-line mascot-duo-line--one">แหม เงียบไปเลยนะ!</span>
                <span className="mascot-duo-line mascot-duo-line--two">แค่พักหายใจเอง!</span>
              </span>
            </span>
          ) : (
            renderFigure(characterSrc, characterVariant, 'mascot-figure--primary', charH, charW, true)
          )}
          {dot && (
            <span
              aria-hidden
              className={`absolute bottom-0 right-0 w-4 h-4 grid place-items-center rounded-full text-[9px] font-bold leading-none text-[#17130a] bg-[var(--m-state-accent)] ring-2 ring-[#0f1117] ${
                accent === 'critical' ? 'mascot-alert-beacon' : ''
              }`}
            >
              {dot}
            </span>
          )}
        </button>
      </div>
    </div>
  );
};
