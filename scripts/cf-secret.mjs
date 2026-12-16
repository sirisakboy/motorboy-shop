#!/usr/bin/env node
/**
 * จัดการ secret ของ Cloudflare Pages โดยรับค่าทาง stdin/TTY ไม่ส่งค่าลับผ่าน argv.
 * รองรับ Gemini server key, BigGo credentials และการดูรายชื่อ secrets (แสดงชื่อเท่านั้น).
 */
import { spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';

export const PROJECT_NAME = 'motorboy-shop';
export const GEMINI_SECRET_NAME = 'GEMINI_API_KEY';
const GEMINI_KEY_RE = /^AIza[0-9A-Za-z_-]{35}$/;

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

/** สรุปให้ดูโดยไม่เผยคีย์เต็ม — โชว์แค่หัว/ท้าย พอให้รู้ว่าเป็นตัวไหน */
export function maskSecret(raw = '') {
  const key = normalizeSecretInput(raw);
  if (key.length <= 8) return `${key.slice(0, 2)}…(${key.length} ตัว)`;
  return `${key.slice(0, 6)}…${key.slice(-4)} (${key.length} ตัว)`;
}

/** Format-only check; never authenticates with Gemini or prints any part of the key. */
export function classifyGeminiKey(raw = '') {
  const key = normalizeSecretInput(raw);
  if (!key) return { ok: false, kind: 'empty', help: 'ยังไม่ได้ใส่ GEMINI_API_KEY' };
  if (/^sk-ant-|^sk-[A-Za-z0-9_-]{16,}|^(?:ghp_|gho_|ghu_|ghs_|github_pat_)|^xox[abposr]-/i.test(key)) {
    return { ok: false, kind: 'wrong-provider', help: 'ค่าที่ใส่ดูเหมือน credential ของบริการอื่น ไม่ใช่ Gemini API key' };
  }
  if (GEMINI_KEY_RE.test(key)) return { ok: true, kind: 'gemini', help: '' };
  return { ok: false, kind: 'unknown', help: 'รูปแบบไม่ตรงกับ Gemini API key (AIza ตามด้วย 35 ตัวอักษร/ตัวเลข)' };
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

/** Set the server-only Gemini Pages secret without putting it in argv, logs, or repository files. */
async function runGeminiSecret({ dryRun, yes }) {
  process.stdout.write(`\n🔐 ตั้ง ${GEMINI_SECRET_NAME} เป็น Cloudflare Pages secret ให้ project "${PROJECT_NAME}"\n`);
  process.stdout.write('   คีย์จะถูกส่งผ่าน stdin ไปยัง Wrangler เท่านั้น และไม่ถูกเก็บใน browser/localStorage\n');

  let raw = process.env[GEMINI_SECRET_NAME] || '';
  let source = `env ${GEMINI_SECRET_NAME}`;
  if (!raw) {
    raw = process.stdin.isTTY
      ? await askHidden('   วาง Gemini API key แล้วกด Enter (ตัวอักษรจะไม่แสดง): ')
      : await askPlain('   วาง Gemini API key: ');
    source = 'input (hidden on TTY)';
  }
  const value = normalizeSecretInput(raw);
  const verdict = classifyGeminiKey(value);
  if (!value || verdict.kind === 'wrong-provider') {
    process.stdout.write(`   ❌ ${verdict.help}\n   ไม่ได้ส่งค่าใดขึ้น Cloudflare\n\n`);
    process.exit(1);
  }
  if (verdict.kind === 'unknown' && !yes) {
    process.stdout.write(`   ⚠️  ${verdict.help}; ตรวจรูปแบบก่อนตั้ง\n`);
    const answer = await askPlain('   แน่ใจว่าเป็น Gemini API key หรือไม่? พิมพ์ y เพื่อยืนยัน: ');
    if (!/^y(es)?$/i.test(String(answer || '').trim())) {
      process.stdout.write('   ยกเลิก — ไม่ได้ส่งค่าใดขึ้น Cloudflare\n\n');
      process.exit(1);
    }
  }

  process.stdout.write(`   📥 รับค่าจาก ${source} · ${value.length} ตัวอักษร · ${verdict.kind === 'gemini' ? 'รูปแบบ Gemini ดูถูกต้อง' : 'ยืนยันโดยผู้ใช้'}\n`);
  if (dryRun) {
    process.stdout.write('   ✅ --dry-run: ตรวจรูปแบบแล้ว (ยังไม่ได้ส่งขึ้น Cloudflare)\n\n');
    return;
  }

  const status = runWrangler(['pages', 'secret', 'put', GEMINI_SECRET_NAME, '--project-name', PROJECT_NAME], { input: `${value}\n` });
  if (status !== 0) {
    process.stdout.write('\n❌ ตั้ง secret ไม่สำเร็จ — ตรวจ Cloudflare authentication/project แล้วลองใหม่\n\n');
    process.exit(1);
  }
  process.stdout.write('\n✅ ตั้ง GEMINI_API_KEY แล้ว (แสดงเฉพาะชื่อ secret; ค่าจะไม่ถูกอ่านกลับ)\n');
  process.stdout.write('   🚀 Deploy ใหม่เพื่อให้ Pages Functions ใช้ secret: npm run cf:deploy\n\n');
}

/**
 * ตั้งใบรับรอง BigGo Open API ทั้งคู่ — ถามทีละตัวแบบซ่อนตัวอักษร (หรืออ่านจาก env)
 * แล้วส่งเข้า `wrangler pages secret put` ทาง stdin เพื่อไม่ให้ค่าโผล่ใน `ps`/shell history
 */
async function runBiggoSecrets({ dryRun, yes }) {
  process.stdout.write(`\n🔐 ตั้งใบรับรอง BigGo Open API ให้ Pages project "${PROJECT_NAME}"\n`);
  process.stdout.write('   (สร้างใบรับรองฟรี: https://account.biggo.com → ใบรับรองความปลอดภัย → สร้างใบรับรอง)\n');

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
  const cliArgs = process.argv.slice(2).filter((arg) => arg !== '--');
  const dryRun = cliArgs.includes('--dry-run');
  const yes = cliArgs.includes('--yes') || cliArgs.includes('-y');
  const positional = cliArgs.find((arg) => !arg.startsWith('-'));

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
  if (positional === 'gemini') {
    await runGeminiSecret({ dryRun, yes });
    return;
  }
  process.stderr.write('❌ เลือกคำสั่งที่รองรับ: `npm run cf:secret:gemini`, `npm run cf:secret:biggo` หรือ `npm run cf:secret:list`\n');
  process.exit(2);
}

const invokedDirectly = process.argv[1] && /cf-secret\.mjs$/.test(process.argv[1]);
if (invokedDirectly) {
  main().catch((err) => {
    console.error('\n❌ สคริปต์ตั้งคีย์พังระหว่างรัน:', err?.message || err);
    process.exit(1);
  });
}
