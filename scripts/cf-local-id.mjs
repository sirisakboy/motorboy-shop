#!/usr/bin/env node
/**
 * เก็บ database_id ของ D1 ไว้ในเครื่อง โดยไม่ให้ชนกับ git pull
 *
 * ปัญหา: คู่มือเดิมให้คัดลอก database_id ไปวางใน wrangler.toml ซึ่งเป็นไฟล์ที่ git ติดตาม
 * พอ repo แก้ wrangler.toml (เช่นขยับ compatibility_date) เครื่องที่แก้ไว้จะ pull ไม่ผ่าน:
 *   error: Your local changes to the following files would be overwritten by merge: wrangler.toml
 *
 * วิธีแก้: เก็บค่าจริงไว้ใน `.cf.local.json` (อยู่ใน .gitignore — ไม่มีวันขึ้น repo)
 * แล้วให้สคริปต์ "ฉีด" ค่าลง wrangler.toml ตอนจะ deploy / migrate
 * → ก่อน git pull ก็แค่ `git checkout -- wrangler.toml` ทิ้งของเก่าได้เลย ไม่เสียอะไร
 *   (หรือใช้ `npm run cf:update` ซึ่งทำให้ทั้งชุด)
 *
 * ถ้าไม่อยากใช้ไฟล์เลย ตั้ง env แทนก็ได้: D1_DATABASE_ID=<id> (ชนะ .cf.local.json เสมอ)
 *
 * คำสั่ง:
 *   npm run cf:d1:save -- <database_id>   บันทึก id ลงเครื่อง + เขียนลง wrangler.toml
 *   npm run cf:d1:apply                   เขียน id ที่บันทึกไว้ลง wrangler.toml อีกครั้ง
 *   npm run cf:d1:show                    ดูว่าตอนนี้เครื่องเรามี id อะไร อยู่ที่ไหน
 *
 * ตรรกะแท้ๆ ถูก export ไว้ให้ scripts/cf-functions-test.ts เทสต์ได้โดยไม่ต้องมีไฟล์จริง
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

export const LOCAL_FILE = '.cf.local.json';
export const D1_PLACEHOLDER = 'PUT_YOUR_D1_ID_HERE';
/** ตั้งค่าข้ามไฟล์ได้ (เช่นรันใน CI หรืออยากสลับฐานข้อมูลทดสอบชั่วคราว) */
export const D1_ENV_VAR = 'D1_DATABASE_ID';

// ---------- ตรรกะบริสุทธิ์ (เทสต์ได้โดยไม่แตะดิสก์) ----------

/** UUID แบบที่ Cloudflare ออกให้ (8-4-4-4-12) */
export function isValidD1Id(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(value || '').trim());
}

/** อ่าน database_id ปัจจุบันจากข้อความใน wrangler.toml */
export function readWranglerD1Id(wranglerText = '') {
  const m = String(wranglerText || '').match(/^\s*database_id\s*=\s*"([^"]*)"/m);
  return m ? m[1] : null;
}

/** wrangler.toml ในเครื่องนี้ "ถูกแก้เอง" หรือยัง (มี id จริง ไม่ใช่ placeholder) */
export function wranglerHasRealD1Id(wranglerText = '') {
  const id = readWranglerD1Id(wranglerText);
  return Boolean(id) && id !== D1_PLACEHOLDER && isValidD1Id(id);
}

/**
 * เขียน database_id ลงในข้อความ wrangler.toml (เฉพาะบรรทัด database_id ไม่แตะอย่างอื่น)
 * @returns ข้อความใหม่ หรือ null ถ้าหาบรรทัดไม่เจอ
 */
export function applyD1IdToWrangler(wranglerText = '', id = '') {
  const clean = String(id || '').trim();
  const text = String(wranglerText || '');
  if (!isValidD1Id(clean)) return null;
  if (!/^[\s]*database_id\s*=\s*"[^"]*"/m.test(text)) return null;
  return text.replace(/^([\s]*database_id\s*=\s*")[^"]*(")/m, (_all, head, tail) => `${head}${clean}${tail}`);
}

/** อ่าน `.cf.local.json` อย่างปลอดภัย — ไฟล์พัง/ไม่ครบต้องไม่ทำให้ deploy พังตาม */
export function parseLocalFile(text) {
  if (!text || !String(text).trim()) return null;
  try {
    const data = JSON.parse(String(text));
    const id = data && typeof data === 'object' ? String(data.database_id || '').trim() : '';
    return isValidD1Id(id) ? { database_id: id } : null;
  } catch {
    return null;
  }
}

/**
 * อ่าน database_id ที่ "ควรใช้" ตามลำดับความสำคัญ:
 *   1) env D1_DATABASE_ID  — ตั้งชั่วคราว/ใน CI ชนะเสมอ (ไม่ต้องแก้ไฟล์อะไรเลย)
 *   2) .cf.local.json      — ค่าประจำเครื่องนี้ (git ไม่ติดตาม)
 *   3) wrangler.toml       — ค่าที่เขียนค้างไว้ (อาจเป็น placeholder)
 * @returns id ที่ใช้ได้จริง หรือ null ถ้ายังไม่มี
 */
export function resolveD1Id(root = process.cwd(), env = process.env) {
  const fromEnv = String(env?.[D1_ENV_VAR] || '').trim();
  if (isValidD1Id(fromEnv)) return fromEnv;
  const fromFile = readLocalD1Id(root);
  if (fromFile) return fromFile.database_id;
  const wranglerFile = join(root, 'wrangler.toml');
  if (existsSync(wranglerFile)) {
    const inWrangler = readWranglerD1Id(readFileSync(wranglerFile, 'utf-8'));
    if (isValidD1Id(inWrangler)) return inWrangler;
  }
  return null;
}

// ---------- การทำงานกับไฟล์จริง ----------

function localPath(root = process.cwd()) {
  return join(root, LOCAL_FILE);
}

export function readLocalD1Id(root = process.cwd()) {
  if (!existsSync(localPath(root))) return null;
  return parseLocalFile(readFileSync(localPath(root), 'utf-8'));
}

export function writeLocalD1Id(id, root = process.cwd()) {
  const clean = String(id || '').trim();
  if (!isValidD1Id(clean)) throw new Error(`database_id ไม่ใช่รูปแบบ UUID ของ Cloudflare: "${clean}"`);
  const file = localPath(root);
  writeFileSync(
    file,
    `${JSON.stringify({ database_id: clean, saved_at: new Date().toISOString() }, null, 2)}\n`,
    'utf-8',
  );
  return clean;
}

/**
 * ฉีด id ที่บันทึกไว้ลง wrangler.toml — รันซ้ำได้ไม่พัง (idiom-potent)
 * @returns 'applied' | 'already' | 'no-local' | 'no-line' | 'invalid'
 */
export function syncWranglerFromLocal(root = process.cwd()) {
  const wranglerFile = join(root, 'wrangler.toml');
  if (!existsSync(wranglerFile)) return 'no-line';
  const text = readFileSync(wranglerFile, 'utf-8');
  // env D1_DATABASE_ID ชนะ .cf.local.json — ให้สลับฐานข้อมูลได้โดยไม่ต้องแก้ไฟล์ใด ๆ
  const wanted = resolveD1Id(root);
  if (!wanted) return 'no-local';
  if (readWranglerD1Id(text) === wanted) return 'already';
  const next = applyD1IdToWrangler(text, wanted);
  if (next === null) return wranglerHasRealD1Id(text) ? 'already' : 'invalid';
  writeFileSync(wranglerFile, next, 'utf-8');
  return 'applied';
}

const RESULT_TEXT = {
  applied: '✅ เขียน database_id จากเครื่องลง wrangler.toml แล้ว',
  already: '✅ wrangler.toml มี database_id ของเครื่องนี้อยู่แล้ว',
  'no-local': `ℹ️  ยังไม่มี ${LOCAL_FILE} — บันทึกก่อนด้วย: npm run cf:d1:save -- <database_id>`,
  'no-line': '❌ ไม่พบ wrangler.toml ในโฟลเดอร์นี้',
  invalid: '❌ wrangler.toml ไม่มีบรรทัด database_id ที่แก้ได้',
};

// ---------- CLI ----------

function ask(question) {
  return new Promise((resolve) => {
    if (!process.stdin.isTTY) return resolve('');
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    rl.question(question, (answer) => {
      rl.close();
      resolve(String(answer || '').trim());
    });
  });
}

async function main() {
  const root = process.cwd();
  // npm จะส่งตัวคั่นมาเวลาใช้ `npm run cf:d1:save -- <id>` — กรองทิ้ง กันถูกตีความว่าเป็น id
  const cliArgs = process.argv.slice(2).filter((a) => a !== '--');
  const [command, arg] = cliArgs;

  if (command === 'save') {
    let id = String(arg || '').trim();
    if (!id) id = await ask('วาง database_id ของ D1 (จาก npx wrangler d1 create motorboy-db): ');
    if (!id) {
      console.error('❌ ไม่ได้ระบุ database_id — วิธีใช้: npm run cf:d1:save -- bb9c94c0-xxxx-xxxx-xxxx-xxxxxxxxxxxx');
      process.exit(1);
    }
    if (!isValidD1Id(id)) {
      console.error(`❌ "${id}" ไม่ใช่รูปแบบ UUID (8-4-4-4-12) ที่ Cloudflare ออกให้`);
      process.exit(1);
    }
    writeLocalD1Id(id, root);
    const state = syncWranglerFromLocal(root);
    console.log(`💾 บันทึก database_id ลง ${LOCAL_FILE} แล้ว (ไฟล์นี้ git ไม่ติดตาม — pull ไม่ชนอีก)`);
    console.log(`   ${RESULT_TEXT[state]}`);
    return;
  }

  if (command === 'apply') {
    const state = syncWranglerFromLocal(root);
    if (state === 'no-local' || state === 'invalid' || state === 'no-line') {
      console.log(RESULT_TEXT[state]);
      // ไม่ใช่ความล้มเหลว — เครื่องที่ยังไม่ได้ตั้ง id จะได้ไปเจอคำอธิบายใน cf:check แทน
      return;
    }
    console.log(RESULT_TEXT[state]);
    return;
  }

  if (command === 'show') {
    const local = readLocalD1Id(root);
    const wranglerText = existsSync(join(root, 'wrangler.toml')) ? readFileSync(join(root, 'wrangler.toml'), 'utf-8') : '';
    const resolved = resolveD1Id(root);
    const fromEnv = String(process.env[D1_ENV_VAR] || '').trim();
    console.log(`📍 env ${D1_ENV_VAR}  : ${isValidD1Id(fromEnv) ? `${fromEnv}  ← ตัวนี้ชนะ` : '(ไม่ได้ตั้ง)'}`);
    console.log(`📍 ${LOCAL_FILE}      : ${local ? local.database_id : '(ยังไม่มี)'}`);
    console.log(`📍 wrangler.toml     : ${readWranglerD1Id(wranglerText) || '(ไม่พบบรรทัด database_id)'}`);
    console.log(resolved ? `✅ ที่จะใช้จริง      : ${resolved}` : '   → ยังไม่บันทึก: npm run cf:d1:save -- <database_id>');
    return;
  }

  console.log('วิธีใช้: npm run cf:d1:save -- <database_id> | npm run cf:d1:apply | npm run cf:d1:show');
  process.exit(command ? 1 : 0);
}

const invokedDirectly = process.argv[1] && /cf-local-id\.mjs$/.test(process.argv[1]);
if (invokedDirectly) {
  main().catch((err) => {
    console.error('❌ สคริปต์เก็บ database_id พัง:', err?.message || err);
    process.exit(1);
  });
}
