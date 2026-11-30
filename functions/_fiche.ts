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

/**
 * เหตุผลที่ "อ่านออกว่าพังตรงไหน" ของผังอะไหล่แท้ — ใช้ร่วมกันทั้ง Pages Functions และ Express
 *
 * ทำไมต้องมี: เดิมทุกความล้มเหลวตอบกลับว่า "ดึงรุ่นรถจากผังแท้ไม่ได้ ลองใหม่จ้า" เหมือนกันหมด
 * ทั้งที่ต้นทาง suparat.net พังได้หลายแบบ (เน็ตออกไม่ได้ / เขาบล็อกบอต / เขาย้าย URL /
 * ตอบกลับมาเป็นหน้า HTML แทน JSON / ค้นแล้วไม่มีข้อมูล) → ทั้งช่างและคนแก้โค้ดเดาทางต่อไม่ได้
 * ตอนนี้ทุก error จึงพก reason + upstreamStatus + hint ไปด้วย และ UI/สคริปต์ตรวจแสดงตรง ๆ
 */
export type PssReason = 'upstream_http' | 'network' | 'timeout' | 'not_json' | 'empty_result' | 'bad_html' | 'bad_input';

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

/** เวลาสูงสุดที่รอต้นทางผังแท้ (ms) — เกินนี้ถือว่าล่ม อย่าให้หน้าแอปค้าง */
export const PSS_TIMEOUT_MS = 15_000;

const PSS_HINTS: Record<PssReason, string> = {
  upstream_http: 'เว็บผังแท้ (suparat.net) ตอบรหัสผิดพลาด — ถ้าเป็น 401/403 แปลว่าเขาบล็อกการเรียกจากเซิร์ฟเวอร์ หรือหน้าร้านต้องล็อกอินก่อน',
  network: 'เซิร์ฟเวอร์ต่อ suparat.net ไม่ได้เลย — เช็คเน็ต/DNS ฝั่งที่รัน (โหมด local คือเน็ตเครื่องร้าน, production คือเน็ตของ Cloudflare)',
  timeout: `เว็บผังแท้ตอบช้าเกิน ${PSS_TIMEOUT_MS / 1000} วินาที — ลองใหม่ทีหลัง หรือเปิดหน้าคลังภาพช่างค้างไว้แล้วค่อยกดรีเฟรช`,
  not_json: 'เว็บผังแท้ตอบกลับมาไม่ใช่ JSON (มักเป็นหน้า HTML/หน้าล็อกอิน) — โครงสร้างฝั่งต้นทางอาจเปลี่ยน ต้องอัปเดตตัวแกะข้อมูล',
  empty_result: 'ต้นทางตอบสำเร็จแต่ไม่มีข้อมูลรายการนี้ — ลองคำค้นอื่น หรือตรวจว่าเลือกรุ่นรถ/หน้าผังถูกไหม',
  bad_html: 'อ่านหน้าผังจากต้นทางไม่ได้ (ไม่เจอภาพ/พิกัดจิ้ม) — โครงสร้างหน้า PSS ฝั่งเขาอาจเปลี่ยน',
  bad_input: 'ข้อมูลที่ยังไม่ครบ (เช่น ยังไม่ได้เลือกรุ่นรถหรือหน้าผัง)',
};

/** แปลง error อะไรก็ตาม → คำตอบที่บอกเหตุผลตรง ๆ (คงคีย์ `error` เดิมไว้ให้ UI/เทสต์เก่าไม่พัง) */
export function pssFailure(err: any, fallbackMessage: string): {
  error: string;
  reason: PssReason;
  upstreamStatus?: number;
  hint: string;
} {
  const reason: PssReason = err instanceof PssError ? err.reason : 'network';
  const upstreamStatus = err instanceof PssError ? err.upstreamStatus : undefined;
  const detail = err instanceof PssError ? err.message : String(err?.message || err || '');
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
        throw new PssError('timeout', `ต้นทางผังแท้ไม่ตอบใน ${PSS_TIMEOUT_MS / 1000} วินาที (${path})`);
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
    return await res.text();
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
