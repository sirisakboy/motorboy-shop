// ตัวช่วยสำหรับผังอะไหล่แท้ (PSS / suparat.net) บน Pages Functions
// ใช้ร่วมกับ server.ts แต่ตัด cheerio ออก — แกะ attribute แบบเบาโดยอิง markup ที่คาดไว้ของหน้า PSS
// (Workers bundle ต้องเล็กและไม่มี dependency หนัก; ทุกจุดที่อ่านไม่ได้ต้องรายงานข้อมูลจริง ไม่ฟันธงว่า markup เปลี่ยน)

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

/**
 * เหตุผลที่ "อ่านออกว่าพังตรงไหน" ของผังอะไหล่แท้ — ใช้ร่วมกันทั้ง Pages Functions และ Express
 *
 * ทำไมต้องมี: เดิมทุกความล้มเหลวตอบกลับว่า "ดึงรุ่นรถจากผังแท้ไม่ได้ ลองใหม่จ้า" เหมือนกันหมด
 * ทั้งที่อาการที่สังเกตได้มีหลายชั้น (คำขอ, HTTP response, รูปแบบ/ข้อมูลที่อ่านได้ และ exception ใน runtime)
 * ซึ่งยังไม่ยืนยัน root cause จนกว่าจะตรวจ response/log จริง → ทั้งช่างและคนแก้โค้ดจึงต้องเห็นหลักฐานที่มี
 * ตอนนี้ทุก error จึงพก reason + upstreamStatus + hint ไปด้วย และ UI/สคริปต์ตรวจแสดงตรง ๆ
 */
export type PssReason = 'upstream_http' | 'network' | 'timeout' | 'response_read' | 'not_json' | 'empty_result' | 'bad_html' | 'bad_input' | 'invalid_data' | 'internal';

export class PssError extends Error {
  reason: PssReason;
  upstreamStatus?: number;
  snippet?: string;
  constructor(reason: PssReason, message: string, extra: { upstreamStatus?: number; snippet?: string } = {}) {
    super(message);
    this.name = 'PssError';
    this.reason = reason;
    this.upstreamStatus = extra.upstreamStatus;
    this.snippet = extra.snippet;
  }
}

/** เวลาสูงสุดที่รอคำขอผังแท้ (ms) — เกินนี้ถือว่ายังไม่ได้คำตอบในเวลาที่กำหนด ไม่ได้ยืนยันว่าเหตุเกิดที่จุดใด */
export const PSS_TIMEOUT_MS = 15_000;

const PSS_HINTS: Record<PssReason, string> = {
  upstream_http: 'เว็บผังแท้ (suparat.net) ตอบ HTTP ผิดพลาด — ตรวจ status/body; 401/403 หมายถึงคำขอไม่ได้รับอนุญาต แต่ต้องดู response จริงก่อนสรุปว่าขาด login/session, ถูกบล็อก หรือเป็น policy อื่น',
  network: 'คำขอจาก runtime ไป suparat.net ล้มเหลวก่อนมี HTTP response — ตรวจ DNS/egress/TLS/connection reset ฝั่งที่รันก่อนสรุปว่าปลายทางล่ม',
  timeout: `คำขอไปเว็บผังแท้ยังไม่เสร็จใน ${PSS_TIMEOUT_MS / 1000} วินาที — ยังบอกไม่ได้ว่าช้าที่เครือข่ายหรือปลายทาง; ลองใหม่และเก็บเวลา/status`,
  response_read: 'ได้รับ HTTP response จากเว็บผังแท้แล้ว แต่ runtime อ่าน body ไม่ครบ — ตรวจ error stream/เครือข่าย runtime และ response จริงก่อนสรุปสาเหตุ',
  not_json: 'เว็บผังแท้ตอบกลับมาไม่ใช่ JSON (อาจเป็นหน้า HTML/ล็อกอินหรือ response คนละชนิด) — ตรวจคำตอบจริงก่อนเปลี่ยน parser',
  empty_result: 'ต้นทางตอบสำเร็จแต่ไม่มีข้อมูลรายการนี้ — ลองคำค้นอื่น หรือตรวจว่าเลือกรุ่นรถ/หน้าผังถูกไหม',
  bad_html: 'อ่านหน้าผังจากต้นทางไม่ได้ (ไม่เจอภาพ/พิกัดจิ้ม) — ต้องตรวจคำตอบจริงก่อนสรุปว่าโครงสร้าง PSS เปลี่ยน',
  bad_input: 'ข้อมูลที่ยังไม่ครบ (เช่น ยังไม่ได้เลือกรุ่นรถหรือหน้าผัง)',
  invalid_data: 'เว็บผังแท้ตอบกลับมาแต่รูปแบบหรือฟิลด์ไม่ตรงกับที่ระบบอ่านได้ — ตรวจคำตอบจริงก่อนสรุปว่าต้นทางล่ม',
  internal: 'ระบบของร้านเกิดข้อผิดพลาดขณะประมวลผลผังแท้ — ยังไม่ใช่หลักฐานว่าเว็บต้นทางล่ม',
};

/** แปลง error อะไรก็ตาม → คำตอบที่บอกเหตุผลตรง ๆ (คงคีย์ `error` เดิมไว้ให้ UI/เทสต์เก่าไม่พัง) */
export function pssFailure(err: any, fallbackMessage: string): {
  error: string;
  reason: PssReason;
  upstreamStatus?: number;
  hint: string;
} {
  const reason: PssReason = err instanceof PssError ? err.reason : 'internal';
  const upstreamStatus = err instanceof PssError ? err.upstreamStatus : undefined;
  const detail = err instanceof PssError ? err.message : 'ระบบประมวลผลข้อมูลผิดพลาด';
  const snippet = err instanceof PssError && err.snippet ? err.snippet : undefined;
  return {
    error: `${fallbackMessage} (${detail})`.trim(),
    reason,
    ...(upstreamStatus ? { upstreamStatus } : {}),
    hint: `${PSS_HINTS[reason]}${snippet ? ` — ต้นทางตอบกลับ: "${snippet}"` : ''}`,
  };
}

/** อ่าน JSON จากต้นทาง ถ้าไม่ใช่ JSON ให้ฟ้องพร้อมตัวอย่างเนื้อหา (ดูออกทันทีว่าโดนหน้าล็อกอินหรือเปล่า) */
export function pssParseJson(raw: string, what: string): any {
  const text = String(raw ?? '').trim();
  if (!text) throw new PssError('empty_result', `${what}: ต้นทางตอบกลับมาว่างเปล่า`);
  try {
    return JSON.parse(text);
  } catch {
    throw new PssError('not_json', `${what}: คำตอบไม่ใช่ JSON`, { snippet: text.slice(0, 120).replace(/\s+/g, ' ') });
  }
}

/** อ่าน JSON array เท่านั้น — JSON ที่ parse ได้แต่รูปทรงผิดต้องไม่ถูกตีความเป็น network error */
export function pssParseArray(raw: string, what: string): any[] {
  const parsed = pssParseJson(raw, what);
  if (!Array.isArray(parsed)) {
    const snippet = JSON.stringify(parsed).slice(0, 120).replace(/\s+/g, ' ');
    throw new PssError('invalid_data', `${what}: ต้นทางตอบ JSON แต่ไม่ได้ส่งรายการ`, { snippet });
  }
  return parsed;
}

export async function pssFetchText(
  path: string,
  params: Record<string, string>,
  method: 'GET' | 'POST' = 'GET'
): Promise<string> {
  const url = new URL(path, PSS_BASE);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), PSS_TIMEOUT_MS);
  const doFetch = async (): Promise<string> => {
    let res: Response;
    try {
      if (method === 'GET') {
        for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
        res = await fetch(url.toString(), {
          headers: { 'User-Agent': 'Mozilla/5.0 (MotorBoy Garage App)' },
          signal: ctrl.signal,
        });
      } else {
        res = await fetch(url.toString(), {
          method: 'POST',
          headers: {
            'User-Agent': 'Mozilla/5.0 (MotorBoy Garage App)',
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: new URLSearchParams(params).toString(),
          signal: ctrl.signal,
        });
      }
    } catch (err: any) {
      const msg = String(err?.message || err || '');
      // fetch ที่ถูก abort จะฟ้องเป็น AbortError / The operation was aborted
      if (ctrl.signal.aborted || /abort/i.test(msg) || err?.name === 'AbortError') {
        throw new PssError('timeout', `คำขอไปเว็บผังแท้ยังไม่เสร็จภายใน ${PSS_TIMEOUT_MS / 1000} วินาที (${path})`);
      }
      throw new PssError('network', `ต่อเว็บผังแท้ไม่ได้ (${msg || path})`);
    }
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new PssError('upstream_http', `เว็บผังแท้ตอบ HTTP ${res.status} (${path})`, {
        upstreamStatus: res.status,
        snippet: body.slice(0, 120).replace(/\s+/g, ' '),
      });
    }
    try {
      return await res.text();
    } catch (err: any) {
      const msg = String(err?.message || err || '');
      if (ctrl.signal.aborted || /abort/i.test(msg) || err?.name === 'AbortError') {
        throw new PssError('timeout', `คำขอไปเว็บผังแท้ยังไม่เสร็จภายใน ${PSS_TIMEOUT_MS / 1000} วินาที (${path})`, { upstreamStatus: res.status });
      }
      throw new PssError('response_read', `อ่าน body ของ HTTP response จากเว็บผังแท้ไม่สำเร็จ (${msg || path})`, { upstreamStatus: res.status });
    }
  };
  try {
    return await doFetch();
  } finally {
    clearTimeout(timer);
  }
}

export function pssMoney(obj: any, keys: string[]): number {
  for (const k of keys) {
    const n = typeof obj[k] === 'number' ? obj[k] : parseFloat(obj[k]);
    if (typeof n === 'number' && Number.isFinite(n) && n > 0) return n;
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
  // Match a complete attribute name: asking for "src" must not accidentally read "data-src".
  const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, '\\export function attr(tag: string, name: string): string {
  const re = new RegExp(`${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
  const m = tag.match(re);
  if (!m) return '';
  return decodeEntities(m[2] ?? m[3] ?? m[4] ?? '');
}');
  const re = new RegExp(`(?:^|\\s)${escapedName}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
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
export function elementsByClass(html: string, className: string, tag = '*'): Array<{ open: string; inner: string }> {
  const out: Array<{ open: string; inner: string }> = [];
  // Cheerio's $(".class") matches any element, not only div. Keep the Worker parser in parity.
  const tagPattern = tag === '*' ? '[a-z][\\w:-]*' : tag.replace(/[.*+?^${}()|[\]\\]/g, '\\export function elementsByClass(html: string, className: string, tag = 'div'): Array<{ open: string; inner: string }> {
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
}');
  const classPattern = className.replace(/[.*+?^${}()|[\]\\]/g, '\\export function elementsByClass(html: string, className: string, tag = 'div'): Array<{ open: string; inner: string }> {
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
}');
  const re = new RegExp(`<${tagPattern}\\b[^>]*class\\s*=\\s*["'][^"']*\\b${classPattern}\\b[^"']*["'][^>]*>`, 'gi');
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const open = m[0];
    const rest = html.slice(m.index + open.length, m.index + open.length + 3000);
    const stop = rest.search(new RegExp(`<${tagPattern}\\b[^>]*class\\s*=\\s*["'][^"']*\\b${classPattern}\\b`, 'i'));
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
