import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {
  ChevronDown,
  Expand,
  Loader2,
  Minus,
  Plus,
  RotateCcw,
  Shrink,
} from 'lucide-react';

/**
 * ตัวดูผังอะไหล่แท้ (exploded diagram) ที่ออกแบบมาสำหรับจอมือถือแคบที่สุดก่อน (≈360dp)
 *
 * ปัญหาของตัวเดิม: ซูมด้วย `transform: scale()` ในกล่อง `overflow-auto` — พื้นที่เลื่อนไม่ขยายตาม
 * transform ทำให้ซูมแล้วเลื่อนดูส่วนที่ล้นจอไม่ได้ (เท่ากับใช้ไม่ได้จริงบนมือถือ) และจุดหมายเลข
 * ถูกลดขนาดตามรูปจนเหลือไม่กี่พิกเซล
 *
 * ตัวนี้จึงจัดการเองทั้งหมดด้วย pointer events:
 *  - จีบ 2 นิ้วซูม / ลากนิ้วเลื่อน / แตะ 2 ครั้งซ้อนเพื่อซูม-กลับ / ล้อเมาส์บนคอม / ปุ่ม + − พอดีจอ 100%
 *  - จำกัดขอบเขตเสมอ (รูปไม่หลุดหายไปนอกจอ) และจุดศูนย์กลางการซูมอยู่ที่นิ้วจริง
 *  - "เต็มจอ" กางผังกินทั้งจอ (จำเป็นมากตอนดูเบอร์อะไหล่ตัวเล็ก) พร้อมปุ่มปิด/ESC
 *  - จุดหมายเลข (children) ถูก counter-scale ผ่าน CSS var `--dz-inv` จึงมีขนาดบนจอคงที่ แตะแม่นเสมอ
 *  - เปิด API `centerOn(u, v, zoom)` ให้รายการชิ้นส่วนสั่ง "แพนไปที่ชิ้นนี้" ได้
 */

export interface DiagramZoomViewerHandle {
  /** แพน/ซูมไปที่จุดในรูป (u, v เป็นสัดส่วน 0–1 ของความกว้าง/สูงรูปจริง) */
  centerOn: (u: number, v: number, zoom?: number) => void;
  /** กลับไปมุมมองพอดีกรอบ */
  reset: () => void;
  /** ขยาย/ย่อเต็มจอจากโค้ดข้างนอก */
  setFullscreen: (on: boolean) => void;
}

export interface DiagramZoomViewerProps {
  src: string;
  alt: string;
  loading?: boolean;
  loadingLabel?: string;
  /** รายงานขนาดจริงของรูป (natural px) — ใช้คำนวณตำแหน่งจุดหมายเลข */
  onImageSize?: (w: number, h: number) => void;
  /** รายงานอัตรา "พิกเซลจอ ต่อ 1 พิกเซลรูปจริง" ณ ซูมปัจจุบัน — ใช้แปลงระยะลากนิ้วเป็นหน่วยรูป */
  onScaleChange?: (pxPerNatural: number) => void;
  /** ซูมต่ำสุด/สูงสุด (เท่าของมุมมองพอดีกรอบ) */
  minZoom?: number;
  maxZoom?: number;
  /** ปุ่มเสริมในแถบเครื่องมือ (เช่น หน้าก่อน/ถัดไป, ถาม AI) */
  toolbar?: React.ReactNode;
  /** แถบล่าง (ค้างไว้เสมอทั้งโหมดปกติและเต็มจอ) เช่น ชื่อชิ้นที่กำลังเลือก + ปุ่มใส่ในบิล */
  footer?: React.ReactNode;
  /** หัวข้อตอนเปิดเต็มจอ */
  fullscreenTitle?: string;
  className?: string;
  /** ความสูงกรอบในโหมดปกติ (คลาส Tailwind) */
  heightClassName?: string;
  children?: React.ReactNode;
}

type Point = { x: number; y: number };

interface Gesture {
  mode: 'none' | 'pan' | 'pinch';
  startTx: number;
  startTy: number;
  startZoom: number;
  startDist: number;
  anchor: Point;
  startPointer: Point;
}

/** จำกัดไม่ให้รูปเลื่อนหลุดออกจากกรอบ: ถ้าเล็กกว่ากรอบให้จัดกึ่งกลาง ถ้าใหญ่กว่าให้ขอบชิดกรอบ */
function clampT(t: number, size: number, frame: number): number {
  if (size <= frame) return (frame - size) / 2;
  return Math.min(0, Math.max(frame - size, t));
}

export const DiagramZoomViewer = forwardRef<DiagramZoomViewerHandle, DiagramZoomViewerProps>(
  function DiagramZoomViewer(
    {
      src,
      alt,
      loading = false,
      loadingLabel = 'กำลังโหลดภาพผังระเบิด...',
      onImageSize,
      onScaleChange,
      minZoom = 1,
      maxZoom = 8,
      toolbar,
      footer,
      fullscreenTitle,
      className = '',
      heightClassName = 'h-[46vh] sm:h-[58vh]',
      children,
    },
    ref
  ) {
    const frameRef = useRef<HTMLDivElement | null>(null);
    const [frame, setFrame] = useState({ w: 0, h: 0 });
    const [natural, setNatural] = useState({ w: 0, h: 0 });
    const [zoom, setZoom] = useState(1);
    const [t, setT] = useState<Point>({ x: 0, y: 0 });
    const [fullscreen, setFullscreen] = useState(false);
    const [ready, setReady] = useState(false);
    const [imageLoadError, setImageLoadError] = useState(false);
    const [imageRetryKey, setImageRetryKey] = useState(0);

    const pointers = useRef(new Map<number, Point>());
    const gesture = useRef<Gesture>({
      mode: 'none',
      startTx: 0,
      startTy: 0,
      startZoom: 1,
      startDist: 0,
      anchor: { x: 0, y: 0 },
      startPointer: { x: 0, y: 0 },
    });
    const lastTap = useRef<{ at: number; x: number; y: number }>({ at: 0, x: 0, y: 0 });
    const zoomRef = useRef(zoom);
    zoomRef.current = zoom;
    const tRef = useRef(t);
    tRef.current = t;

    useLayoutEffect(() => {
      setReady(false);
      setImageLoadError(false);
      setNatural({ w: 0, h: 0 });
      setZoom(1);
      setT({ x: 0, y: 0 });
    }, [src]);

    const retryFailedImage = () => {
      setImageLoadError(false);
      setReady(false);
      setNatural({ w: 0, h: 0 });
      setZoom(1);
      setT({ x: 0, y: 0 });
      setImageRetryKey((key) => key + 1);
    };

    // ---------- วัดขนาดกรอบ (รวมตอนหมุนจอ/คีย์บอร์ดเด้ง/เข้าเต็มจอ) ----------
    useLayoutEffect(() => {
      const el = frameRef.current;
      if (!el) return;
      const measure = () => setFrame({ w: el.clientWidth, h: el.clientHeight });
      measure();
      if (typeof ResizeObserver === 'undefined') {
        window.addEventListener('resize', measure);
        return () => window.removeEventListener('resize', measure);
      }
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }, [fullscreen, ready]);

    // ---------- มุมมองพอดีกรอบ (fit) ----------
    const fit = natural.w > 0 && natural.h > 0 && frame.w > 0 && frame.h > 0
      ? Math.min(frame.w / natural.w, frame.h / natural.h)
      : 0;
    const baseW = fit * natural.w; // กว้างบนจอตอน zoom = 1 (พอดีกรอบ)
    const baseH = fit * natural.h;
    const pxPerNatural = fit * zoom;

    // บอกฝั่งผู้เรียกเสมอว่าตอนนี้ 1 พิกเซลรูป = กี่พิกเซลจอ (ใช้แปลงระยะลากจุดหมายเลข)
    useEffect(() => {
      if (pxPerNatural > 0) onScaleChange?.(pxPerNatural);
    }, [pxPerNatural, onScaleChange]);

    const clampAll = useCallback(
      (z: number, p: Point): Point => {
        if (baseW <= 0 || baseH <= 0) return { x: 0, y: 0 };
        return {
          x: clampT(p.x, baseW * z, frame.w),
          y: clampT(p.y, baseH * z, frame.h),
        };
      },
      [baseW, baseH, frame.w, frame.h]
    );

    /** ซูมโดยตรึงจุด (ax, ay) บนจอให้อยู่ตำแหน่งเดิม — ทำให้จีบแล้วรูปไม่กระโดด */
    const zoomAt = useCallback(
      (nextZoomRaw: number, ax: number, ay: number) => {
        const z0 = zoomRef.current;
        const z1 = Math.min(maxZoom, Math.max(minZoom, nextZoomRaw));
        if (z1 === z0) return;
        const ratio = z1 / z0;
        const t0 = tRef.current;
        setZoom(z1);
        setT(clampAll(z1, { x: ax - ratio * (ax - t0.x), y: ay - ratio * (ay - t0.y) }));
      },
      [clampAll, maxZoom, minZoom]
    );

    const reset = useCallback(() => {
      setZoom(1);
      setT(baseW > 0 ? clampAll(1, { x: (frame.w - baseW) / 2, y: (frame.h - baseH) / 2 }) : { x: 0, y: 0 });
    }, [baseW, baseH, clampAll, frame.h, frame.w]);

    // จัดกึ่งกลางพอดีกรอบใหม่เมื่อ "เปลี่ยนรูป" หรือกรอบเพิ่งพร้อมใช้งานครั้งแรก
    // (จงใจไม่รีเซ็ตทุกครั้งที่ขนาดกรอบเปลี่ยน — ไม่งั้นคีย์บอร์ดเด้ง/หมุนจอจะกินซูมที่ช่างตั้งไว้)
    const lastSrcRef = useRef<string | null>(null);
    const didFitRef = useRef(false);
    useEffect(() => {
      if (baseW <= 0 || baseH <= 0) return;
      const srcChanged = lastSrcRef.current !== src;
      const justFitted = !didFitRef.current;
      if (srcChanged || justFitted) {
        lastSrcRef.current = src;
        didFitRef.current = true;
        reset();
      }
    }, [baseW, baseH, reset, src]);

    const centerOn = useCallback(
      (u: number, v: number, z?: number) => {
        if (baseW <= 0 || baseH <= 0) return;
        const z1 = Math.min(maxZoom, Math.max(minZoom, z ?? Math.max(zoomRef.current, 2.2)));
        setZoom(z1);
        setT(
          clampAll(z1, {
            x: frame.w / 2 - u * baseW * z1,
            y: frame.h / 2 - v * baseH * z1,
          })
        );
      },
      [baseW, baseH, clampAll, frame.h, frame.w, maxZoom, minZoom]
    );

    useImperativeHandle(ref, () => ({ centerOn, reset, setFullscreen }), [centerOn, reset]);

    // ปิดเต็มจอด้วยปุ่มย้อนกลับของระบบ / ESC
    useEffect(() => {
      if (!fullscreen) return;
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') setFullscreen(false);
      };
      window.addEventListener('keydown', onKey);
      const prevOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      return () => {
        window.removeEventListener('keydown', onKey);
        document.body.style.overflow = prevOverflow;
      };
    }, [fullscreen]);

    // ล้อเมาส์ (คอม) — ต้องเป็น native listener เพราะต้อง preventDefault ไม่ให้หน้าเลื่อน
    useEffect(() => {
      const el = frameRef.current;
      if (!el) return;
      const onWheel = (e: WheelEvent) => {
        if (!fit) return;
        e.preventDefault();
        const rect = el.getBoundingClientRect();
        zoomAt(zoomRef.current * Math.exp(-e.deltaY * 0.0018), e.clientX - rect.left, e.clientY - rect.top);
      };
      el.addEventListener('wheel', onWheel, { passive: false });
      return () => el.removeEventListener('wheel', onWheel);
    }, [fit, zoomAt]);

    // ---------- Gesture: ลากเลื่อน / จีบซูม / แตะ 2 ครั้ง ----------

    const localPoint = (e: React.PointerEvent): Point => {
      const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    };

    const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
    const mid = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

    const onPointerDown = (e: React.PointerEvent) => {
      if (loading || !fit) return;
      const p = localPoint(e);
      pointers.current.set(e.pointerId, p);
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);

      if (pointers.current.size === 1) {
        gesture.current = {
          mode: 'pan',
          startTx: tRef.current.x,
          startTy: tRef.current.y,
          startZoom: zoomRef.current,
          startDist: 0,
          anchor: p,
          startPointer: p,
        };
      } else if (pointers.current.size === 2) {
        const [a, b] = Array.from(pointers.current.values());
        gesture.current = {
          mode: 'pinch',
          startTx: tRef.current.x,
          startTy: tRef.current.y,
          startZoom: zoomRef.current,
          startDist: Math.max(1, dist(a, b)),
          anchor: mid(a, b),
          startPointer: mid(a, b),
        };
      }
    };

    const onPointerMove = (e: React.PointerEvent) => {
      if (!pointers.current.has(e.pointerId)) return;
      const p = localPoint(e);
      pointers.current.set(e.pointerId, p);
      const g = gesture.current;

      if (g.mode === 'pinch' && pointers.current.size >= 2) {
        const [a, b] = Array.from(pointers.current.values());
        const d = Math.max(1, dist(a, b));
        const m = mid(a, b);
        const nextZoom = Math.min(maxZoom, Math.max(minZoom, g.startZoom * (d / g.startDist)));
        const ratio = nextZoom / g.startZoom;
        setZoom(nextZoom);
        // ตรึงจุดกึ่งกลางสองนิ้วไว้ที่เดิม แล้วตามด้วยการเลื่อนของมือ
        // สูตรตรึงจุด: t1 = m − (z1/z0)·(anchor − t0) — เนื้อหาใต้จุดกึ่งกลางสองนิ้วอยู่ที่เดิม
        setT(
          clampAll(nextZoom, {
            x: m.x - ratio * (g.anchor.x - g.startTx),
            y: m.y - ratio * (g.anchor.y - g.startTy),
          })
        );
        return;
      }

      if (g.mode === 'pan' && pointers.current.size === 1) {
        setT(
          clampAll(zoomRef.current, {
            x: g.startTx + (p.x - g.startPointer.x),
            y: g.startTy + (p.y - g.startPointer.y),
          })
        );
      }
    };

    const endPointer = (e: React.PointerEvent) => {
      const had = pointers.current.size;
      pointers.current.delete(e.pointerId);
      const g = gesture.current;

      // แตะสั้น ๆ (ไม่ลาก) = นับเป็น tap เพื่อรองรับแตะ 2 ครั้งซ้อน
      if (g.mode === 'pan' && had === 1) {
        const p = localPoint(e);
        const moved = Math.hypot(p.x - g.startPointer.x, p.y - g.startPointer.y);
        const now = Date.now();
        if (moved < 12 && now - lastTap.current.at < 320 && Math.hypot(p.x - lastTap.current.x, p.y - lastTap.current.y) < 40) {
          // แตะครั้งที่สอง: สลับระหว่างพอดีกรอบกับซูมใกล้
          if (zoomRef.current > 1.15) reset();
          else zoomAt(2.6, p.x, p.y);
          lastTap.current = { at: 0, x: 0, y: 0 };
        } else {
          lastTap.current = { at: now, x: p.x, y: p.y };
        }
      }

      if (pointers.current.size === 1) {
        // เหลือนิ้วเดียวหลังจบ pinch → เริ่มโหมดลากใหม่จากนิ้วที่เหลือ
        const only = Array.from(pointers.current.values())[0];
        gesture.current = {
          mode: 'pan',
          startTx: tRef.current.x,
          startTy: tRef.current.y,
          startZoom: zoomRef.current,
          startDist: 0,
          anchor: only,
          startPointer: only,
        };
      } else if (pointers.current.size === 0) {
        gesture.current = { ...gesture.current, mode: 'none' };
      }
    };

    const btnBase =
      'h-9 min-w-9 px-2 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 transition cursor-pointer active:scale-95 disabled:opacity-40';

    // จุดหมายเลข (children) ใช้ CSS var นี้หดตัวตามซูม → ขนาดบนจอคงที่ แตะแม่นเสมอ
    const invScale = zoom > 0 ? 1 / zoom : 1;

    return (
      <div
        className={
          fullscreen
            ? 'fixed inset-0 z-[900] flex flex-col bg-slate-950/97 backdrop-blur-sm'
            : `relative rounded-2xl border border-slate-700 bg-slate-950/60 overflow-hidden ${className}`
        }
        role="group"
        aria-label={fullscreenTitle ? `ผังอะไหล่ ${fullscreenTitle}` : 'ผังอะไหล่'}
      >
        {/* แถบเครื่องมือ: ปุ่มใหญ่พอสำหรับนิ้ว (≥36dp) และเลื่อนแนวนอนได้ถ้าจอแคบ */}
        <div
          className={`flex items-center gap-1.5 px-2 py-1.5 border-b border-slate-800 bg-slate-950/80 ${
            fullscreen ? 'pt-[max(0.375rem,env(safe-area-inset-top))]' : ''
          }`}
        >
          <div className="flex items-center gap-1 bg-slate-900 border border-slate-800 rounded-xl p-0.5 shrink-0">
            <button
              type="button"
              onClick={() => zoomAt(zoom / 1.35, frame.w / 2, frame.h / 2)}
              className={`${btnBase} text-slate-300 hover:text-white hover:bg-slate-800`}
              title="ย่อ"
              aria-label="ย่อผัง"
            >
              <Minus className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={reset}
              className={`${btnBase} font-mono text-slate-200 hover:text-white hover:bg-slate-800 min-w-[3.4rem]`}
              title="แตะเพื่อกลับไปพอดีกรอบ"
              aria-label="กลับไปที่ขนาดพอดีกรอบ"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => zoomAt(zoom * 1.35, frame.w / 2, frame.h / 2)}
              className={`${btnBase} text-slate-300 hover:text-white hover:bg-slate-800`}
              title="ขยาย"
              aria-label="ขยายผัง"
            >
              <Plus className="w-4 h-4" />
            </button>
            {zoom > 1.001 ? (
              <button
                type="button"
                onClick={() => zoomAt(1, frame.w / 2, frame.h / 2)}
                className={`${btnBase} text-slate-300 hover:text-white hover:bg-slate-800`}
                title="พอดีกรอบ"
                aria-label="ซูมพอดีกรอบ"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            ) : null}
          </div>

          {/* ปุ่มเสริมจากหน้าผัง (หน้าก่อน/ถัดไป, ถาม AI ฯลฯ) — เลื่อนแนวนอนได้ตอนจอแคบ */}
          {toolbar ? (
            <div className="flex items-center gap-1.5 overflow-x-auto custom-scrollbar flex-1 min-w-0">{toolbar}</div>
          ) : (
            <div className="flex-1" />
          )}

          <button
            type="button"
            onClick={() => setFullscreen((v) => !v)}
            className={`${btnBase} shrink-0 ${
              fullscreen
                ? 'bg-amber-400 text-slate-950 border border-amber-300'
                : 'bg-amber-500/15 text-amber-300 border border-amber-500/30 hover:bg-amber-500/25'
            }`}
            title={fullscreen ? 'ย่อกลับ (หรือกดปุ่มย้อนกลับ)' : 'ขยายเต็มจอ'}
            aria-label={fullscreen ? 'ย่อผังกลับ' : 'ขยายผังเต็มจอ'}
          >
            {fullscreen ? <Shrink className="w-4 h-4" /> : <Expand className="w-4 h-4" />}
            <span className="hidden sm:inline">{fullscreen ? 'ย่อ' : 'เต็มจอ'}</span>
          </button>
        </div>

        {fullscreen && fullscreenTitle ? (
          <div className="px-3 py-1.5 text-[11px] font-bold text-amber-300 truncate border-b border-slate-800 bg-slate-950/60">
            {fullscreenTitle}
          </div>
        ) : null}

        {/* กรอบรูป: ปิดการเลื่อนของเบราว์เซอร์ในบริเวณนี้ เพื่อรับนิ้วเองทั้งหมด */}
        <div
          ref={frameRef}
          className={`relative w-full overflow-hidden bg-white select-none ${
            fullscreen ? 'flex-1 min-h-0' : heightClassName
          }`}
          style={{ touchAction: 'none' }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endPointer}
          onPointerCancel={endPointer}
        >
          {/* Always mount the image so the browser can report its natural dimensions.
              Gating this <img> on `fit > 0` creates a deadlock: fit itself needs those dimensions. */}
          <div
            className="absolute left-0 top-0 will-change-transform"
            style={{
              width: baseW > 0 ? baseW : frame.w,
              height: baseH > 0 ? baseH : frame.h,
              transform: `translate3d(${t.x}px, ${t.y}px, 0) scale(${zoom})`,
              transformOrigin: '0 0',
              '--dz-inv': String(invScale),
            } as React.CSSProperties}
          >
            <img
              key={imageRetryKey}
              src={src}
              alt={alt}
              draggable={false}
              className="w-full h-full block select-none pointer-events-none"
              style={{ WebkitUserDrag: 'none' } as React.CSSProperties}
              onLoad={(e) => {
                const img = e.currentTarget;
                if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                  setImageLoadError(false);
                  setReady(true);
                  setNatural({ w: img.naturalWidth, h: img.naturalHeight });
                  onImageSize?.(img.naturalWidth, img.naturalHeight);
                } else {
                  setReady(false);
                  setImageLoadError(true);
                }
              }}
              onError={() => {
                setReady(false);
                setImageLoadError(true);
                setNatural({ w: 0, h: 0 });
              }}
            />
            {/* จุดหมายเลข: ฝั่งผู้เรียกส่งเข้ามา ใช้ left/top เป็น % ของรูป + scale(var(--dz-inv)) */}
            {fit > 0 ? children : null}
          </div>

          {imageLoadError ? (
            <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 bg-slate-900 px-4 text-center text-slate-100" role="alert">
              <span className="text-sm font-bold">โหลดภาพผังไม่สำเร็จ</span>
              <span className="text-xs text-slate-300">ตรวจการเชื่อมต่อ แล้วลองโหลดภาพอีกครั้ง</span>
              <button
                type="button"
                onClick={retryFailedImage}
                className="min-h-10 rounded-lg border border-amber-400/40 bg-amber-500/15 px-3 text-xs font-bold text-amber-200 hover:bg-amber-500/25"
              >
                ลองโหลดภาพอีกครั้ง
              </button>
            </div>
          ) : loading || !ready || !fit ? (
            <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 text-slate-600 bg-white/95">
              <Loader2 className="w-8 h-8 animate-spin text-amber-500" />
              <span className="text-xs">{loadingLabel}</span>
            </div>
          ) : null}

          {/* คำใบ้การใช้งานครั้งแรกบนมือถือ */}
          {!loading && fit > 0 && zoom <= 1.001 ? (
            <div className="pointer-events-none absolute bottom-1.5 left-1/2 -translate-x-1/2 bg-slate-950/80 border border-slate-700 text-slate-200 text-[10px] px-2.5 py-1 rounded-full flex items-center gap-1 whitespace-nowrap max-w-[95%] overflow-hidden">
              <ChevronDown className="w-3 h-3 text-amber-400 shrink-0" />
              <span className="truncate">จีบ 2 นิ้วเพื่อซูม · ลากเพื่อเลื่อน · แตะ 2 ครั้งเพื่อขยาย · กด “เต็มจอ” ถ้าจอยังเล็ก</span>
            </div>
          ) : null}
        </div>

        {footer ? (
          <div
            className={`border-t border-slate-800 bg-slate-950/85 px-2.5 py-2 ${
              fullscreen ? 'pb-[max(0.5rem,env(safe-area-inset-bottom))]' : ''
            }`}
          >
            {footer}
          </div>
        ) : null}
      </div>
    );
  }
);

export default DiagramZoomViewer;
