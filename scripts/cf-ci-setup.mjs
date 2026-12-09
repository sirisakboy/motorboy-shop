#!/usr/bin/env node
/**
 * cf:ci:setup — ตั้ง "deploy อัตโนมัติเมื่อ push เข้า main" ให้จบในคำสั่งเดียว
 *
 * สิ่งที่ทำ (รันครั้งเดียวในเครื่องที่มีสิทธิ์ Cloudflare + ลงชื่อ gh ไว้แล้ว เช่นเครื่อง Kali ของร้าน):
 *   1) ขอโทเคนแบบซ่อนตัวอักษร (ไม่ echo, ไม่เข้า argv, ไม่เข้า history) — หรือรับทาง stdin แบบ pipe
 *   2) ตรวจโทเคนกับ api.cloudflare.com จริง: /user/tokens/verify + probe สิทธิ์ Pages และ D1
 *      (บอกตรงๆ ว่าขาดสกอปไหน พร้อมคำแปลไทยของสกอปที่ต้องติ๊กตอนสร้างโทเคน)
 *   3) เก็บเป็น GitHub Actions secret ผ่าน `gh secret set` ทาง stdin:
 *        CLOUDFLARE_API_TOKEN · CLOUDFLARE_ACCOUNT_ID · (GEMINI_API_KEY ถ้าใส่)
 *   4) สรุปสิ่งที่ .github/workflows/deploy-pages.yml จะทำให้อัตโนมัติทุกครั้งที่ push เข้า main
 *
 * ธง: --dry-run (ตรวจโทเคนอย่างเดียว ไม่แตะ secret) · --yes (ไม่ถามยืนยัน) · --account <id>
 * กฎเดียวกับ cf:secret.mjs: คีย์/โทเคนห้ามวางในแชท ห้ามเขียนลงไฟล์ repo
 */
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { createInterface } from 'node:readline';
import { classifyApiKey, normalizeSecretInput, maskSecret } from './cf-secret.mjs';

export const SECRET_NAMES = ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID', 'GEMINI_API_KEY'];
export const DEFAULT_ACCOUNT_ID = '866cd87cf2afc77d8789e9be1f58030e';
export const VERIFY_URL = 'https://api.cloudflare.com/client/v4/user/tokens/verify';
export const WORKFLOW_FILE = '.github/workflows/deploy-pages.yml';

/** ล้างค่าโทเคนที่คัดลอกมา: ช่องว่าง/ขึ้นบรรทัดใหม่/เครื่องหมายคำพูด/escape markdown */
export function normalizeTokenInput(raw = '') {
  return normalizeSecretInput(raw);
}

/** โทเคน Cloudflare API มักยาว 40 ตัวแบบ base64 — ตรวจหยาบๆ กันวางผิดช่อง */
export function looksLikeCloudflareToken(raw = '') {
  const t = normalizeTokenInput(raw);
  return /^[A-Za-z0-9_\-]{20,80}$/.test(t);
}

/** จำแนกความล้มเหลวตอนตรวจโทเคน/probe สิทธิ์ เป็นชนิด + คำแนะนำไทย */
export function classifySetupError(status, bodyText = '') {
  const body = String(bodyText || '');
  if (/fetch failed|ENOTFOUND|ECONNRESET|ETIMEDOUT|socket hang up/i.test(body)) {
    return { kind: 'network', help: 'ติดต่อ api.cloudflare.com ไม่ได้ — ตรวจเน็ต/VPN ของเครื่องนี้แล้วลองใหม่' };
  }
  if (status === 401 || /invalid token|expired|revoked/i.test(body)) {
    return { kind: 'token-bad', help: 'โทเคนไม่ถูกต้องหรือหมดอายุ — สร้างใหม่ที่ Cloudflare dashboard → My Profile → API Tokens' };
  }
  if (status === 403 || /permission denied|insufficient/i.test(body)) {
    return {
      kind: 'scope-missing',
      help:
        'โทเคนขาดสิทธิ์ — ตอนสร้างโทเคนต้องติ๊ก: Account → Cloudflare Pages → Edit และ Account → D1 → Edit ' +
        '(ไม่ต้องให้สิทธิ์ Zone ทั้งบัญชีก็ได้)',
    };
  }
  if (status >= 500) {
    return { kind: 'cloudflare-down', help: 'Cloudflare ตอบ 5xx — รอสักครู่แล้วลองใหม่ (ไม่ใช่ความผิดของโทเคน)' };
  }
  return { kind: 'unknown', help: `Cloudflare ตอบกลับผิดปกติ (HTTP ${status || 'ไม่ทราบ'}) — ลองใหม่หรือตรวจข้อความใน dashboard` };
}

/** รายการ probe สิทธิ์ที่ต้องผ่านก่อนเก็บโทเคนเป็น secret */
export function buildPermissionProbes(accountId = DEFAULT_ACCOUNT_ID) {
  return [
    { id: 'verify', method: 'GET', url: VERIFY_URL, label: 'โทเคนใช้งานได้' },
    { id: 'pages', method: 'GET', url: `https://api.cloudflare.com/client/v4/accounts/${accountId}/pages/projects`, label: 'สิทธิ์ Cloudflare Pages' },
    { id: 'd1', method: 'GET', url: `https://api.cloudflare.com/client/v4/accounts/${accountId}/d1/database`, label: 'สิทธิ์ D1' },
  ];
}

// ---------- IO helpers ----------
function parseFlags(argv = []) {
  const list = Array.isArray(argv) ? argv : [];
  const flags = new Set(list.filter((a) => typeof a === 'string' && a.startsWith('--') && a !== '--'));
  const accountIdx = list.indexOf('--account');
  return { flags, account: accountIdx >= 0 ? String(list[accountIdx + 1] || '') : '' };
}

async function readPipedStdin() {
  if (process.stdin.isTTY) return '';
  const chunks = [];
  for await (const c of process.stdin) chunks.push(c);
  return Buffer.concat(chunks).toString('utf-8');
}

function promptHidden(question) {
  return new Promise((resolve) => {
    const stdin = process.stdin;
    const wasRaw = stdin.isRaw;
    if (stdin.setRawMode) stdin.setRawMode(true);
    process.stdout.write(question);
    let value = '';
    const onKey = (char) => {
      const s = String(char);
      if (s === '\n' || s === '\r' || s === '\u0004') {
        if (stdin.setRawMode) stdin.setRawMode(wasRaw ?? false);
        stdin.removeListener('data', onKey);
        process.stdout.write('\n');
        resolve(value);
        return;
      }
      if (s === '\u0003') {
        if (stdin.setRawMode) stdin.setRawMode(wasRaw ?? false);
        process.stdout.write('\nยกเลิกเอง — ไม่ได้แตะ secret ใดๆ\n');
        process.exit(130);
      }
      if (s === '\u007F' || s === '\b') {
        value = value.slice(0, -1);
        return;
      }
      value += s;
    };
    stdin.on('data', onKey);
  });
}

function ghSecretSet(name, value) {
  // ส่งค่าทาง stdin เท่านั้น — ไม่เข้า argv (ps/history) และไม่เข้า log ของ Actions
  const res = spawnSync('gh', ['secret', 'set', name], { input: value, encoding: 'utf-8' });
  return res.status === 0;
}

function ghAuthed() {
  const res = spawnSync('gh', ['auth', 'status'], { encoding: 'utf-8' });
  return res.status === 0;
}

async function probe(url, token) {
  try {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } });
    const text = await res.text().catch(() => '');
    return { status: res.status, ok: res.ok, text };
  } catch (err) {
    return { status: 0, ok: false, text: String(err?.message || err) };
  }
}

// ---------- main ----------
async function main() {
  const { flags, account: accountFlag } = parseFlags(process.argv.slice(2));
  const dryRun = flags.has('--dry-run');
  const assumeYes = flags.has('--yes');
  const accountId = accountFlag || DEFAULT_ACCOUNT_ID;

  console.log('');
  console.log('🤖  ตั้ง deploy อัตโนมัติเมื่อ push เข้า main (GitHub Actions → Cloudflare Pages)');
  console.log('    เวิร์กโฟลว์:', WORKFLOW_FILE);
  console.log('    บัญชี Cloudflare:', accountId);
  console.log('');
  console.log('    ต้องมี: (1) โทเคน API ของ Cloudflare ที่ติ๊กสิทธิ์ Pages Edit + D1 Edit');
  console.log('            (2) เครื่องนี้ลงชื่อ gh ไว้แล้ว (gh auth status)');
  console.log('');

  if (!dryRun && !ghAuthed()) {
    console.error('❌ ยังไม่ได้ลงชื่อ GitHub CLI — รัน `gh auth login` ก่อนแล้วค่อยรันคำสั่งนี้ใหม่');
    process.exit(1);
  }

  const piped = await readPipedStdin();
  let token = normalizeTokenInput(piped);
  if (!token && process.stdin.isTTY) {
    token = normalizeTokenInput(await promptHidden('วาง Cloudflare API Token (ซ่อนตัวอักษร): '));
  }
  if (!token) {
    console.error('❌ ไม่ได้รับโทเคน — ยกเลิกโดยไม่แตะอะไรเลย (รันในเทอร์มินัลเพื่อพิมพ์แบบซ่อน หรือ pipe โทเคนทาง stdin)');
    process.exit(1);
  }
  if (!looksLikeCloudflareToken(token)) {
    console.error('❌ ค่าที่ได้ไม่เหมือนโทเคน Cloudflare (ปกติเป็นตัวอักษร/ตัวเลขยาว 40 ตัว) — ไม่ได้บันทึกอะไรทั้งนั้น');
    process.exit(1);
  }

  console.log('');
  console.log('🔎 ตรวจโทเคนกับ Cloudflare จริง...');
  const probes = buildPermissionProbes(accountId);
  const results = [];
  for (const p of probes) {
    const r = await probe(p.url, token);
    results.push({ ...p, ...r });
    console.log(`   ${r.ok ? '✅' : '❌'} ${p.label} — HTTP ${r.status || 'เน็ตล่ม'}`);
    if (!r.ok) {
      const cls = classifySetupError(r.status, r.text);
      console.log(`      → ${cls.help}`);
    }
  }
  const failed = results.filter((r) => !r.ok);
  if (failed.length) {
    console.error('');
    console.error('❌ โทเคนยังไม่พร้อม — ไม่ได้บันทึก secret ใดๆ (รันใหม่ได้ด้วย --dry-run เพื่อตรวจอย่างเดียว)');
    process.exit(1);
  }

  if (dryRun) {
    console.log('');
    console.log('✅ โทเคนพร้อมใช้ (dry-run — ไม่ได้บันทึก secret)');
    console.log('   รันจริง: npm run cf:ci:setup');
    return;
  }

  let geminiKey = '';
  if (!assumeYes && process.stdin.isTTY) {
    const want = normalizeTokenInput(await promptHidden('มีคีย์ Gemini ที่จะให้ Actions ตั้งเป็น Pages secret ไหม (ว่าง = ข้าม): '));
    if (want) {
      const verdict = classifyApiKey(want);
      if (!verdict.ok) {
        console.log(`   ⚠️  ค่าที่ใส่ไม่ใช่คีย์ Gemini ที่ใช้ได้ — ข้าม (${verdict.help})`);
      } else {
        geminiKey = want;
        console.log(`   จะตั้ง GEMINI_API_KEY ให้ด้วย (${maskSecret(geminiKey)})`);
      }
    }
  }

  console.log('');
  console.log('🔐 เก็บเป็น GitHub Actions secret (ทาง stdin ไม่เข้า argv/log)...');
  const toSet = [
    ['CLOUDFLARE_API_TOKEN', token],
    ['CLOUDFLARE_ACCOUNT_ID', accountId],
    ...(geminiKey ? [['GEMINI_API_KEY', geminiKey]] : []),
  ];
  for (const [name, value] of toSet) {
    const ok = ghSecretSet(name, value);
    console.log(`   ${ok ? '✅' : '❌'} gh secret set ${name}`);
    if (!ok) {
      console.error('❌ ตั้ง secret ไม่สำเร็จ — ตรวจว่า gh ชี้ถูก repo (gh repo view) และมีสิทธิ์เขียน settings');
      process.exit(1);
    }
  }

  console.log('');
  console.log('🎉 ตั้งค่าเสร็จ — ต่อจากนี้ทุกครั้งที่ push เข้า main เวิร์กโฟลว์จะ:');
  console.log('   รันชุดเทสต์/ตรวจตาม deploy workflow + lint → build → มิกเรต D1 (เฉพาะที่ยังไม่_apply) → deploy ขึ้น Pages → health check');
  console.log('   ดูสดๆ ได้ที่ GitHub → Actions → "Deploy to Cloudflare Pages (push เข้า main)"');
  console.log('');
  console.log('   แนะนำเพิ่ม: เช็ค "Cloudflare Pages" (Git integration) ที่แดงค้างเป็นของเก่าที่ไม่ได้ใช้แล้ว');
  console.log('   ปิดได้ที่ Cloudflare dashboard → Pages → Settings → Builds & deployments → Disconnect Git');
  console.log('');
}

// รัน main() เฉพาะตอนถูกเรียกเป็นคำสั่ง (npm run cf:ci:setup) — ตอนถูก import ไปเทสต์ต้องไม่รัน side effect
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error('\nสคริปต์พังระหว่างรัน:', err?.message || err);
    process.exit(1);
  });
}
