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
 * เวลาพังจึงมีได้หลายแบบมาก — เน็ตเซิร์ฟเวอร์ออกไม่ได้ / ต้นทางบล็อกบอต (401,403) /
 * เขาย้าย URL (404) / ตอบกลับมาเป็นหน้า HTML แทน JSON / โครงสร้างหน้าเปลี่ยน (อ่าน div.partpic ไม่เจอ)
 * เดิมแอปขึ้นข้อความเดียวว่า "ดึงรุ่นรถจากผังแท้ไม่ได้" จึงเดาทางแก้ไม่ได้เลยว่าพังที่ใคร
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
 * แปลง error ของเซิร์ฟเวอร์ผังแท้ → คำวินิจฉัยภาษาไทย (อ่าน reason ที่ functions/_fiche.ts ส่งมา)
 * @returns {{ verdict: '❌'|'⚠️', headline: string, help: string }}
 */
export function explainFicheError(body, status, stepLabel = '') {
  const reason = String(body?.reason || '');
  const upstream = body?.upstreamStatus ? Number(body.upstreamStatus) : null;
  const message = clip(body?.error || body?.message || '', 160);
  const hint = clip(body?.hint || '', 220);
  const where = stepLabel ? `${stepLabel}: ` : '';

  if (reason === 'timeout') {
    return {
      verdict: '⚠️',
      headline: `${where}ต้นทางผังแท้ตอบช้าเกินกำหนด — โค้ดเรายังทำงาน แต่ suparat.net ค้าง`,
      help: hint || 'ลองใหม่อีกครั้งช่วงอื่น ถ้าค้างบ่อยให้พิจารณาเพิ่มเวลา timeout ใน functions/_fiche.ts (PSS_TIMEOUT_MS)',
    };
  }
  if (reason === 'network') {
    return {
      verdict: '❌',
      headline: `${where}เซิร์ฟเวอร์ต่อ suparat.net ไม่ได้เลย — ยังไม่ทันถึงโค้ดแกะข้อมูล`,
      help: hint || 'โหมด local: เช็คเน็ต/DNS เครื่องร้าน · production: เช็ค outbound ของ Cloudflare (และลอง curl https://www.suparat.net/pssretail/ จากเครื่องอื่น)',
    };
  }
  if (reason === 'upstream_http') {
    if (upstream === 401 || upstream === 403) {
      return {
        verdict: '❌',
        headline: `${where}ต้นทางปฏิเสธการเรียกจากเซิร์ฟเวอร์ (HTTP ${upstream}) — เขาบล็อกบอต หรือต้องล็อกอิน/มี session ก่อน`,
        help: hint || 'ทางแก้ที่เป็นไปได้: ยิง warm-up หน้าแรกเพื่อเก็บ cookie session ก่อนเรียก API, เปลี่ยน User-Agent ให้เหมือนเบราว์เซอร์, หรือขอ Whitelist IP จากต้นทาง',
      };
    }
    if (upstream === 404) {
      return {
        verdict: '❌',
        headline: `${where}ไม่พบปลายทางนี้บนเว็บผังแท้ (HTTP 404) — ต้นทางน่าจะย้าย/เปลี่ยนชื่อ URL`,
        help: hint || 'เปิด https://www.suparat.net/pssretail/ ด้วยมือแล้วดู path ใหม่ จากนั้นแก้ PSS_BASE/ชื่อ path ใน functions/_fiche.ts และ server.ts',
      };
    }
    return {
      verdict: '❌',
      headline: `${where}เว็บผังแท้ตอบ HTTP ${upstream || status || '?'} — ต้นทางมีปัญหา`,
      help: hint || 'รอต้นทางหายแล้วลองใหม่ (ถ้าเป็น 5xx ติดกันนาน แสดงว่าเขาเปลี่ยนระบบ ต้องพอร์ตตัวแกะข้อมูลใหม่)',
    };
  }
  if (reason === 'not_json') {
    return {
      verdict: '❌',
      headline: `${where}ต้นทางตอบกลับมาไม่ใช่ JSON (มักเป็นหน้า HTML/หน้าล็อกอิน) — โครงสร้างฝั่งเขาเปลี่ยน`,
      help: hint || 'ดูตัวอย่างเนื้อหาที่ระบบแนบมาใน hint แล้วอัปเดตตัวแกะข้อมูลใน functions/_fiche.ts ให้ตรงหน้าใหม่',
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
      headline: `${where}อ่านโครงสร้างหน้าผังไม่ได้ — ต้นทางเปลี่ยน markup (หา div.partpic / img#partImage / <area> ไม่เจอ)`,
      help: hint || 'เปิดหน้าผังด้วยมือแล้ว inspect โครงสร้างใหม่ จากนั้นแก้ elementsByClass/elementById ใน functions/_fiche.ts',
    };
  }
  if (reason === 'bad_input') {
    return { verdict: '❌', headline: `${where}คำขอขาดข้อมูล — ${message}`, help: hint || 'เช็คว่าส่ง modelID/pageNo/partNo ครบตามที่ endpoint ต้องการ' };
  }
  if (status === 404) {
    return {
      verdict: '❌',
      headline: `${where}ไม่พบ endpoint นี้บนเซิร์ฟเวอร์ (HTTP 404) — deploy ยังไม่ขึ้น หรือ route ผิด`,
      help: 'รัน npm run cf:check แล้ว deploy ใหม่ (npm run cf:deploy) — โหมด local ให้เช็คว่ารัน npm run dev อยู่',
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
  const hasImage = image.includes(',') && image.length > 1000;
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

async function getJson(url, timeoutMs = 25000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
    const text = await res.text();
    let body = null;
    try {
      body = JSON.parse(text);
    } catch {
      body = { error: `คำตอบไม่ใช่ JSON (ได้ "${clip(text, 90)}")` };
    }
    return { status: res.status, body };
  } catch (err) {
    const msg = String(err?.message || err || '');
    return {
      status: 0,
      body: { error: /abort/i.test(msg) ? `รอคำตอบเกิน ${timeoutMs / 1000} วินาที` : msg, reason: /abort/i.test(msg) ? 'timeout' : 'network' },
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

  process.stdout.write(`\n🧩 ตรวจผังอะไหล่แท้ OEM ทั้งสาย → ${base}\n\n`);

  for (const step of FICHE_STEPS) {
    const stepLabel = step.label;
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

    if (status !== 200) {
      const info = explainFicheError(body, status, stepLabel);
      process.stdout.write(`  ${info.verdict} ${info.headline}  (${ms} ms)\n`);
      if (info.help) process.stdout.write(`        💡 ${info.help}\n`);
      help.push(info.help);
      results.push({ id: step.id, label: stepLabel, ok: false, status, ms, reason: body?.reason || '', error: clip(body?.error || '') });
      broken = broken || info.verdict === '❌';
      continue;
    }

    // ตอบ 200 แล้วต้อง "มีของจริง" ด้วย — ไม่งั้นถือว่าพังเงียบ
    let ok = true;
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
      detail = ok ? `รุ่นย่อย ${variants.length} รายการ` : 'ตอบ 200 แต่ไม่มีรุ่นย่อย';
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
      detail = ok ? `หน้าผัง ${pages.length} หน้า` : 'ตอบ 200 แต่ไม่มีหน้าผัง (โครงสร้างต้นทางน่าจะเปลี่ยน)';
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
      const matches = Array.isArray(body?.matches) ? body.matches : [];
      ok = matches.length > 0;
      detail = ok ? `เบอร์ ${state.partNo} อยู่ในผัง ${matches.length} รุ่น/หน้า` : 'เบอร์นี้ไม่มีผังระบุรุ่น (อาจเป็นอะไหล่ทั่วไป — ไม่ใช่บั๊กเสมอไป)';
      if (!ok) broken = broken; // ยังไม่ถือเป็น ❌ ของทั้งสาย
    }

    process.stdout.write(`  ${ok ? '✅' : '❌'} ${stepLabel} — ${detail}  (${ms} ms)\n`);
    if (!ok && step.id !== 'matches') {
      help.push('ตอบ HTTP 200 แต่ข้อมูลไม่ครบ — ดูคำตอบดิบด้วย: npm run cf:fiche:check -- --json');
      broken = true;
    }
    results.push({ id: step.id, label: stepLabel, ok, status, ms, detail });
  }

  const passed = results.filter((r) => r.ok).length;
  const failed = results.filter((r) => r.ok === false).length;
  const skipped = results.filter((r) => r.skipped).length;
  process.stdout.write(`\nสรุป: ผ่าน ${passed} · พัง ${failed} · ข้าม ${skipped} (จาก ${FICHE_STEPS.length} ขั้น)\n`);
  if (!broken && failed === 0) {
    process.stdout.write('✅ ผังอะไหล่แท้ใช้งานได้ทั้งสายกับเซิร์ฟเวอร์นี้\n\n');
    process.exit(0);
  }
  process.stdout.write('❌ ผังอะไหล่แท้ยังใช้ไม่ได้ — แก้ตามข้อแนะนำข้างบนแล้วรันซ้ำ\n');
  process.stdout.write('   (ฟีเจอร์นี้พึ่งเว็บต้นทาง suparat.net: ถ้า reason เป็น upstream_http/not_json แปลว่าต้องแก้ฝั่งตัวแกะข้อมูลของเรา)\n\n');
  process.exit(1);
}

const invokedDirectly = process.argv[1] && /fiche-live-check\.mjs$/.test(process.argv[1]);
if (invokedDirectly) {
  main().catch((err) => {
    console.error('\nสคริปต์ตรวจพังระหว่างรัน:', err);
    process.exit(1);
  });
}
