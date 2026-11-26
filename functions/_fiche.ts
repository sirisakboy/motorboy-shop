// ตัวช่วยสำหรับผังอะไหล่แท้ (PSS / suparat.net) บน Pages Functions
// พอร์ตจาก server.ts แต่ตัด cheerio ออก — ใช้ regex ดึง attribute ตามโครงสร้าง HTML ที่หน้าเว็บส่งมาจริง
// (Workers bundle ต้องเล็กและไม่มี dependency หนัก; โครงสร้างหน้า PSS คงที่: data-* attribute + <area> + <img>)

export const PSS_BASE = 'https://www.suparat.net/pssretail/';

/** แคชในหน่วยความจำของ isolate — ช่วยลดการยิงซ้ำ (ไม่ใช่ KV จึงไม่ต้องจ่ายอะไรเพิ่ม) */
const cache = new Map<string, { at: number; data: any }>();

export function cacheGet(key: string, ttlMs: number): any | null {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.data;
  if (hit) cache.delete(key);
  if (cache.size > 50) cache.clear(); // isolate มี RAM จำกัด — กันบวม
  return null;
}

export function cacheSet(key: string, data: any): void {
  cache.set(key, { at: Date.now(), data });
}

export async function pssFetchText(
  path: string,
  params: Record<string, string>,
  method: 'GET' | 'POST' = 'GET'
): Promise<string> {
  const url = new URL(path, PSS_BASE);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    if (method === 'GET') {
      for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
      const res = await fetch(url.toString(), {
        headers: { 'User-Agent': 'Mozilla/5.0 (MotorBoy Garage App)' },
        signal: ctrl.signal,
      });
      if (!res.ok) throw new Error(`pss ${res.status}`);
      return await res.text();
    }
    const res = await fetch(url.toString(), {
      method: 'POST',
      headers: {
        'User-Agent': 'Mozilla/5.0 (MotorBoy Garage App)',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams(params).toString(),
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`pss ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

export function pssMoney(obj: any, keys: string[]): number {
  for (const k of keys) {
    const n = typeof obj[k] === 'number' ? obj[k] : parseFloat(obj[k]);
    if (typeof n === 'number' && !Number.isNaN(n) && n > 0) return n;
  }
  return 0;
}

export function pssAbsUrl(src: string | undefined): string {
  if (!src) return '';
  try {
    return new URL(src, PSS_BASE).toString();
  } catch {
    return src;
  }
}

// ---------- ตัวช่วยแกะ HTML แบบเบา (แทน cheerio) ----------

/** คืนรายการแท็กที่ชื่อตรงกับ tagName (ไม่สนใจปิด/เปิดถูกหลัก แค่จับช่วงแท็กเปิด) */
export function findTags(html: string, tagName: string): string[] {
  const out: string[] = [];
  const re = new RegExp(`<${tagName}\\b[^>]*>`, 'gi');
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) out.push(m[0]);
  return out;
}

/** อ่านค่า attribute จากแท็กเปิด (รองรับ ' " และไม่มีเครื่องหมาย) */
export function attr(tag: string, name: string): string {
  const re = new RegExp(`${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
  const m = tag.match(re);
  if (!m) return '';
  return decodeEntities(m[2] ?? m[3] ?? m[4] ?? '');
}

export function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&nbsp;/gi, ' ');
}

/** ดึงช่วง HTML ของ element ตาม class แล้วคืนรายการแท็กเปิด + เนื้อใน (best effort สำหรับ div/li ที่ไม่ซ้อนกันลึก) */
export function elementsByClass(html: string, className: string, tag = 'div'): Array<{ open: string; inner: string }> {
  const out: Array<{ open: string; inner: string }> = [];
  const re = new RegExp(`<${tag}\\b[^>]*class\\s*=\\s*["'][^"']*\\b${className}\\b[^"']*["'][^>]*>`, 'gi');
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const open = m[0];
    // เนื้อใน: เอาถึง element พี่น้องตัวถัดไปหรือความยาวจำกัด — พอสำหรับ <b>/<img> ที่อยู่ข้างใน
    const rest = html.slice(m.index + open.length, m.index + open.length + 3000);
    const stop = rest.search(new RegExp(`<${tag}\\b[^>]*class\\s*=\\s*["'][^"']*\\b${className}\\b`, 'i'));
    out.push({ open, inner: stop > 0 ? rest.slice(0, stop) : rest });
  }
  return out;
}

/** ดึงข้อความใน <b>...</b> ตัวแรก */
export function firstBoldText(inner: string): string {
  const m = inner.match(/<b\b[^>]*>([\s\S]*?)<\/b>/i);
  return m ? decodeEntities(m[1].replace(/<[^>]*>/g, '')).trim() : '';
}

/** ดึง src ของ <img> ตัวแรก */
export function firstImgSrc(inner: string): string {
  const m = inner.match(/<img\b[^>]*>/i);
  return m ? attr(m[0], 'src') : '';
}

/** ดึง id ของ element (#partImage ฯลฯ) */
export function elementById(html: string, id: string): string {
  const re = new RegExp(`<[^>]*\\bid\\s*=\\s*["']?${id}["']?[^>]*>`, 'i');
  const m = html.match(re);
  return m ? m[0] : '';
}
