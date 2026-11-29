#!/usr/bin/env node
/**
 * ตรวจว่าใบรับรอง BigGo Open API ที่ตั้งไว้บน Cloudflare Pages "ใช้ได้จริง" ไหม
 *
 *   npm run cf:biggo:check                       # ใช้รูปโลโก้ใน repo เป็นรูปทดสอบ (ไม่ต้องเตรียมอะไร)
 *   npm run cf:biggo:check -- รูปอะไหล่.jpg       # ใช้รูปจริงของร้าน (ได้ผลค้นที่มีความหมาย)
 *   npm run cf:biggo:check -- --url http://localhost:3000   # ยิงเครื่องตัวเอง (รัน npm run dev ไว้)
 *
 * ทำไมต้องมี: `configured: true` จาก GET /api/parts/biggo บอกแค่ว่า **มีค่า secret อยู่** —
 * ไม่ได้แปลว่า client_id/client_secret คู่นั้นขอโทเคนจาก BigGo ผ่านจริง
 * สคริปต์นี้ยิงสายจริงครบวงจร: ขอโทเคน → อัปโหลดรูป → ค้นด้วยรูป (เหมือนปุ่ม "📷 ถ่ายรูปอะไหล่" ในแอป)
 * แล้วแปลคำตอบเป็นภาษาไทยว่าผ่าน/ไม่ผ่านเพราะอะไร พร้อมบอกทางแก้
 *
 * ความปลอดภัย: ไม่รับและไม่พิมพ์ค่าใบรับรองเลย (ค่าอยู่กับ Cloudflare เท่านั้น) · ไม่เขียนไฟล์ใด ๆ
 */
import { existsSync, readFileSync } from 'node:fs';
import { extname } from 'node:path';

export const DEFAULT_URL = 'https://motorboy-shop.pages.dev';
export const DEFAULT_IMAGE = 'public/icons/icon-192.png';
export const ENDPOINT = '/api/parts/biggo/search';
/** ฝั่งเซิร์ฟเวอร์ปฏิเสธรูปที่ decode แล้วเกิน 2 MB (too_large / 413) — เตือนก่อนส่งให้เสียเที่ยว */
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
export const MIME_BY_EXT = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

// ---------- ตรรกะบริสุทธิ์ (เทสต์ได้โดยไม่ต้องมีเน็ต) ----------

/** ตัดข้อความยาวให้พออ่านในเทอร์มินัล */
export function clip(text = '', max = 90) {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/** หยิบตัวอย่างสินค้า 3 รายการแรกแบบไม่ยาวเกินจอ */
export function sampleItems(items = []) {
  return (Array.isArray(items) ? items : []).slice(0, 3).map((it) => ({
    name: clip(it?.name || it?.title || '(ไม่มีชื่อ)', 60),
    price: it?.price ?? it?.lowestPrice ?? null,
    shop: clip(it?.shop?.name || it?.merchant || '', 30),
    url: clip(it?.url || it?.link || '', 60),
  }));
}

/**
 * แปลงคำตอบจาก POST /api/parts/biggo/search เป็นคำวินิจฉัยภาษาไทย
 * @returns {{ ok: boolean, headline: string, hint: string, sample: any[] }}
 */
export function explainBiggoResult(data) {
  const message = clip(data?.message || '', 160);
  const items = Array.isArray(data?.items) ? data.items : [];

  if (data?.ok === true) {
    if (items.length > 0) {
      return {
        ok: true,
        headline: `✅ ใบรับรองใช้ได้จริง — BigGo ตอบสินค้ากลับมา ${items.length} รายการ${data?.cached ? ' (จากแคช 10 นาที)' : ''}`,
        hint: 'เปิดใช้ในแอปได้เลย: คลังภาพช่าง → แท็บตลาด → 📷 ถ่ายรูปอะไหล่ → ดูราคาจริงทั้งตลาด',
        sample: sampleItems(items),
      };
    }
    return {
      ok: true,
      headline: '🟡 ใบรับรองผ่าน (ขอโทเคน + อัปโหลดรูปสำเร็จ) แต่ BigGo ไม่เจอของที่ตรงกับรูปนี้',
      hint:
        'ถ้าส่งรูปโลโก้/รูปทดสอบไปเป็นเรื่องปกติ — ลองใหม่ด้วยรูปอะไหล่จริงของร้าน (ถ่ายให้เต็มเฟรม พื้นหลังเรียบ)\n' +
        '   ระบบจงใจไม่เดา/ไม่แต่งราคาขึ้นมาเอง จึงตอบรายการว่างแทนการมั่วผล',
      sample: [],
    };
  }

  const byReason = {
    not_configured: {
      headline: '❌ Functions ยังไม่เห็นใบรับรอง (BIGGO_CLIENT_ID / BIGGO_CLIENT_SECRET ว่างอยู่)',
      hint:
        'ตั้งด้วย npm run cf:secret:biggo แล้ว **deploy ใหม่หนึ่งรอบ** (npm run cf:deploy)\n' +
        '   เพราะ Pages ผูก secret ตอน deploy — ค่าที่ตั้งหลัง deploy เดิมจะยังไม่มีผล',
    },
    auth: {
      headline: '❌ ใบรับรองไม่ผ่าน — BigGo ปฏิเสธ client_id/client_secret (ผิด, วางสลับช่อง, หรือหมดอายุ)',
      hint:
        'ไปสร้างใบรับรองใหม่: https://account.biggo.com → ใบรับรองความปลอดภัย (Certificate) → สร้างใบรับรอง\n' +
        '   แล้วรัน npm run cf:secret:biggo ใหม่ (สคริปต์จะกันกรณีวางค่าเดียวกันสองช่องให้) → npm run cf:deploy',
    },
    bad_image: {
      headline: '❌ รูปที่ส่งไปอ่านไม่ได้ (ไม่ใช่ไฟล์รูป หรือไฟล์เสีย)',
      hint: 'ใช้รูป jpg/png/webp จริง — ถ้าถ่ายจากมือถือแล้วส่งผ่านไลน์ รูปอาจถูกเปลี่ยนสกุล/ตัดหัวไฟล์',
    },
    too_large: {
      headline: '❌ รูปใหญ่เกินเพดาน 2 MB (ฝั่งเซิร์ฟเวอร์ปฏิเสธก่อนยิงออกนอก เพื่อไม่ให้เปลืองโควตา)',
      hint:
        'ย่อรูปก่อน หรือใช้ปุ่ม "📷 ถ่ายรูปอะไหล่" ในแอป ซึ่งย่อให้เองอัตโนมัติ (ด้านยาวสุด 1024px · JPEG q0.82)',
    },
    bad_request: {
      headline: '❌ คำขอไม่ถูกรูปแบบ (body ไม่ใช่ JSON หรือขาด field "image")',
      hint: 'เช็กคำสั่ง curl ว่าใส่ -H "content-type: application/json" และ body เป็น {"image":"<base64>"}',
    },
    upstream: {
      headline: '❌ BigGo ตอบกลับมาแบบที่ไคลเอนต์ทางการไม่รู้จัก (อาจเปลี่ยนสเปก หรือโควตา/สิทธิ์ของใบรับรองมีปัญหา)',
      hint: 'ลองใหม่ใน 1-2 นาที · ถ้ายังเป็นที่เดิม ให้เช็กหน้าใบรับรองว่ายัง active ไหม แล้วบอกผลลัพธ์มาทางแชต',
    },
    bad_response: {
      headline: '❌ คำตอบจาก BigGo ไม่ใช่ JSON ที่อ่านได้ (มักเจอตอนมีพร็อกซี/ไฟร์วอลล์กลางทางมาตอบแทน)',
      hint: 'ถ้ารันในร้านผ่านพร็อกซี ให้ลองนอกพร็อกซี หรือยิงใส่ https://motorboy-shop.pages.dev ตรง ๆ',
    },
    network: {
      headline: '❌ เซิร์ฟเวอร์ของเราออกไปถึง BigGo ไม่ได้ (เน็ต/DNS ฝั่ง Cloudflare หรือ BigGo ล่มชั่วคราว)',
      hint: 'ไม่ใช่ปัญหาที่ใบรับรอง — รอสักครู่แล้วลองใหม่ ถ้าเป็นนานให้เช็ก status ของ BigGo',
    },
  };
  const found = byReason[data?.reason];
  if (found) return { ok: false, headline: found.headline, hint: found.hint, sample: [] };
  return {
    ok: false,
    headline: `❌ ไม่สำเร็จ (reason: ${data?.reason || 'ไม่ระบุ'})`,
    hint: `${message ? `${message} · ` : ''}ดูคำตอบเต็มด้วยการเติม --json ต่อท้ายคำสั่ง แล้วส่งข้อความนั้นมาทางแชต (ห้ามส่งค่าใบรับรองมา)`, 
    sample: [],
  };
}

// ---------- การทำงานจริง ----------

/** อ่าน flag จาก argv — npm ส่ง "--" มาคั่นตอนใช้ `npm run cf:biggo:check -- <รูป>` จึงต้องกรองทิ้ง */
export function parseArgs(argv = []) {
  const args = (Array.isArray(argv) ? argv : []).filter((a) => typeof a === 'string' && a !== '--');
  let url = DEFAULT_URL;
  let limit = 5;
  let asJson = false;
  const rest = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--json') asJson = true;
    else if (a.startsWith('--url=')) url = a.slice(6);
    else if (a === '--url' && args[i + 1]) url = args[++i];
    else if (a.startsWith('--limit=')) limit = Number(a.slice(8)) || 5;
    else if (a.startsWith('-')) continue; // flag ที่ไม่รู้จัก — ข้ามไปดีกว่าทำให้คำสั่งพัง
    else rest.push(a);
  }
  return { url: String(url || DEFAULT_URL).replace(/\/+$/, ''), image: rest[0] || DEFAULT_IMAGE, limit, asJson };
}

async function main() {
  const { url, image, limit, asJson } = parseArgs(process.argv.slice(2));

  if (!existsSync(image)) {
    process.stdout.write(`\n❌ ไม่เจอไฟล์รูป "${image}"\n`);
    process.stdout.write(`   ใส่ทางของรูปต่อท้ายคำสั่ง เช่น: npm run cf:biggo:check -- ~/Pictures/โช๊คอัพ.jpg\n\n`);
    process.exit(1);
  }
  const buf = readFileSync(image);
  const mime = MIME_BY_EXT[extname(image).toLowerCase()] || 'image/jpeg';
  process.stdout.write(`\n🔎 ตรวจใบรับรอง BigGo ผ่าน ${url}${ENDPOINT}\n`);
  process.stdout.write(`   รูปทดสอบ: ${image} · ${(buf.length / 1024).toFixed(0)} KB · ${mime}\n`);
  if (buf.length > MAX_IMAGE_BYTES) {
    process.stdout.write(`   ⚠️  รูปใหญ่กว่าเพดาน ${MAX_IMAGE_BYTES / 1024 / 1024} MB — เซิร์ฟเวอร์จะตอบ too_large ให้ย่อรูปก่อน\n\n`);
    process.exit(1);
  }

  let data;
  try {
    const res = await fetch(`${url}${ENDPOINT}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ image: buf.toString('base64'), mime, limit }),
    });
    data = await res.json();
    process.stdout.write(`   HTTP ${res.status}\n`);
  } catch (err) {
    process.stdout.write(`\n❌ ยิงไปที่ ${url} ไม่สำเร็จ: ${err?.message || err}\n`);
    process.stdout.write('   • ถ้าเป็น http://localhost:3000 → รัน npm run dev ก่อน\n');
    process.stdout.write('   • ถ้าเป็น production → เช็กว่าเน็ตออกได้ และ deploy ล่าสุดสำเร็จ (npm run cf:check)\n\n');
    process.exit(1);
  }

  if (asJson) process.stdout.write(`${JSON.stringify(data, null, 2)}\n`);
  const verdict = explainBiggoResult(data);
  process.stdout.write(`\n   ${verdict.headline}\n`);
  if (verdict.sample.length > 0) {
    process.stdout.write('   ตัวอย่างผลค้น:\n');
    for (const it of verdict.sample) {
      const price = it.price === null || it.price === undefined ? 'ไม่ระบุราคา' : `${it.price}`;
      process.stdout.write(`     • ${it.name} — ${price}${it.shop ? ` · ${it.shop}` : ''}\n`);
    }
  }
  if (verdict.hint) process.stdout.write(`   💡 ${verdict.hint}\n`);
  process.stdout.write('\n');
  process.exit(verdict.ok ? 0 : 1);
}

const invokedDirectly = process.argv[1] && /biggo-live-check\.mjs$/.test(process.argv[1]);
if (invokedDirectly) {
  main().catch((err) => {
    process.stdout.write(`\n❌ สคริปต์ตรวจพังระหว่างรัน: ${err?.message || err}\n\n`);
    process.exit(1);
  });
}
