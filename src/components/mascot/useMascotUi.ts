import { useCallback, useEffect, useState } from 'react';

interface Persisted {
  minimized: boolean;
  quiet: boolean;
}

const KEY = 'motorboy:mascot_ui';

function load(key: string): Persisted {
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const p = JSON.parse(raw);
      return { minimized: !!p.minimized, quiet: !!p.quiet };
    }
  } catch {
    // ignore
  }
  return { minimized: false, quiet: false };
}

/**
 * สถานะการแสดงผลของมาสคอต (เปิดกล่อง / ย่อ / เงียบ) — ไม่มี logic ธุรกิจ
 * ย่อ/เงียบ จำไว้ข้ามการรีโหลด ส่วนกล่องข้อความเริ่มปิดเสมอ
 */
export function useMascotUi(storageKey: string = KEY) {
  const [bubbleOpen, setBubbleOpen] = useState(false);
  const [persisted, setPersisted] = useState<Persisted>(() => load(storageKey));

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(persisted));
    } catch {
      // ignore
    }
  }, [persisted, storageKey]);

  /** เรียกมาสคอตออกมาคุย (ยกเลิกย่อ/เงียบ) */
  const openBubble = useCallback(() => {
    setPersisted({ minimized: false, quiet: false });
    setBubbleOpen(true);
  }, []);
  const closeBubble = useCallback(() => setBubbleOpen(false), []);
  const toggleBubble = useCallback(() => {
    setPersisted((p) => (p.minimized ? { ...p, minimized: false } : p));
    setBubbleOpen((o) => !o);
  }, []);
  const minimize = useCallback(() => {
    setBubbleOpen(false);
    setPersisted((p) => ({ ...p, minimized: true }));
  }, []);
  const hide = useCallback(() => {
    setBubbleOpen(false);
    setPersisted((p) => ({ ...p, quiet: true }));
  }, []);
  const restore = useCallback(() => setPersisted({ minimized: false, quiet: false }), []);

  return { bubbleOpen, minimized: persisted.minimized, quiet: persisted.quiet, openBubble, closeBubble, toggleBubble, minimize, hide, restore };
}
