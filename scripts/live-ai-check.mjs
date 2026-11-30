#!/usr/bin/env node
/**
 * ตรวจว่าสาย AI บน production พร้อมแค่ไหน — npm run cf:ai:check
 *
 *   npm run cf:ai:check                          # ตรวจ https://motorboy-shop.pages.dev
 *   npm run cf:ai:check -- --url http://localhost:3000   # ตรวจเครื่องตัวเอง (รัน npm run dev ไว้)
 *   npm run cf:ai:check -- --json                # ดูคำตอบดิบของ /api/health
 *
 * ทำไมต้องมี: แดชบอร์ด Cloudflare ล็อกหน้า Bindings ไว้ ("Bindings for this project are being
 * managed through wrangler.toml") จึงดูจากในเว็บไม่ได้ว่า Workers AI ผูกไว้จริงหรือเปล่า —
 * ต้องถามจาก endpoint ของแอปเอง (`/api/health` → workersAiReady) ซึ่งเป็นความจริงตอนรัน ไม่ใช่ค่าในไฟล์
 *
 * สคริปต์นี้ไม่รับ/ไม่ส่งคีย์ใด ๆ ทั้งสิ้น (อ่านแค่สถานะที่เซิร์ฟเวอร์ตั้งใจเปิดเผย)
 */

export const DEFAULT_URL = 'https://motorboy-shop.pages.dev';

// ---------- ตรรกะบริสุทธิ์ (เทสต์ได้โดยไม่ต้องมีเน็ต) ----------

/** ตัดข้อความยาวให้พอดีจอ */
export function clip(text = '', max = 110) {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/**
 * แปลงคำตอบ /api/health เป็นบรรทัดวินิจฉัยภาษาไทย
 * @returns {{ ok: boolean, headline: string, lines: string[], help: string[] }}
 */
export function explainHealth(health) {
  const lines = [];
  const help = [];
  if (!health || typeof health !== 'object') {
    return {
      ok: false,
      headline: '❌ /api/health ไม่ได้ตอบ JSON ที่อ่านได้',
      lines: [],
      help: ['เช็กว่า deploy ล่าสุดสำเร็จ (npm run cf:check) และ URL ถูกต้อง'],
    };
  }

  // ทั้งสองรันไทม์ (Cloudflare Pages Functions และ Express ในเครื่อง) ซ่อนข้อมูล AI ไว้ใต้คีย์ "ai"
  // — อ่านจากตรงนั้นก่อน แล้วค่อยถอยมาอ่านระดับบนเผื่อรูปตอบเก่า
  const ai = health.ai && typeof health.ai === 'object' ? health.ai : health;
  const runtime = String(health.runtime || '');
  // โหมดเครื่องตัวเอง (Express) ไม่มี Workers AI อยู่แล้ว และเซิร์ฟเวอร์จะส่งเหตุผลมาใน workersAiNote
  const localMode = Boolean(ai.workersAiNote) || runtime.includes('express');
  if (runtime) lines.push(`ℹ️  รันไทม์: ${runtime}`);

  // 1) Workers AI — ชั้นที่ 2 ของแคสเคด (ฟรี ไม่ต้องมีคีย์) ต้องมี binding `[ai]` ใน wrangler.toml
  if (ai.voice && Array.isArray(ai.voice.stt)) {
    lines.push(`🎙️ สายเสียง: ถอดเสียง = ${ai.voice.stt.join(' → ')} · พูดตอบ = ${ai.voice.tts || '-'} · ทางด่วนคำสั่ง = ${ai.voice.commandFastPath || '-'}`);
  }
  if (ai.workersAiReady === true) {
    lines.push('✅ Workers AI พร้อม (binding AI ผูกไว้จริงตอนรัน) — แคสเคดชั้นที่ 2 ใช้ได้จริง ไม่ต้องมีคีย์');
  } else if (localMode) {
    lines.push(`ℹ️  Workers AI ไม่มีในโหมดนี้ — ${clip(ai.workersAiNote || 'รันในเครื่องตัวเอง (Express) จึงไม่มี Workers AI', 150)}`);
  } else {
    lines.push('❌ Workers AI ไม่พร้อม — env.AI เป็น undefined ตอนรันจริง แคสเคดจะข้ามชั้น 2 ไปชั้น 3 เสมอ');
    help.push(
      'แก้ Workers AI: เพิ่มใน wrangler.toml →  [ai]  และ  binding = "AI"  แล้ว deploy ใหม่ (npm run cf:deploy)\n' +
        '         เพิ่มในแดชบอร์ดไม่ได้เพราะ Cloudflare ล็อกไว้: "Bindings for this project are being managed through wrangler.toml"\n' +
        '         ตรวจซ้ำหลัง deploy: npm run cf:ai:check → บรรทัดนี้ต้องกลายเป็น ✅',
    );
  }

  // 2) คีย์ Gemini — บอกตรง ๆ ว่าคำขอถัดไปจะใช้คีย์จากไหน (ไม่เคยแสดงตัวคีย์ มีแต่ค่าปกปิด)
  const keySource = ai.geminiKeySource || (ai.clientKeyReceived ? 'client' : ai.geminiKeyConfigured ? 'server' : '');
  const masked = ai.geminiKeyMasked ? ` · ${clip(ai.geminiKeyMasked, 24)}` : '';
  if (keySource === 'client') {
    lines.push(`✅ Gemini จะใช้คีย์จากเครื่องนี้ (ตั้งในแอป → ตั้งค่า > เชื่อมต่อ AI)${masked} — คีย์ไม่ถูกเก็บบนเซิร์ฟเวอร์`);
  } else if (keySource === 'server') {
    lines.push(`✅ Gemini จะใช้คีย์ของเซิร์ฟเวอร์ (Cloudflare secret)${masked}`);
  } else {
    lines.push('⚠️  ไม่มีคีย์ Gemini ทั้งของเครื่องและของเซิร์ฟเวอร์ — งานเฉพาะทาง (เงิน/ราคา/EV/รูป/เรื่องร้าน) จะตอบจากเครื่องร้าน (Local-0.1) ส่วนงานคุยทั่วไปยังมี Workers AI + ชุดสำรองไม่ใช้คีย์');
    help.push('อยากให้ตอบแม่นขึ้น: npm run cf:secret:gemini → npm run cf:deploy (หรือใส่คีย์ในแอป → ตั้งค่า > เชื่อมต่อ AI เฉพาะเครื่องนั้น)');
  }
  if (ai.geminiAuthBlocked) {
    lines.push('⚠️  เซิร์ฟเวอร์รายงานว่าคีย์ Gemini ถูกปฏิเสธ (geminiAuthBlocked) — คีย์อาจหมดโควต้าหรือถูกระงับ');
    help.push('ตรวจคีย์ที่ https://aistudio.google.com/app/apikey · ถ้าเคยหลุดให้ revoke แล้วสร้างใหม่เสมอ');
  }

  // 3) ชั้นที่เหลือในแคสเคด — อ่านจากตารางที่เซิร์ฟเวอร์ส่งมา ไม่เดาเอง
  const cascade = Array.isArray(ai.cascade) ? ai.cascade : [];
  if (cascade.length > 0) {
    const ready = cascade.filter((t) => t.ready).map((t) => t.id);
    const notReady = cascade.filter((t) => !t.ready).map((t) => t.id);
    lines.push(`ℹ️  ชั้นที่พร้อม: ${ready.join(', ') || '(ไม่มี)'}${notReady.length ? ` · ยังไม่พร้อม: ${notReady.join(', ')}` : ''}`);
    lines.push(`ℹ️  ลำดับการใช้จริง: ${clip(ai.chain || '(เซิร์ฟเวอร์ไม่ได้ส่งมา)', 90)} · เพดานเวลารวม ${ai.totalBudgetMs ?? '?'} ms`);
  } else {
    lines.push('ℹ️  คำตอบนี้ไม่มีตารางแคสเคด (โหมด Express ในเครื่อง) — ดูของจริงบน production: npm run cf:ai:check');
  }

  // 4) แผนก AI — แยกงานให้ตัวที่เก่งจริงทำ (ดู src/lib/aiDepartments.ts) ตารางนี้สร้างจาก
  //    ความสามารถจริงของรันไทม์นั้น ๆ จึงบอกว่า "ร้านจะเจออะไรจริง" ไม่ใช่ภาพในอุดมคติ
  const departments = Array.isArray(ai.departments) ? ai.departments : [];
  if (departments.length > 0) {
    lines.push(`ℹ️  แผนก AI ${departments.length} แผนก — งานไหนให้ใครตอบก่อน:`);
    for (const d of departments) {
      lines.push(`      ${d.emoji || '•'} ${clip(d.name || d.id, 44)} → ${clip(d.plan || '—', 58)}${d.localFirst ? ' (ถามเครื่องก่อน)' : ''}`);
    }
    // กติกาความปลอดภัยของแผนก: งานเงิน/ราคา/EV/รูป/ข้อมูลร้าน ต้องไม่ดึงแชทสาธารณะเข้ามาเด็ดขาด
    const noPublic = { money: 'บัญชี (ออกบิล/สต็อก)', estimate: 'ประเมินราคา', ev: 'รถไฟฟ้า', vision: 'ดูรูป/คลิป', shop: 'ข้อมูลในร้าน' };
    for (const d of departments) {
      if (noPublic[d.id] && String(d.plan || '').includes('public-ai')) {
        lines.push(`❌ แผนก${noPublic[d.id]} ดึง "แชทสาธารณะ" กลับเข้ามาในแผน — เสี่ยงเดาราคา/ปนสเปค EV/อ่านรูปไม่ได้/ข้อมูลร้านหลุดออกนอก`);
        help.push(`ตรวจ src/lib/aiDepartments.ts → tierOrder และ notUsed ของแผนก \`${d.id}\` แล้วรัน npm run test:dept`);
      }
    }
  } else {
    lines.push('ℹ️  คำตอบนี้ยังไม่มีตารางแผนก AI — เป็น deploy รุ่นก่อนแยกแผนก (อัปเดตโค้ดแล้ว deploy ใหม่)');
  }

  // 5) ชั้นออฟไลน์สุดท้าย (Local-0.1 ภาษาอีสาน) — ต้องพร้อมเสมอ เพราะอยู่ในโค้ดฝั่งเว็บ
  if (ai.offline?.ready === true) {
    lines.push(`✅ ชั้นสุดท้ายพร้อมเสมอ: ${clip(ai.offline.id || 'offline-isan', 30)} / ${clip(ai.offline.model || '', 20)} (${clip(ai.offline.language || 'th', 20)}) — เน็ตหลุดหรือโควต้าหมดก็ยังตอบได้ ไม่เดามั่ว`);
  } else if (ai.offline) {
    lines.push('❌ ชั้นออฟไลน์ (Local-0.1) ไม่พร้อม — ร้านจะไม่มีคำตอบสำรองตอนทุกชั้นข้างบนล่ม');
    help.push('ตรวจ src/lib/offlineIsanAi.ts แล้วรัน npm run test:cf / test:ev');
  }

  const bad = lines.filter((l) => l.startsWith('❌')).length;
  const warn = lines.filter((l) => l.startsWith('⚠️')).length;
  const headline = bad > 0
    ? `❌ สาย AI ยังไม่ครบ — เจอ ${bad} ปัญหา${warn ? ` + ${warn} คำเตือน` : ''}`
    : warn > 0
      ? `⚠️  สาย AI ใช้ได้ (มี ${warn} คำเตือน)`
      : '✅ สาย AI พร้อมครบทุกชั้น';
  return { ok: bad === 0, headline, lines, help };
}

// ---------- การทำงานจริง ----------

/** อ่าน flag จาก argv — npm ส่ง "--" มาคั่น จึงต้องกรองทิ้ง */
export function parseArgs(argv = []) {
  const args = (Array.isArray(argv) ? argv : []).filter((a) => typeof a === 'string' && a !== '--');
  let url = DEFAULT_URL;
  let asJson = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--json') asJson = true;
    else if (a.startsWith('--url=')) url = a.slice(6);
    else if (a === '--url' && args[i + 1]) url = args[++i];
  }
  return { url: String(url || DEFAULT_URL).replace(/\/+$/, ''), asJson };
}

async function getJson(url) {
  const res = await fetch(url, { headers: { accept: 'application/json', 'cache-control': 'no-cache' } });
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = null;
  }
  return { status: res.status, data, text };
}

async function main() {
  const { url, asJson } = parseArgs(process.argv.slice(2));
  process.stdout.write(`\n🩺 ตรวจสาย AI ของ ${url}\n`);

  let health;
  try {
    const res = await getJson(`${url}/api/health`);
    process.stdout.write(`   GET /api/health → HTTP ${res.status}\n`);
    if (!res.data) {
      process.stdout.write(`   ❌ คำตอบไม่ใช่ JSON: ${clip(res.text, 160)}\n\n`);
      process.exit(1);
    }
    health = res.data;
  } catch (err) {
    process.stdout.write(`\n❌ ยิงไปที่ ${url} ไม่สำเร็จ: ${err?.message || err}\n`);
    process.stdout.write('   • ถ้าเป็น http://localhost:3000 → รัน npm run dev ก่อน\n');
    process.stdout.write('   • ถ้าเป็น production → เช็กเน็ตเครื่องนี้ และดูว่า deploy ล่าสุดสำเร็จไหม\n\n');
    process.exit(1);
  }

  if (asJson) process.stdout.write(`${JSON.stringify(health, null, 2)}\n`);

  const verdict = explainHealth(health);
  process.stdout.write(`\n   ${verdict.headline}\n`);
  for (const line of verdict.lines) process.stdout.write(`   ${line}\n`);

  // สถานะชุดสำรองไม่ใช้คีย์ (Pollinations/DuckDuckGo) — คนละ endpoint
  try {
    const pub = await getJson(`${url}/api/public-ai/status`);
    if (pub.data) {
      const providers = Array.isArray(pub.data.providers) ? pub.data.providers : [];
      const ready = providers.filter((p) => p.reachable).map((p) => p.id || p.name);
      process.stdout.write(
        providers.length > 0
          ? `   ℹ️  ชุดสำรองไม่ใช้คีย์: ${ready.length > 0 ? `พร้อม ${ready.join(', ')}` : 'ยังไม่พร้อมสักตัว'} (จาก ${providers.length} ตัว)\n`
          : `   ℹ️  /api/public-ai/status ตอบมาแต่ไม่มีตาราง providers\n`,
      );
    }
  } catch {
    process.stdout.write('   ⚠️  ตรวจ /api/public-ai/status ไม่ได้ (ข้าม — ไม่กระทบผลข้างบน)\n');
  }

  if (verdict.help.length > 0) {
    process.stdout.write('\n   💡 วิธีแก้:\n');
    for (const h of verdict.help) process.stdout.write(`      • ${h}\n`);
  }
  process.stdout.write('\n');
  process.exit(verdict.ok ? 0 : 1);
}

const invokedDirectly = process.argv[1] && /live-ai-check\.mjs$/.test(process.argv[1]);
if (invokedDirectly) {
  main().catch((err) => {
    process.stdout.write(`\n❌ สคริปต์ตรวจพังระหว่างรัน: ${err?.message || err}\n\n`);
    process.exit(1);
  });
}
