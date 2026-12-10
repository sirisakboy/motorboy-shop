#!/usr/bin/env node
/**
 * ตั้ง secret ของ Cloudflare Pages อย่างปลอดภัย — npm run cf:secret:gemini
 *
 * ทำไมไม่เรียก `wrangler pages secret put` ตรงๆ:
 *   1) คีย์ที่คัดลอกมาจากแชท/เว็บมักติด "escape ของ markdown" มาด้วย (เช่น \_ หรือ \-)
 *      พอวางลงไปตรงๆ จะได้คีย์เพี้ยนที่ตั้งสำเร็จแต่ใช้ไม่ได้ — AI จะเงียบโดยไม่บอกสาเหตุ
 *   2) คีย์ของเจ้าอื่น (OpenAI / Anthropic / GitHub) หรือ OAuth code วางผิดช่องได้
 *      ตั้งไปแล้วไม่เกิดอะไรขึ้น เสียเวลาไล่หาว่าทำไม AI ไม่ตอบ
 *   3) ห้ามรับคีย์จาก command-line argument เพราะอาจค้างใน `ps` และ shell history
 *   4) คีย์ต้องไม่ถูกเขียนลงไฟล์ใด ๆ ใน repo เด็ดขาด (จะหลุดขึ้น git)
 *
 * สคริปต์นี้จึง: รับคีย์จาก environment ที่ inject อย่างปลอดภัย/stdin/ถามแบบซ่อนตัวอักษร และปฏิเสธ
 * positional argument → ล้าง escape → ตรวจว่าเป็นคีย์ Gemini จริงไหม → ส่งเข้า wrangler ทาง stdin
 * (ไม่โผล่ใน ps) → ตรวจว่าตั้งสำเร็จ → เตือนให้ deploy ใหม่
 *
 * คำสั่ง:
 *   npm run cf:secret:gemini                  # ถามคีย์แบบซ่อนตัวอักษร (แนะนำ)
 *   npm run cf:secret:gemini -- --dry-run     # ตรวจรูปแบบอย่างเดียว ไม่ส่งขึ้น Cloudflare
 *   # งานอัตโนมัติ: inject GEMINI_API_KEY จาก secret manager เป็น environment (อย่าพิมพ์ค่า inline ใน shell)
 *   npm run cf:secret:biggo                   # ตั้งใบรับรอง BigGo Open API ทั้งคู่ (client_id + client_secret)
 *   npm run cf:secret:biggo -- --dry-run      # ตรวจรูปแบบอย่างเดียว ไม่ส่งขึ้น Cloudflare
 *   npm run cf:secret:list                    # ดูว่าตั้ง secret อะไรไว้บ้าง (ชื่อเท่านั้น ไม่โชว์ค่า)
 *
 * หมายเหตุสำคัญ: โปรเจกต์นี้เป็น **Cloudflare Pages** ไม่ใช่ Worker — คำสั่งที่ถูกคือ
 * `wrangler pages secret put <NAME> --project-name motorboy-shop`
 * (ถ้าใช้ `wrangler secret put …` จะเจอ "Unknown arguments: project-name" เพราะเป็นคำสั่งฝั่ง Worker)
 *
 * ตรรกะแท้ๆ (normalizeSecretInput / classifyApiKey) ถูก export ไว้ให้ scripts/cf-functions-test.ts เทสต์ได้
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

export const PROJECT_NAME = 'motorboy-shop';
export const SECRET_NAME = 'GEMINI_API_KEY';
/** คีย์ Gemini จาก https://aistudio.google.com/app/apikey ขึ้นต้น AIza แล้วตามด้วย 35 ตัว */
export const GEMINI_KEY_RE = /^AIza[0-9A-Za-z_\-]{35}$/;

// ---------- ตรรกะบริสุทธิ์ (เทสต์ได้โดยไม่ต้องมีเน็ต/บัญชี) ----------

/**
 * ล้างค่าที่คัดลอกมา: ตัดช่องว่าง/ขึ้นบรรทัดใหม่, ถอดเครื่องหมายคำพูดที่ติดมา,
 * และแก้ escape ของ markdown (\_ \- \* \. \` \~) ที่ติดมาตอนคัดลอกจากแชทหรือเว็บ
 */
export function normalizeSecretInput(raw = '') {
  let text = String(raw ?? '');
  // คีย์ที่วางสลับบรรทัด/มีช่องว่างกลางค่า = คัดลอกมาเพี้ยน → บีบทิ้งทั้งหมด
  text = text.replace(/\s+/g, '');
  // ถอดเครื่องหมายคำพูด/ตัวคั่นที่ติดมาจากโค้ดหรือ JSON
  text = text.replace(/^["'`]+|["'`,;]+$/g, '');
  // แก้ markdown escape: "\_" → "_" (เจอจริงตอนคัดลอกจากแชท)
  text = text.replace(/\\([_*\-.\[`~#+!])/g, '$1');
  return text.trim();
}

/**
 * แยกชนิดคีย์ เพื่อจับเคส "วางคีย์ผิดเจ้า" และ "วาง OAuth code แทนคีย์"
 * @returns {{ kind: string, label: string, ok: boolean, help: string }}
 */
export function classifyApiKey(raw = '') {
  const key = normalizeSecretInput(raw);
  if (!key) {
    return { kind: 'empty', label: 'ค่าว่าง', ok: false, help: 'ยังไม่ได้ใส่คีย์ — คัดลอกมาจาก https://aistudio.google.com/app/apikey' };
  }
  if (GEMINI_KEY_RE.test(key)) {
    return { kind: 'gemini', label: 'คีย์ Gemini (AIza…)', ok: true, help: '' };
  }
  if (/^sk-ant-/i.test(key)) {
    return { kind: 'anthropic', label: 'คีย์ Anthropic (Claude)', ok: false, help: 'อันนี้เป็นคีย์ของ Anthropic ไม่ใช่ Gemini — เว็บนี้ใช้ Gemini เท่านั้น' };
  }
  if (/^sk-[A-Za-z0-9_\-]{16,}/i.test(key)) {
    return { kind: 'openai', label: 'คีย์ OpenAI', ok: false, help: 'อันนี้เป็นคีย์ของ OpenAI ไม่ใช่ Gemini — เว็บนี้ไม่เรียก OpenAI' };
  }
  if (/^(ghp_|gho_|ghu_|ghs_|github_pat_)/i.test(key)) {
    return { kind: 'github', label: 'โทเคน GitHub', ok: false, help: 'อันนี้เป็นโทเคน GitHub — ห้ามเอามาตั้งเป็นคีย์ AI และควรไป revoke ทันที' };
  }
  if (/^xox[abposr]-/i.test(key)) {
    return { kind: 'slack', label: 'โทเคน Slack', ok: false, help: 'อันนี้เป็นโทเคน Slack ไม่ใช่คีย์ AI' };
  }
  if (/^4\/[0-9A-Za-z_\-]{10,}/.test(key) || /^1\/\//.test(key)) {
    return { kind: 'oauth-code', label: 'OAuth authorization code ของ Google', ok: false, help: 'อันนี้เป็น code ชั่วคราวจากการล็อกอิน ไม่ใช่ API key — ไปสร้างคีย์ใหม่ที่ https://aistudio.google.com/app/apikey' };
  }
  if (/^ya29\./i.test(key)) {
    return { kind: 'google-access-token', label: 'Google access token (ชั่วคราว)', ok: false, help: 'อันนี้เป็น access token ชั่วคราว หมดอายุใน 1 ชม. — ต้องใช้ API key จาก https://aistudio.google.com/app/apikey' };
  }
  if (/^AIza/i.test(key)) {
    return {
      kind: 'gemini-malformed',
      label: 'ดูเหมือนคีย์ Gemini แต่ความยาว/ตัวอักษรไม่ครบ',
      ok: false,
      help: `คีย์ Gemini ต้องขึ้นต้น AIza แล้วตามด้วย 35 ตัว (รวม ${'AIza'.length + 35} ตัว) — ของที่ได้มา ${key.length} ตัว น่าจะคัดลอกมาไม่ครบ`,
    };
  }
  return {
    kind: 'unknown',
    label: 'รูปแบบไม่รู้จัก',
    ok: false,
    help:
      'คีย์ Gemini ปกติขึ้นต้นด้วย AIza ตามด้วย 35 ตัวอักษร/ตัวเลข — ค่านี้ไม่ใช่รูปแบบนั้น\n' +
      '   ถ้าแน่ใจว่าคัดลอกมาจาก https://aistudio.google.com/app/apikey ให้กด y เพื่อดันทุรังตั้งได้\n' +
      '   (แต่ถ้าเป็นคีย์ของบริการอื่น ตั้งไป AI ก็จะยังเงียบอยู่ดี)',
  };
}

/** สรุปให้ดูโดยไม่เผยคีย์เต็ม — โชว์แค่หัว/ท้าย พอให้รู้ว่าเป็นตัวไหน */
export function maskSecret(raw = '') {
  const key = normalizeSecretInput(raw);
  if (key.length <= 8) return `${key.slice(0, 2)}…(${key.length} ตัว)`;
  return `${key.slice(0, 6)}…${key.slice(-4)} (${key.length} ตัว)`;
}

// ---------- ใบรับรอง BigGo Open API (ค้นราคาตลาดด้วยรูปถ่าย) ----------

/**
 * secret 2 ตัวที่ต้องตั้งคู่กัน — สร้างใบรับรองฟรีที่ https://account.biggo.com
 * → ใบรับรองความปลอดภัย (Certificate) → สร้างใบรับรอง จะได้ client_id + client_secret
 */
export const BIGGO_SECRETS = [
  { name: 'BIGGO_CLIENT_ID', which: 'id', label: 'client_id ของใบรับรอง BigGo' },
  { name: 'BIGGO_CLIENT_SECRET', which: 'secret', label: 'client_secret ของใบรับรองเดียวกัน' },
];

/** รูปแบบที่ "เห็นแล้วรู้เลยว่าไม่ใช่ใบรับรอง BigGo" — จับก่อนส่งขึ้น Cloudflare เสียเวลา deploy ฟรี */
const WRONG_PROVIDER_RE = [
  [/^AIza/i, 'คีย์ Gemini (AIza…) — อันนี้เป็นของ Google ไม่ใช่ใบรับรอง BigGo'],
  [/^sk-ant-/i, 'คีย์ Anthropic (Claude) — ไม่ใช่ใบรับรอง BigGo'],
  [/^sk-[A-Za-z0-9_\-]{16,}/i, 'คีย์ OpenAI — ไม่ใช่ใบรับรอง BigGo'],
  [/^(ghp_|gho_|ghu_|ghs_|github_pat_)/i, 'โทเคน GitHub — ไม่ใช่ใบรับรอง BigGo และควรไป revoke ทันที'],
  [/^xox[abposr]-/i, 'โทเคน Slack — ไม่ใช่ใบรับรอง BigGo'],
];

/**
 * ตรวจค่าใบรับรอง BigGo — ผิดชัด ๆ คือ ok:false ส่วนแค่ "น่าสงสัย" จะ ok:true + warn
 * (เราไม่รู้ว่า BigGo จะออกรูปแบบไหนมาเป๊ะ ๆ จึงไม่กล้าล็อก regex แคบ — ล็อกแคบเกินจะทำให้ค่าดีถูกปฏิเสธ)
 * @returns {{ kind: string, label: string, ok: boolean, warn: string, help: string }}
 */
export function classifyBiggoCredential(raw = '', which = 'id') {
  const v = normalizeSecretInput(raw);
  const where = 'สร้างใบรับรองที่ https://account.biggo.com → ใบรับรองความปลอดภัย → สร้างใบรับรอง';
  const pass = (kind, label, warn = '') => ({ kind, label, ok: true, warn, help: '' });
  const fail = (kind, label, help) => ({ kind, label, ok: false, warn: '', help });

  if (!v) return fail('empty', 'ค่าว่าง', `ยังไม่ได้ใส่ค่า — ${where}`);
  if (/[<>]/.test(v) || /^(x{3,}|your[-_]?|changeme|put[-_]?here|replace[-_]?me|ใส่|เปลี่ยน|ของร้าน)/i.test(v)) {
    return fail('placeholder', 'ยังเป็นตัวตัวอย่าง ไม่ใช่ค่าจริง', `ค่าที่วางมาเหมือนตัวอย่างในเอกสาร (${v.slice(0, 12)}…) — ${where}`);
  }
  for (const [re, label] of WRONG_PROVIDER_RE) if (re.test(v)) return fail('wrong-provider', label, `${label} — ${where}`);
  if (/^[0-9A-F]{8}-([0-9A-F]{4}-){3}[0-9A-F]{12}$/i.test(v)) {
    return pass('uuid', 'รูปแบบ UUID (ใช้เป็นใบรับรองได้)', 'ค่านี้เป็น UUID — ถ้าคัดลอกมาจากหน้าใบรับรอง BigGo ก็ถูกต้องแล้ว');
  }
  if (/^https?:\/\//i.test(v) || v.includes('://')) {
    return fail('url', 'ดูเหมือนที่อยู่เว็บ ไม่ใช่ใบรับรอง', 'ค่านี้เป็น URL/โดเมน — ที่ต้องใส่คือ client_id/client_secret จากหน้าใบรับรอง (โดเมน API ตั้งด้วย BIGGO_API_DOMAIN แยกหาก)');
  }
  if (v.includes('@')) return fail('email', 'ดูเหมือนอีเมล ไม่ใช่ใบรับรอง', 'ค่านี้มี @ — น่าจะวางอีเมลที่ล็อกอิน ไม่ใช่ client_id/client_secret');
  // normalizeSecretInput บีบช่องว่าง/ขึ้นบรรทัดใหม่ทิ้งแล้ว — ถ้าค่าเดิมมีช่องว่าง แปลว่าคัดลอกมาเกินบรรทัด
  if (/\s/.test(String(raw ?? ''))) {
    return pass('squeezed', 'ค่าที่วางมามีช่องว่าง/ขึ้นบรรทัดใหม่ (บีบออกให้แล้ว)',
      'เทียบค่าที่ได้กับหน้าใบรับรองอีกครั้ง — คัดลอกเกินบรรทัดมักทำให้ค่าเพี้ยนแล้ว auth ไม่ผ่านแบบไม่บอกสาเหตุ');
  }
  if (v.length < 8) return pass('short', `ค่าสั้นผิดปกติ (${v.length} ตัว)`, 'สั้นกว่าที่ใบรับรองทั่วไปเป็น — ตรวจว่าคัดลอกมาครบไหม');
  if (v.length > 200) return pass('long', `ค่ายาวผิดปกติ (${v.length} ตัว)`, 'ยาวกว่าที่ใบรับรองทั่วไปเป็น — ตรวจว่าไม่ได้คัดลอกมาทั้งย่อหน้า');
  return pass('biggo', which === 'secret' ? 'client_secret (รูปแบบใช้ได้)' : 'client_id (รูปแบบใช้ได้)');
}

// ---------- การทำงานจริง ----------

function runWrangler(args, { input } = {}) {
  const res = spawnSync('npx', ['wrangler', ...args], {
    cwd: process.cwd(),
    encoding: 'utf-8',
    input: input ?? '',
    stdio: ['pipe', 'inherit', 'inherit'],
    shell: process.platform === 'win32',
  });
  return res.status ?? 1;
}

/** ถามแบบซ่อนตัวอักษร (ไม่ echo ลงจอ) — กันคนข้าง ๆ เห็นคีย์ */
function askHidden(question) {
  return new Promise((resolve) => {
    if (!process.stdin.isTTY) return resolve('');
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    const stdin = process.stdin;
    let value = '';
    process.stdout.write(question);
    const wasRaw = stdin.isRaw;
    if (stdin.setRawMode) stdin.setRawMode(true);
    stdin.resume();
    const onKey = (buf) => {
      const s = buf.toString('utf-8');
      if (s === '\r' || s === '\n') {
        if (stdin.setRawMode) stdin.setRawMode(wasRaw ?? false);
        stdin.pause();
        stdin.removeListener('data', onKey);
        rl.close();
        process.stdout.write('\n');
        return resolve(value);
      }
      if (s === '\u0003') {
        // Ctrl+C
        if (stdin.setRawMode) stdin.setRawMode(wasRaw ?? false);
        rl.close();
        process.stdout.write('\n❌ ยกเลิก\n');
        process.exit(130);
      }
      if (s === '\u007f' || s === '\b') {
        value = value.slice(0, -1);
        return;
      }
      value += s.replace(/[\r\n]/g, '');
    };
    stdin.on('data', onKey);
  });
}

function askPlain(question) {
  return new Promise((resolve) => {
    if (!process.stdin.isTTY) return resolve('');
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    rl.question(question, (answer) => {
      rl.close();
      resolve(String(answer || '').trim());
    });
  });
}

function readStdinAll() {
  try {
    return readFileSync(0, 'utf-8');
  } catch {
    return '';
  }
}

/** กันคีย์หลุดลงไฟล์ที่ git ติดตาม */
function warnIfSecretInRepo(root) {
  const suspects = ['wrangler.toml', '.cf.local.json', '.dev.vars', 'package.json'];
  const hits = suspects.filter((file) => {
    if (!existsSync(join(root, file))) return false;
    const text = readFileSync(join(root, file), 'utf-8');
    return /AIza[0-9A-Za-z_\-]{20,}/.test(text);
  });
  if (hits.length > 0) {
    process.stdout.write(`\n⚠️  พบคีย์ AI ฝังอยู่ในไฟล์: ${hits.join(', ')}\n`);
    process.stdout.write('   ลบออกก่อน deploy — สคริปต์ npm run cf:check จะดักไม่ให้อัปโหลด\n');
    process.stdout.write('   ถ้าไฟล์นั้นถูก commit ไปแล้ว ให้ถือว่าคีย์รั่วและไป revoke ทันที\n\n');
  }
  return hits;
}

/**
 * ตั้งใบรับรอง BigGo Open API ทั้งคู่ — ถามทีละตัวแบบซ่อนตัวอักษร (หรืออ่านจาก env)
 * แล้วส่งเข้า `wrangler pages secret put` ทาง stdin เพื่อไม่ให้ค่าโผล่ใน `ps`/shell history
 */
async function runBiggoSecrets({ dryRun, yes }) {
  process.stdout.write(`\n🔐 ตั้งใบรับรอง BigGo Open API ให้ Pages project "${PROJECT_NAME}"\n`);
  process.stdout.write('   (สร้างใบรับรองฟรี: https://account.biggo.com → ใบรับรองความปลอดภัย → สร้างใบรับรอง)\n');
  warnIfSecretInRepo(process.cwd());

  const values = [];
  for (const secret of BIGGO_SECRETS) {
    let raw = process.env[secret.name] || '';
    let source = `env ${secret.name}`;
    if (!raw) {
      process.stdout.write(`   (พิมพ์/วางได้ — ตัวอักษรจะไม่โผล่บนจอ)\n`);
      raw = process.stdin.isTTY
        ? await askHidden(`   วาง ${secret.label} แล้วกด Enter: `)
        : await askPlain(`   วาง ${secret.label}: `);
      source = 'ถามในเทอร์มินัล';
    }
    const value = normalizeSecretInput(raw);
    const verdict = classifyBiggoCredential(value, secret.which);
    process.stdout.write(`   📥 ${secret.name} ← ${source} · ${maskSecret(value)} → ${verdict.label}\n`);
    if (verdict.warn) process.stdout.write(`   ⚠️  ${verdict.warn}\n`);
    if (!verdict.ok) {
      process.stdout.write(`   ❌ ${verdict.help}\n`);
      if (dryRun || !yes) {
        const answer = dryRun ? 'n' : await askPlain('   จะดันทุรังตั้งค่านี้อยู่ไหม? (y/N): ');
        if (!/^y(es)?$/i.test(String(answer || '').trim())) {
          process.stdout.write('\n❌ ยกเลิก — ไม่ได้ส่งอะไรขึ้น Cloudflare\n\n');
          process.exit(1);
        }
      }
    }
    values.push({ ...secret, value });
  }

  if (values[0].value === values[1].value) {
    process.stdout.write('\n❌ client_id กับ client_secret เป็นค่าเดียวกัน — น่าจะวางซ้ำช่อง\n');
    process.stdout.write('   ไม่ได้ส่งอะไรขึ้น Cloudflare · ดูค่าใหม่จากหน้าใบรับรองแล้วรัน npm run cf:secret:biggo อีกครั้ง\n\n');
    process.exit(1);
  }

  if (dryRun) {
    process.stdout.write('\n✅ --dry-run: ทั้งคู่ผ่านเกณฑ์ (ยังไม่ได้ส่งขึ้น Cloudflare)\n\n');
    return;
  }

  for (const item of values) {
    process.stdout.write(`\n   ⬆️  ส่งขึ้น Cloudflare (npx wrangler pages secret put ${item.name} --project-name ${PROJECT_NAME})\n`);
    const status = runWrangler(['pages', 'secret', 'put', item.name, '--project-name', PROJECT_NAME], { input: `${item.value}\n` });
    if (status !== 0) {
      process.stdout.write('\n❌ ตั้ง secret ไม่สำเร็จ\n');
      process.stdout.write('   • Authentication error / ต้องตั้ง CLOUDFLARE_API_TOKEN → รัน npx wrangler login ก่อน\n');
      process.stdout.write(`   • Project "${PROJECT_NAME}" does not exist → รัน npm run cf:deploy หนึ่งรอบเพื่อสร้าง project ก่อน\n`);
      process.stdout.write('   • Unknown arguments: project-name → คำสั่งฝั่ง Worker ไม่ใช่ Pages ให้ใช้สคริปต์นี้ (npm run cf:secret:biggo)\n');
      process.stdout.write('   • fetch failed → เน็ตขัดจังหวะ รันใหม่ได้เลย (ค่าที่ตั้งสำเร็จแล้วไม่ต้องตั้งซ้ำ)\n\n');
      process.exit(1);
    }
  }

  process.stdout.write('\n   ✅ ตั้งใบรับรอง BigGo ครบทั้ง 2 ตัวแล้ว (Cloudflare เข้ารหัสเก็บไว้ อ่านค่ากลับไม่ได้)\n');
  process.stdout.write('   🚀 ต้อง deploy ใหม่หนึ่งรอบ secret ถึงจะมีผลกับ Functions: npm run cf:deploy\n');
  process.stdout.write('   🩺 ตรวจหลัง deploy: curl "https://motorboy-shop.pages.dev/api/parts/biggo?q=โช๊ค" → ต้องได้ "configured": true\n');
  process.stdout.write('   ⏳ ฝั่งแอปแคชสถานะใบรับรองไว้ 5 นาที — ถ้ายังขึ้น "ยังไม่ตั้งใบรับรอง" ให้ปิด/เปิดแอปหรือรอครู่หนึ่ง\n\n');
}

async function main() {
  const root = process.cwd();
  const cliArgs = process.argv.slice(2).filter((a) => a !== '--');
  const dryRun = cliArgs.includes('--dry-run');
  const yes = cliArgs.includes('--yes') || cliArgs.includes('-y');
  const positional = cliArgs.find((a) => !a.startsWith('-'));

  if (positional === 'list') {
    process.stdout.write(`\n🔐 secret ที่ตั้งไว้ใน project "${PROJECT_NAME}" (แสดงชื่อเท่านั้น ไม่โชว์ค่า)\n\n`);
    const status = runWrangler(['pages', 'secret', 'list', '--project-name', PROJECT_NAME]);
    if (status !== 0) {
      process.stdout.write('\n❌ ดูรายการไม่สำเร็จ — เช็คว่ารัน npx wrangler login แล้วหรือยัง\n\n');
      process.exit(1);
    }
    return;
  }

  if (positional === 'biggo') {
    await runBiggoSecrets({ dryRun, yes });
    return;
  }
  if (positional) {
    process.stderr.write('❌ ไม่รับคีย์ผ่าน command-line argument เพราะอาจรั่วใน process list หรือ shell history\n');
    process.stderr.write('   ใช้ `npm run cf:secret:gemini` เพื่อวางคีย์แบบซ่อน หรือส่งค่าทาง stdin/secret manager แทน\n');
    process.exit(2);
  }

  process.stdout.write(`\n🔐 ตั้ง ${SECRET_NAME} ให้ project "${PROJECT_NAME}"\n`);
  warnIfSecretInRepo(root);

  // 1) หาคีย์จาก environment ที่ inject, stdin (ท่อมา), หรือถามแบบซ่อน
  let raw = process.env[SECRET_NAME] || '';
  let source = `env ${SECRET_NAME}`;
  if (!raw && !process.stdin.isTTY) {
    raw = readStdinAll();
    source = 'stdin (ท่อมา)';
  }
  if (!raw) {
    process.stdout.write('   (พิมพ์/วางคีย์ได้ — ตัวอักษรจะไม่โผล่บนจอ กันคนข้าง ๆ เห็น)\n');
    raw = process.stdin.isTTY ? await askHidden('   วางคีย์ Gemini แล้วกด Enter: ') : await askPlain('   วางคีย์ Gemini: ');
    source = 'ถามในเทอร์มินัล';
  }

  const key = normalizeSecretInput(raw);
  const verdict = classifyApiKey(key);
  process.stdout.write(`   📥 รับคีย์จาก: ${source}\n`);
  process.stdout.write(`   🔎 ค่าที่ได้: ${maskSecret(key)} → ${verdict.label}\n`);

  if (!verdict.ok) {
    process.stdout.write(`   ⚠️  ${verdict.help}\n`);
    if (!dryRun && !yes) {
      const answer = await askPlain('   จะดันทุรังตั้งคีย์นี้ไหม? (y/N): ');
      if (!/^y(es)?$/i.test(String(answer || '').trim())) {
        process.stdout.write('\n❌ ยกเลิก — ไม่ได้ส่งอะไรขึ้น Cloudflare\n\n');
        process.exit(1);
      }
    } else if (dryRun) {
      process.stdout.write('\n❌ --dry-run: คีย์นี้ไม่ผ่านเกณฑ์ ไม่ได้ส่งอะไรขึ้น Cloudflare\n\n');
      process.exit(1);
    }
  }

  if (dryRun) {
    process.stdout.write('\n✅ --dry-run: คีย์ผ่านเกณฑ์ (ยังไม่ได้ส่งขึ้น Cloudflare)\n\n');
    return;
  }

  // 2) ส่งเข้า wrangler ทาง stdin — ไม่ใส่ใน argument เพื่อไม่ให้โผล่ใน `ps`
  process.stdout.write(`\n   ⬆️  ส่งขึ้น Cloudflare (npx wrangler pages secret put ${SECRET_NAME})\n`);
  const status = runWrangler(['pages', 'secret', 'put', SECRET_NAME, '--project-name', PROJECT_NAME], { input: `${key}\n` });
  if (status !== 0) {
    process.stdout.write('\n❌ ตั้งคีย์ไม่สำเร็จ\n');
    process.stdout.write('   • ถ้าบอกว่า Authentication error / ต้องตั้ง CLOUDFLARE_API_TOKEN → รัน npx wrangler login ก่อน\n');
    process.stdout.write('   • ถ้าบอกว่า Project "motorboy-shop" does not exist → รัน npm run cf:deploy หนึ่งรอบเพื่อสร้าง project ก่อน\n');
    process.stdout.write('   • ถ้า fetch failed → เน็ตขัดจังหวะ รันคำสั่งนี้ใหม่ได้เลย\n\n');
    process.exit(1);
  }

  process.stdout.write('\n   ✅ ตั้งคีย์แล้ว (Cloudflare จะเข้ารหัสเก็บไว้ ไม่มีใครอ่านค่ากลับได้ รวมถึงเราเอง)\n');
  process.stdout.write('   🚀 ต้อง deploy ใหม่หนึ่งรอบคีย์ถึงจะมีผล: npm run cf:deploy\n');
  process.stdout.write('   🩺 ตรวจหลัง deploy: curl https://motorboy-shop.pages.dev/api/public-ai/status\n\n');
}

const invokedDirectly = process.argv[1] && /cf-secret\.mjs$/.test(process.argv[1]);
if (invokedDirectly) {
  main().catch((err) => {
    console.error('\n❌ สคริปต์ตั้งคีย์พังระหว่างรัน:', err?.message || err);
    process.exit(1);
  });
}
