#!/usr/bin/env node
/**
 * ตรวจ "ผังอะไหล่แท้ OEM" ทั้งสายกับเซิร์ฟเวอร์จริง — npm run cf:fiche:check
 *
 *   npm run cf:fiche:check                                # ตรวจ production
 *   npm run cf:fiche:check -- --url http://localhost:3000 # ตรวจโหมด Express ในเครื่อง (npm run dev)
 *   npm run cf:fiche:check -- --q "โซ่"                    # เปลี่ยนคำค้นที่ใช้ทดสอบ
 *   npm run cf:fiche:check -- --json                       # ดูคำตอบดิบทุกขั้น
 *
 * ทำไมต้องมี: ฟีเจอร์ผังอะไหล่แท้พึ่งเว็บต้นทาง (suparat.net) ที่เราควบคุมไม่ได้
 * เส้นทางอาจล้มเหลวหลายจุด — network/HTTP จาก upstream, response ไม่ใช่ JSON, HTML ที่ parser อ่านไม่ครบ,
 * หรือ exception ใน runtime; สถานะที่สังเกตได้ไม่ยืนยัน root cause ของ PSS จนกว่าจะตรวจ response จริง
 * เดิมแอปขึ้นข้อความเดียวว่า "ดึงรุ่นรถจากผังแท้ไม่ได้" จึงเดาทางแก้ต่อไม่ได้
 * สคริปต์นี้เดินตามทางที่ช่างใช้จริงทีละขั้น (รุ่นรถ → รุ่นย่อย → หน้าผัง → เปิดผัง 1 หน้า → ค้นราคา → หาผังจากเบอร์)
 * แล้วฟ้องว่าพังที่ขั้นไหน เพราะอะไร และต้องแก้อะไร — รวมทั้งพิสูจน์ว่าขั้นที่ผ่าน "มีข้อมูลจริง" ไม่ใช่ตอบ 200 ว่าง ๆ
 *
 * หมายเหตุตรง ๆ: สคริปต์นี้ต้องรันจากเครื่องที่มีเน็ต (เครื่องเจ้าของร้าน/CI) — แซนด์บ็อกซ์ของผู้ช่วยไม่มีทางออกเน็ต
 */

export const DEFAULT_URL = 'https://motorboy-shop.pages.dev';

/** ลำดับขั้นที่ช่างใช้จริง — พังขั้นไหนคือรู้เลยว่าอะไรเสีย */
export const FICHE_STEPS = [
  { id: 'models', label: '1) รายชื่อรุ่นรถทั้งหมด', path: '/api/parts/fiche/models' },
  { id: 'variants', label: '2) รุ่นย่อย/ปี ของรุ่นที่เลือก', path: (s) => `/api/parts/fiche/variants?modelId=${encodeURIComponent(s.modelId)}` },
  { id: 'pages', label: '3) หน้าผังทั้งหมดของรุ่นย่อย', path: (s) => `/api/parts/fiche/pages?productID=${encodeURIComponent(s.productId)}&brandID=${encodeURIComponent(s.brandId)}&modelID=${encodeURIComponent(s.modelId)}&lineNo=${encodeURIComponent(s.lineNo)}` },
  { id: 'diagram', label: '4) เปิดผัง 1 หน้า (ภาพ + รายการพาร์ท + พิกัดจิ้ม)', path: (s) => `/api/parts/fiche/diagram?productID=${encodeURIComponent(s.productId)}&brandID=${encodeURIComponent(s.brandId)}&modelID=${encodeURIComponent(s.modelId)}&pageNo=${encodeURIComponent(s.pageNo)}` },
  { id: 'search', label: '5) ค้นอะไหล่แท้ตามชื่อ/เบอร์ (ต้องมีราคาแท้)', path: (s) => `/api/parts/fiche/search?q=${encodeURIComponent(s.q)}` },
  { id: 'matches', label: '6) เบอร์นี้ใช้ในผังรุ่นไหนบ้าง', path: (s) => `/api/parts/fiche/matches?productID=${encodeURIComponent(s.productId)}&brandID=${encodeURIComponent(s.brandId)}&partNo=${encodeURIComponent(s.partNo)}` },
];

/** ตัดข้อความยาวให้พอดีจอ */
export function clip(text = '', max = 120) {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/**
 * แปลผลจาก HTTP response ของเซิร์ฟเวอร์ผังแท้เป็นคำวินิจฉัยภาษาไทย
 * status === 0 หมายถึงสคริปต์ตรวจเองยังต่อเซิร์ฟเวอร์เป้าหมายไม่ได้ — ห้ามสรุปแทนว่า API ต่อ suparat.net ไม่ได้
 * @returns {{ verdict: '❌'|'⚠️', headline: string, help: string }}
 */
export function explainFicheError(body, status, stepLabel = '', targetUrl = '') {
  const reason = String(body?.reason || '');
  const upstream = body?.upstreamStatus ? Number(body.upstreamStatus) : null;
  const message = clip(body?.error || body?.message || '', 160);
  const hint = clip(body?.hint || '', 220);
  const where = stepLabel ? `${stepLabel}: ` : '';

  if (Number(status) === 0) {
    const target = clip(targetUrl, 140);
    if (reason === 'checker_timeout') {
      return {
        verdict: '⚠️',
        headline: `${where}ตัวตรวจรอเซิร์ฟเวอร์ที่กำลังตรวจไม่ทัน — ยังไม่มี HTTP response จึงยังระบุสาเหตุของผังไม่ได้`,
        help: `ตรวจ URL เป้าหมาย${target ? ` (${target})` : ''} และการเชื่อมต่อจากเครื่องที่รันสคริปต์; ลองซ้ำจากเครื่อง/runner ที่เข้าถึงเซิร์ฟเวอร์ได้`,
      };
    }
    return {
      verdict: '⚠️',
      headline: `${where}ตัวตรวจต่อเซิร์ฟเวอร์ที่กำลังตรวจไม่ได้ — ยังไม่มี HTTP response จึงยังสรุปไม่ได้ว่า endpoint หรือ suparat.net เสีย`,
      help: `ตรวจ URL เป้าหมาย${target ? ` (${target})` : ''} และ DNS/การออกเน็ตจากเครื่องที่รันสคริปต์; ลองจากเครื่อง/runner ที่เข้าถึงเซิร์ฟเวอร์ได้`,
    };
  }

  if (reason === 'checker_timeout') {
    return {
      verdict: '⚠️',
      headline: `${where}ตัวตรวจได้รับ HTTP ${Number(status) || '?'} แล้ว แต่รออ่าน body ไม่ทัน — response ไม่ครบจึงยังวินิจฉัยข้อมูลไม่ได้`,
      help: hint || 'ลองซ้ำและตรวจเวลา/การอ่าน response จากเครื่องที่รันสคริปต์; อย่าเพิ่งสรุปว่า endpoint เสีย',
    };
  }
  if (reason === 'checker_response_read') {
    return {
      verdict: '⚠️',
      headline: `${where}ตัวตรวจได้รับ HTTP ${Number(status) || '?'} แล้ว แต่อ่าน body ไม่ครบ — ยังแยกไม่ได้ว่าเกิดจาก stream/เครือข่าย/runtime`,
      help: hint || 'ตรวจ response body/เครือข่ายของเครื่องตรวจและลองซ้ำ; status เพียงอย่างเดียวไม่ยืนยัน root cause',
    };
  }
  if (reason === 'checker_not_json') {
    return {
      verdict: '❌',
      headline: `${where}เซิร์ฟเวอร์ที่กำลังตรวจตอบ HTTP ${Number(status) || '?'} แต่ body ไม่ใช่ JSON — ต้องตรวจ response จริงก่อนสรุปสาเหตุ`,
      help: hint || 'ดู snippet ที่ตัวตรวจแสดง แล้วตรวจ URL, Content-Type และ response ของ route/proxy ก่อนแก้ parser',
    };
  }
  if (reason === 'timeout') {
    const statusDetail = upstream ? ` (ได้รับ HTTP ${upstream} ก่อน body เสร็จ)` : '';
    return {
      verdict: '⚠️',
      headline: `${where}คำขอไปเว็บผังแท้ยังไม่เสร็จภายในเวลาที่กำหนด${statusDetail} — ยังแยกไม่ได้ว่า timeout ที่เครือข่ายหรือปลายทาง`,
      help: hint || 'ลองใหม่และเก็บเวลา/status จาก runtime; อย่าเพิ่ม timeout หรือเปลี่ยน parser จนกว่าจะมีหลักฐานเพิ่ม',
    };
  }
  if (reason === 'response_read') {
    return {
      verdict: '❌',
      headline: `${where}runtime ได้ HTTP ${upstream || '?'} จากเว็บผังแท้แล้ว แต่อ่าน body ไม่ครบ — สาเหตุยังไม่ชัดจาก status เพียงอย่างเดียว`,
      help: hint || 'ตรวจ error/เวลาอ่าน response ใน log ของ runtime และเก็บ body/headers จากคำขอที่ทำซ้ำได้ก่อนแก้ parser',
    };
  }
  if (reason === 'network') {
    return {
      verdict: '❌',
      headline: `${where}คำขอจาก runtime ไปเว็บผังแท้ล้มเหลวก่อนมี HTTP response — ยังไม่ทราบว่าเกิดที่ DNS, egress, TLS หรือ connection`,
      help: hint || 'ตรวจ log/runtime, DNS, outbound และ TLS จากสภาพแวดล้อมที่รัน; ผลนี้ยังไม่ยืนยันว่าปลายทางล่ม',
    };
  }
  if (reason === 'upstream_http') {
    if (upstream === 401 || upstream === 403) {
      return {
        verdict: '❌',
        headline: `${where}เว็บต้นทางตอบ HTTP ${upstream} — คำขอนี้ไม่ได้รับอนุญาต; ยังต้องตรวจ response/session/policy ก่อนสรุปสาเหตุ`,
        help: hint || 'ตรวจ body/headers และข้อกำหนด auth/session ของปลายทางจากเครื่องที่เข้าถึงได้ ก่อนเปลี่ยน User-Agent, cookie หรือ IP',
      };
    }
    if (upstream === 404) {
      return {
        verdict: '❌',
        headline: `${where}คำขอไปเว็บผังแท้ได้รับ HTTP 404 — path/ทรัพยากรนี้ไม่พบในคำตอบดังกล่าว แต่ยังยืนยันไม่ได้ว่าต้นทางย้าย URL`,
        help: hint || 'ตรวจ URL/path ที่เรียกและ body จริงจากเครื่องที่เข้าถึงได้ก่อนแก้ PSS_BASE หรือชื่อ path ใน functions/_fiche.ts และ server.ts',
      };
    }
    return {
      verdict: '❌',
      headline: `${where}เว็บผังแท้ตอบ HTTP ${upstream || status || '?'} — มี HTTP response แต่ต้องตรวจ body/headers ก่อนสรุปสาเหตุ`,
      help: hint || 'บันทึก status/body/headers จาก runtime แล้วตรวจตาม response จริง; อย่าเพิ่งสรุปว่าต้นทางล่มหรือ markup เปลี่ยน',
    };
  }
  if (reason === 'not_json') {
    return {
      verdict: '❌',
      headline: `${where}คำตอบจากต้นทางไม่ใช่ JSON — อาจเป็นหน้า HTML/ล็อกอินหรือ response คนละชนิด; ต้องตรวจเนื้อหาจริงก่อนสรุปสาเหตุ`,
      help: hint || 'ดู snippet ในคำตอบ --json แล้วตรวจว่าเป็นหน้าเข้าสู่ระบบ, ข้อความแจ้งเตือน หรือการเปลี่ยนรูปแบบ response ก่อนแก้ parser',
    };
  }
  if (reason === 'invalid_data') {
    return {
      verdict: '❌',
      headline: `${where}ได้รับคำตอบแล้ว แต่รูปทรง/ฟิลด์ที่ระบบต้องใช้ไม่ครบ — ยังยืนยันไม่ได้ว่าเกิดจากข้อมูลต้นทางหรือ parser`,
      help: hint || 'ใช้ --json เก็บคำตอบจริงของ endpoint แล้วเทียบกับฟิลด์ที่ handler อ่าน โดยยังไม่สรุปว่า PSS ล่มหรือเปลี่ยน markup',
    };
  }
  if (reason === 'internal') {
    return {
      verdict: '❌',
      headline: `${where}เซิร์ฟเวอร์เกิดข้อผิดพลาดภายในระหว่างประมวลผล — ไม่ใช่หลักฐานว่า PSS ล่ม`,
      help: hint || 'ตรวจ log ของ runtime และ exception ที่เกิดใน handler ก่อนเปลี่ยนแปลง parser หรือฟันธงต้นทาง',
    };
  }
  if (reason === 'empty_result') {
    return {
      verdict: '⚠️',
      headline: `${where}ต้นทางตอบสำเร็จแต่ไม่มีข้อมูลรายการนี้ — อาจเป็นคำค้น/รุ่นที่ไม่มีในผังจริง`,
      help: hint || 'ลองคำค้นอื่น (เช่น "โซ่", "ผ้าเบรก", "หัวเทียน") หรือเลือกรุ่นรถยอดนิยมอย่าง WAVE/PCX ก่อน',
    };
  }
  if (reason === 'bad_html') {
    return {
      verdict: '❌',
      headline: `${where}ไม่พบภาพผังหรือองค์ประกอบที่ต้องใช้ในคำตอบ — ยังสรุปไม่ได้ว่าเลือกหน้าไม่ตรง, ข้อมูลว่าง หรือ markup เปลี่ยน`,
      help: hint || 'บันทึก HTML ที่ endpoint ได้จริงและตรวจ img#partImage / <area> ก่อนแก้ตัวอ่านหน้าใน functions/_fiche.ts',
    };
  }
  if (reason === 'bad_input') {
    return { verdict: '❌', headline: `${where}คำขอขาดข้อมูล — ${message}`, help: hint || 'เช็คว่าส่ง modelID/pageNo/partNo ครบตามที่ endpoint ต้องการ' };
  }
  if (status === 404) {
    return {
      verdict: '❌',
      headline: `${where}URL ที่ตัวตรวจเรียกตอบ HTTP 404 — route/พาธไม่พบในคำตอบนี้; ยังยืนยันไม่ได้ว่าเป็น deploy หรือชื่อ path`,
      help: 'ตรวจ URL และ path ที่พิมพ์ เทียบ route ใน build/deployment ที่กำลังตรวจ แล้วค่อยตัดสินใจ deploy ใหม่',
    };
  }
  return {
    verdict: '❌',
    headline: `${where}ล้มเหลว (HTTP ${status || '?'}) ${message ? `— ${message}` : ''}`,
    help: hint || 'ดูคำตอบดิบด้วย --json เพื่อเช็คว่าเซิร์ฟเวอร์ตอบอะไรมาแน่ ๆ',
  };
}

/** เลือกรุ่นรถที่จะใช้ทดสอบ: เอารุ่นยอดนิยมในไทยก่อน (มีผังชัวร์) ไม่งั้นเอาตัวแรกของรายการ */
export function pickModel(models = [], prefer = ['WAVE', 'PCX', 'CLICK', 'SCOOPY', 'ADV']) {
  const list = Array.isArray(models) ? models.filter((m) => m && m.id) : [];
  if (list.length === 0) return null;
  for (const word of prefer) {
    const hit = list.find((m) => String(m.name || '').toUpperCase().includes(word));
    if (hit) return hit;
  }
  return list[0];
}

/** สรุปผลขั้น "เปิดผัง 1 หน้า": ต้องมีทั้งภาพ รายการพาร์ท และพิกัดจิ้ม (ขาดอย่างใดอย่างหนึ่ง = ใช้งานจริงไม่ได้) */
export function summarizeDiagram(data) {
  const image = String(data?.imageDataUrl || '');
  const parts = Array.isArray(data?.parts) ? data.parts.length : 0;
  const regions = Array.isArray(data?.regions) ? data.regions.length : 0;
  const hasImage = /^data:image\/[a-z0-9.+-]+(?:;[^,]*)?,/i.test(image) && image.length > 1000;
  const problems = [];
  if (!hasImage) problems.push('ไม่มีภาพผัง (imageDataUrl ว่าง/ไม่ใช่ data URL)');
  if (parts === 0) problems.push('ไม่มีรายการพาร์ทในหน้านี้');
  if (regions === 0) problems.push('ไม่มีพิกัดจิ้ม (แตะเลือกเบอร์บนภาพไม่ได้)');
  return {
    ok: problems.length === 0,
    hasImage,
    parts,
    regions,
    imageKb: hasImage ? Math.round(image.length / 1024) : 0,
    problems,
  };
}

/** สรุปผลขั้นค้นราคา: ต้องมีรายการ และต้องมีราคาแท้จริง (กฎร้าน: ห้ามแต่งราคา) */
export function summarizeSearch(items) {
  const list = Array.isArray(items) ? items : [];
  const withPrice = list.filter((i) => Number(i?.price) > 0).length;
  return {
    ok: list.length > 0 && withPrice > 0,
    count: list.length,
    withPrice,
    sample: list[0] ? clip(`${list[0].partNo || ''} ${list[0].name || ''}`, 60) : '',
    samplePrice: list[0] ? Number(list[0].price) || 0 : 0,
  };
}

/** ผลค้น matches ว่างเป็นข้อสังเกต ไม่ใช่ failure; response ที่ผิด schema ยังคงเป็น failure */
export function summarizeMatches(matches, partNo = '') {
  if (!Array.isArray(matches)) {
    return {
      ok: false,
      warning: false,
      count: 0,
      detail: 'ตอบ HTTP 200 แต่ฟิลด์ matches ไม่ใช่รายการ — ตรวจรูปแบบ response ก่อนสรุป',
    };
  }
  if (matches.length === 0) {
    return {
      ok: false,
      warning: true,
      count: 0,
      detail: `เบอร์ ${partNo} ไม่มีรายการผังที่อ้างถึง (อาจเป็นอะไหล่ทั่วไป — ไม่ยืนยันว่าเป็นบั๊ก)`,
    };
  }
  return {
    ok: true,
    warning: false,
    count: matches.length,
    detail: `เบอร์ ${partNo} อยู่ในผัง ${matches.length} รุ่น/หน้า`,
  };
}

/** นับเฉพาะผลที่ระบุ ok เป็น false ว่า fail; warning/inconclusive/skipped แยกจากกัน */
export function summarizeResults(results = []) {
  const list = Array.isArray(results) ? results : [];
  return {
    passed: list.filter((r) => r?.ok === true).length,
    failed: list.filter((r) => r?.ok === false).length,
    warnings: list.filter((r) => r?.warning === true).length,
    inconclusive: list.filter((r) => r?.inconclusive === true).length,
    skipped: list.filter((r) => r?.skipped === true).length,
  };
}

/** แปลง body ที่สคริปต์ตรวจได้รับ; แยก JSON ที่ผิดรูปออกจาก HTTP 200 แบบข้อมูลว่าง */
export function parseCheckerBody(text) {
  try {
    return { isJson: true, body: JSON.parse(String(text ?? '')) };
  } catch {
    const preview = clip(String(text ?? ''), 90);
    return {
      isJson: false,
      body: {
        reason: 'checker_not_json',
        error: `body ที่ตัวตรวจได้รับไม่ใช่ JSON${preview ? ` (ได้ "${preview}")` : ' (body ว่าง)'}`,
        hint: 'ตรวจ response จริงของ URL เป้าหมาย รวม Content-Type, route และ proxy/CDN ก่อนสรุปสาเหตุ',
      },
    };
  }
}

/** อ่าน args แบบง่าย ๆ (--url --q --json --model) */
export function parseArgs(argv = []) {
  const out = { url: DEFAULT_URL, q: 'โซ่', json: false, model: '' };
  const list = Array.isArray(argv) ? argv : [];
  for (let i = 0; i < list.length; i += 1) {
    const a = String(list[i] || '');
    if (a === '--url') out.url = String(list[++i] || DEFAULT_URL).replace(/\/+$/, '');
    else if (a === '--q') out.q = String(list[++i] || 'โซ่');
    else if (a === '--model') out.model = String(list[++i] || '');
    else if (a === '--json') out.json = true;
    else if (a.startsWith('--url=')) out.url = a.slice(6).replace(/\/+$/, '');
    else if (a.startsWith('--q=')) out.q = a.slice(4);
    else if (a.startsWith('--model=')) out.model = a.slice(8);
  }
  return out;
}

// ---------- รันจริง ----------

export async function getJson(url, timeoutMs = 25000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let responseStatus = 0;
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
    responseStatus = res.status;
    const text = await res.text();
    const { body } = parseCheckerBody(text);
    return { status: responseStatus, body };
  } catch (err) {
    const msg = String(err?.message || err || '');
    const timedOut = ctrl.signal.aborted || /abort/i.test(msg) || err?.name === 'AbortError';
    const reason = timedOut ? 'checker_timeout' : responseStatus > 0 ? 'checker_response_read' : 'checker_network';
    const error = timedOut
      ? responseStatus > 0
        ? `ได้รับ HTTP ${responseStatus} แล้ว แต่ body อ่านไม่เสร็จภายใน ${timeoutMs / 1000} วินาที`
        : `รอเซิร์ฟเวอร์ที่กำลังตรวจเกิน ${timeoutMs / 1000} วินาที`
      : responseStatus > 0
        ? `ได้รับ HTTP ${responseStatus} แล้วแต่อ่าน body ไม่ครบ: ${msg}`
        : msg;
    return {
      status: responseStatus,
      body: { error, reason },
    };
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const base = args.url;
  const state = { q: args.q, modelId: '', productId: '', brandId: '', lineNo: '', pageNo: '', partNo: '' };
  const results = [];
  const help = [];
  let broken = false;
  let checkerUnavailable = false;
  let checkerIncomplete = false;

  process.stdout.write(`\n🧩 ตรวจผังอะไหล่แท้ OEM ทั้งสาย → ${base}\n\n`);

  for (const step of FICHE_STEPS) {
    const stepLabel = step.label;
    if (checkerUnavailable) {
      process.stdout.write(`  ⏭️  ${stepLabel} — ข้าม (เครื่องตรวจยังต่อเซิร์ฟเวอร์เป้าหมายไม่ได้)\n`);
      results.push({ id: step.id, label: stepLabel, skipped: true, reason: 'checker_unavailable' });
      continue;
    }
    // ขั้นที่ต้องใช้ผลจากขั้นก่อน — ถ้าขั้นก่อนพังก็ข้าม (และบอกตรง ๆ ว่าตรวจต่อไม่ได้)
    const needs = {
      variants: () => Boolean(state.modelId),
      pages: () => Boolean(state.modelId),
      diagram: () => Boolean(state.modelId && state.pageNo),
      matches: () => Boolean(state.partNo),
    }[step.id];
    if (needs && !needs()) {
      process.stdout.write(`  ⏭️  ${stepLabel} — ข้าม (ขั้นก่อนหน้าไม่มีข้อมูลให้ใช้ต่อ)\n`);
      results.push({ id: step.id, label: stepLabel, skipped: true });
      continue;
    }
    const path = typeof step.path === 'function' ? step.path(state) : step.path;
    const started = Date.now();
    const { status, body } = await getJson(`${base}${path}`);
    const ms = Date.now() - started;
    if (args.json) process.stdout.write(`\n--- ${step.id} → ${path} (HTTP ${status}, ${ms} ms) ---\n${JSON.stringify(body, null, 2).slice(0, 2500)}\n`);

    if (status === 0) {
      const info = explainFicheError(body, status, stepLabel, base);
      process.stdout.write(`  ${info.verdict} ${info.headline}  (${ms} ms)\n`);
      if (info.help) process.stdout.write(`        💡 ${info.help}\n`);
      help.push(info.help);
      results.push({ id: step.id, label: stepLabel, inconclusive: true, status, ms, reason: body?.reason || '', error: clip(body?.error || '') });
      checkerUnavailable = true;
      continue;
    }

    if (status === 200 && ['checker_timeout', 'checker_response_read'].includes(body?.reason)) {
      const info = explainFicheError(body, status, stepLabel, base);
      process.stdout.write(`  ${info.verdict} ${info.headline}  (${ms} ms)\n`);
      if (info.help) process.stdout.write(`        💡 ${info.help}\n`);
      help.push(info.help);
      results.push({ id: step.id, label: stepLabel, inconclusive: true, status, ms, reason: body.reason, error: clip(body?.error || '') });
      checkerIncomplete = true;
      continue;
    }

    if (body?.reason === 'checker_not_json') {
      const info = explainFicheError(body, status, stepLabel, base);
      process.stdout.write(`  ${info.verdict} ${info.headline}  (${ms} ms)\n`);
      if (info.help) process.stdout.write(`        💡 ${info.help}\n`);
      help.push(info.help);
      results.push({ id: step.id, label: stepLabel, ok: false, status, ms, reason: body.reason, error: clip(body?.error || '') });
      broken = true;
      continue;
    }

    if (status !== 200) {
      const info = explainFicheError(body, status, stepLabel, base);
      process.stdout.write(`  ${info.verdict} ${info.headline}  (${ms} ms)\n`);
      if (info.help) process.stdout.write(`        💡 ${info.help}\n`);
      help.push(info.help);
      results.push({ id: step.id, label: stepLabel, ok: false, status, ms, reason: body?.reason || '', error: clip(body?.error || '') });
      broken = broken || info.verdict === '❌';
      continue;
    }

    // ตอบ 200 แล้วต้อง "มีของจริง" ด้วย — ไม่งั้นถือว่าพังเงียบ
    let ok = true;
    let warning = false;
    let detail = '';
    if (step.id === 'models') {
      const models = Array.isArray(body?.models) ? body.models : [];
      ok = models.length > 0;
      detail = ok ? `รุ่นรถ ${models.length} รุ่น` : 'ตอบ 200 แต่ไม่มีรุ่นรถเลย';
      const chosen = args.model ? models.find((m) => String(m.name || '').includes(args.model)) || pickModel(models) : pickModel(models);
      if (chosen) {
        state.modelId = String(chosen.id);
        detail += ok ? ` · ทดสอบด้วย "${clip(chosen.name, 30)}" (id ${state.modelId})` : '';
      } else {
        ok = false;
        detail = 'เลือกรุ่นรถที่จะทดสอบต่อไม่ได้';
      }
    } else if (step.id === 'variants') {
      const variants = Array.isArray(body?.variants) ? body.variants : [];
      ok = variants.length > 0;
      detail = ok ? `รุ่นย่อย ${variants.length} รายการ` : 'ตอบ 200 แต่ไม่พบรายการรุ่นย่อย — ต้องตรวจ HTML จริงก่อนสรุปสาเหตุ';
      const v = variants[0];
      if (v) {
        state.productId = String(v.productId || '');
        state.brandId = String(v.brandId || '');
        state.modelId = String(v.modelId || state.modelId);
        state.lineNo = String(v.lineNo || '');
        detail += ok ? ` · ใช้ "${clip(v.name, 24)}${v.year ? ` ปี ${v.year}` : ''}"` : '';
      }
    } else if (step.id === 'pages') {
      const pages = Array.isArray(body?.pages) ? body.pages : [];
      ok = pages.length > 0 && pages.some((p) => Number(p.pageNo) > 0);
      detail = ok ? `หน้าผัง ${pages.length} หน้า` : 'ตอบ 200 แต่ไม่พบรายการหน้าผังที่อ่านได้ — ตรวจ HTML จริงก่อนสรุปสาเหตุ';
      const first = pages.find((p) => Number(p.pageNo) > 0);
      if (first) state.pageNo = String(first.pageNo);
    } else if (step.id === 'diagram') {
      const d = summarizeDiagram(body);
      ok = d.ok;
      detail = d.ok
        ? `ภาพ ${d.imageKb} KB · พาร์ท ${d.parts} รายการ · พิกัดจิ้ม ${d.regions} จุด (แตะเลือกเบอร์บนภาพได้)`
        : d.problems.join(' · ');
    } else if (step.id === 'search') {
      const d = summarizeSearch(body?.items);
      ok = d.ok;
      detail = d.ok ? `เจอ ${d.count} รายการ (มีราคาแท้ ${d.withPrice}) · ตัวอย่าง ${d.sample} ฿${d.samplePrice.toLocaleString('th-TH')}` : d.count === 0 ? 'ค้นแล้วไม่เจอรายการเลย' : `เจอ ${d.count} รายการแต่ไม่มีราคาแท้สักตัว (ใช้คิดบิลไม่ได้)`;
      const first = (body?.items || []).find((i) => i && i.partNo);
      if (first) {
        state.partNo = String(first.partNo);
        state.productId = String(first.productId || state.productId);
        state.brandId = String(first.brandId || state.brandId);
      }
    } else if (step.id === 'matches') {
      const d = summarizeMatches(body?.matches, state.partNo);
      ok = d.ok;
      warning = d.warning;
      detail = d.detail;
    }

    const verdict = warning ? '⚠️' : ok ? '✅' : '❌';
    process.stdout.write(`  ${verdict} ${stepLabel} — ${detail}  (${ms} ms)\n`);
    if (!ok && !warning) {
      help.push('ตอบ HTTP 200 แต่ข้อมูลไม่ครบ — ดูคำตอบดิบด้วย: npm run cf:fiche:check -- --json');
      broken = true;
    }
    results.push({ id: step.id, label: stepLabel, ...(warning ? { warning: true } : { ok }), status, ms, detail });
  }

  const { passed, failed, warnings, inconclusive, skipped } = summarizeResults(results);
  process.stdout.write(`\nสรุป: ผ่าน ${passed} · พัง ${failed}${warnings ? ` · ข้อสังเกต ${warnings}` : ''}${inconclusive ? ` · ตรวจไม่ได้ ${inconclusive}` : ''} · ข้าม ${skipped} (จาก ${FICHE_STEPS.length} ขั้น)\n`);
  if (checkerUnavailable) {
    process.stdout.write('⚠️ ยังวินิจฉัยไม่ได้: เครื่องตรวจเข้าไม่ถึงเซิร์ฟเวอร์เป้าหมาย จึงยังไม่มีหลักฐานว่า endpoint หรือเว็บต้นทางผังแท้เสีย\n\n');
    process.exitCode = 2;
    return;
  }
  if (checkerIncomplete && !broken && failed === 0) {
    process.stdout.write('⚠️ ตัวตรวจได้รับ HTTP response แต่ body บางขั้นอ่านไม่ครบ — ผลจึงยังไม่พอวินิจฉัย endpoint\n\n');
    process.exitCode = 2;
    return;
  }
  if (!broken && failed === 0) {
    process.stdout.write(warnings
      ? '✅ ขั้นตรวจหลักผ่าน — matches ไม่มีผลลัพธ์ แต่เป็นข้อสังเกตที่ไม่บล็อกการตรวจ\n\n'
      : '✅ ผังอะไหล่แท้ใช้งานได้ทั้งสายกับเซิร์ฟเวอร์นี้\n\n');
    process.exit(0);
  }
  process.stdout.write('❌ ผังอะไหล่แท้ยังใช้ไม่ได้ — แก้ตามข้อแนะนำข้างบนแล้วรันซ้ำ\n');
  process.stdout.write('   (reason บอกสิ่งที่เซิร์ฟเวอร์สังเกตได้เท่านั้น: upstream_http มี status จากต้นทาง, ส่วน not_json/invalid_data/bad_html ต้องตรวจ response จริงก่อนตัดสินใจแก้ parser)\n\n');
  process.exit(1);
}

const invokedDirectly = process.argv[1] && /fiche-live-check\.mjs$/.test(process.argv[1]);
if (invokedDirectly) {
  main().catch((err) => {
    console.error('\nสคริปต์ตรวจพังระหว่างรัน:', err);
    process.exit(1);
  });
}
