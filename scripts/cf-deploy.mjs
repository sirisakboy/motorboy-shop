#!/usr/bin/env node
/**
 * Deploy ขึ้น Cloudflare Pages แบบ "รันคำสั่งเดียวจบ" — npm run cf:deploy
 *
 * ทำไมต้องมีสคริปต์นี้ (ทั้งที่เคยเรียก wrangler ตรงๆ):
 * การ deploy ครั้งแรกบนเครื่องจริงพัง 2 จุดที่แก้ได้ด้วยลำดับการรัน
 *   1) `wrangler pages secret put` / `pages deploy` ต้องมี Pages project อยู่ก่อน
 *      ไม่งั้นได้ "Project motorboy-shop does not exist."
 *   2) ถ้าปล่อยให้ `pages deploy` สร้าง project ให้เองแบบ interactive การอัปโหลดจะชนกับ
 *      eventual consistency ของฝั่ง Cloudflare → ขึ้น "✨ Successfully created" แล้วจบด้วย
 *      "Project not found ... [code: 8000007]"
 *   3) บางครั้งเน็ต/พร็อกซีขัดจังหวะกลางคัน → "A fetch request failed" / "fetch failed"
 *      ทั้ง 3 อย่างนี้ "รันใหม่แล้วหาย" แต่ต้องรู้จักรอและรู้จักแยกว่าอันไหน retry ได้
 *
 * สคริปต์นี้จึงทำ: ตรวจความพร้อม → สร้าง project ถ้ายังไม่มี (แล้วรอให้ sync) → deploy
 * พร้อม retry แบบถอยห่าง (backoff) เฉพาะ error ที่ retry ได้ และหยุดทันทีถ้าเป็นเรื่องล็อกอิน
 *
 * ส่วนที่เป็นตรรกะแท้ๆ (classifyDeployFailure / shouldWaitAfterCreate / parseProjectList / parseProjectListJson)
 * ถูก export ไว้ให้ scripts/cf-functions-test.ts เทสต์ได้โดยไม่ต้องมีเน็ต/บัญชี Cloudflare
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { syncWranglerFromLocal, readLocalD1Id, LOCAL_FILE } from './cf-local-id.mjs';

const PROJECT_NAME = 'motorboy-shop';
const PRODUCTION_BRANCH = 'main';
const OUTPUT_DIR = 'dist';
/** ระยะรอหลังสร้าง project ใหม่ — กันอัปโหลดชนกับ eventual consistency (code 8000007) */
const WAIT_AFTER_CREATE_SEC = 30;
/** ระยะรอระหว่างการ retry แต่ละครั้ง (วินาที) — ถอยห่างขึ้นเรื่อยๆ */
const RETRY_WAITS_SEC = [20, 45, 90];

// ---------- ตรรกะบริสุทธิ์ (เทสต์ได้โดยไม่แตะเน็ต) ----------

/**
 * แยกชนิดความล้มเหลวจากข้อความที่ wrangler พ่นออกมา
 * @returns 'ok' | 'retry-project' | 'retry-network' | 'auth' | 'exists' | 'fatal'
 */
export function classifyDeployFailure(output = '') {
  const text = String(output || '');
  if (!text.trim()) return 'fatal';
  // ยังไม่ล็อกอิน/โทเคนหมดอายุ — retry ไปก็เสียเวลา ต้องให้ช่างรัน wrangler login เอง
  // ข้อความจริงของ wrangler ตอนยังไม่ล็อกอิน/โทเคนหมดอายุ (เก็บจากเครื่องจริงทั้ง 2 แบบ)
  //   "✘ [ERROR] Authentication error [code: 10000]"
  //   "✘ [ERROR] In a non-interactive environment, it's necessary to set a CLOUDFLARE_API_TOKEN
  //              environment variable for wrangler to work. Please go to https://developers.cloudflare.com/..."
  // ทั้งสองอย่าง retry ไปก็เสียเวลา — ต้องให้ช่างล็อกอินใหม่เท่านั้น
  if (
    /authentication error|error 10000|invalid (?:api )?token|token is invalid|token.{0,20}expired|expired.{0,20}token|not authorized|unauthorized|authentication \w* failed|wrangler login|must be logged in|cloudflare_api_token|non-interactive environment|create-token|could not find the selected account|no accounts|account.{0,20}not found/i.test(
      text,
    )
  ) {
    return 'auth';
  }
  // project เพิ่งถูกสร้าง ยัง sync ไม่เสร็จ → รอแล้วรันใหม่ (ห้ามสร้าง project ซ้ำ)
  if (/8000007|project not found/i.test(text)) return 'retry-project';
  // project มีอยู่แล้ว (ตอนพยายามสร้างซ้ำ) = ไม่ใช่ความผิดพลาด
  if (/already exists/i.test(text)) return 'exists';
  // เน็ต/พร็อกซี/ฝั่ง Cloudflare ขัดจังหวะ → รันใหม่ได้เสมอ
  if (
    /fetch failed|a fetch request failed|socket hang up|econnreset|econnrefused|etimedout|enotfound|network\s|cloudflare\.com.*(5\d\d|502|503|504)|service unavailable|bad gateway|timed? ?out/i.test(
      text,
    )
  ) {
    return 'retry-network';
  }
  return 'fatal';
}

/** error ชนิดไหนที่ "รอแล้วรันใหม่" มีโอกาสหาย */
export function isRetryable(kind) {
  return kind === 'retry-project' || kind === 'retry-network';
}

/**
 * ตรวจว่ามี project ของเราในผลของ `wrangler pages project list` หรือไม่
 * (wrangler พิมพ์เป็นตาราง — จับแบบมีขอบคำ กันชื่ออื่นที่มีคำว่า motorboy ปน)
 */
export function parseProjectList(output = '', projectName = PROJECT_NAME) {
  const text = String(output || '');
  if (!text.trim()) return false;
  const re = new RegExp(`(^|[^a-z0-9_-])${projectName.replace(/[-]/g, '\\-')}([^a-z0-9_-]|$)`, 'im');
  return re.test(text);
}

/**
 * ตรวจจากผลของ `wrangler pages project list --json` — แม่นกว่าอ่านตาราง
 * (wrangler บางรุ่นพิมพ์ตารางไม่ครบ/ตัดคอลัมน์ ทำให้คิดว่า project ไม่มีอยู่ แล้วไปสร้างซ้ำจนเจอ code 8000002)
 * ทนต่อข้อความอื่นที่ปนมาก่อน/หลัง JSON (เช่น npm notice)
 */
export function parseProjectListJson(output = '', projectName = PROJECT_NAME) {
  const text = String(output || '');
  const start = text.search(/[[{]/);
  if (start < 0) return false;
  const end = Math.max(text.lastIndexOf(']'), text.lastIndexOf('}'));
  if (end <= start) return false;
  try {
    const parsed = JSON.parse(text.slice(start, end + 1));
    const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.result) ? parsed.result : [];
    return list.some((item) => String(item?.name || item?.project_name || item?.subdomain || '') === projectName);
  } catch {
    return false;
  }
}

/** ต้องรอหลังสร้าง project ใหม่ไหม (ครั้งแรกเท่านั้นที่ต้องรอ) */
export function shouldWaitAfterCreate(kind) {
  return kind === 'ok' || kind === 'created';
}

// ---------- การรันคำสั่งจริง ----------

/** หา wrangler ในเครื่องก่อน (เร็ว) ไม่เจอค่อยใช้ npx */
export function wranglerCommand(cwd = process.cwd()) {
  const binName = process.platform === 'win32' ? 'wrangler.cmd' : 'wrangler';
  const local = join(cwd, 'node_modules', '.bin', binName);
  if (existsSync(local)) return { cmd: local, prefix: [] };
  return { cmd: process.platform === 'win32' ? 'npx.cmd' : 'npx', prefix: ['wrangler'] };
}

function runWrangler(args, { quiet = false } = {}) {
  const { cmd, prefix } = wranglerCommand();
  const res = spawnSync(cmd, [...prefix, ...args], {
    cwd: process.cwd(),
    encoding: 'utf-8',
    stdio: ['inherit', 'pipe', 'pipe'],
    env: { ...process.env, WRANGLER_LOG: process.env.WRANGLER_LOG || 'warn' },
  });
  const out = `${res.stdout || ''}${res.stderr || ''}`;
  if (!quiet && out.trim()) process.stdout.write(out.endsWith('\n') ? out : `${out}\n`);
  return { status: res.status ?? 1, output: out, error: res.error };
}

function sleep(sec) {
  return new Promise((r) => setTimeout(r, sec * 1000));
}

function countdown(sec, label) {
  if (sec <= 0) return Promise.resolve();
  process.stdout.write(`   ⏳ ${label} (${sec} วินาที)...\n`);
  return sleep(sec);
}

// ---------- ขั้นตอน ----------

/**
 * database_id ของ D1 เก็บในเครื่อง (.cf.local.json — git ไม่ติดตาม) เพื่อไม่ให้ git pull ชนกับ wrangler.toml
 * ต้องฉีดลง wrangler.toml ก่อนเสมอ ไม่งั้น wrangler จะ deploy ด้วยค่า placeholder แล้ว Functions เข้า D1 ไม่ได้
 */
function applyLocalD1Id() {
  const state = syncWranglerFromLocal();
  if (state === 'applied') {
    process.stdout.write(`   ✅ ใส่ database_id จาก ${LOCAL_FILE} ลง wrangler.toml แล้ว\n`);
  } else if (state === 'already') {
    process.stdout.write('   ✅ wrangler.toml มี database_id ของเครื่องนี้อยู่แล้ว\n');
  } else if (state === 'no-local') {
    const inWrangler = readLocalD1Id();
    if (!inWrangler) {
      process.stdout.write(`   ⚠️  ยังไม่มี ${LOCAL_FILE} — ถ้าใส่ database_id ไว้ใน wrangler.toml เองก็ยัง deploy ได้\n`);
      process.stdout.write('      (แต่ git pull ครั้งหน้าจะชน แนะนำ: npm run cf:d1:save -- <database_id>)\n');
    }
  }
  return state;
}

function preflight() {
  process.stdout.write('\n🔎 ขั้นที่ 1/4 — ตรวจความพร้อมในเครื่อง\n');
  applyLocalD1Id();
  const res = spawnSync(process.execPath, [join('scripts', 'check-cf-deploy.mjs')], {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
  if (res.status !== 0) {
    process.stdout.write('\n❌ ติดที่ขั้นตรวจความพร้อม — แก้ตามรายการข้างบนแล้วรัน npm run cf:deploy ใหม่\n\n');
    return false;
  }
  return true;
}

/** คืน 'exists' | 'created' | 'auth' | 'fatal' */
function ensureProject() {
  process.stdout.write('\n📦 ขั้นที่ 2/4 — เช็ค Pages project\n');
  // ถามแบบ JSON ก่อน (แม่นกว่า) แล้วค่อยตกไปอ่านตาราง — สองชั้นกัน wrangler เปลี่ยนรูปแบบผล
  const listJson = runWrangler(['pages', 'project', 'list', '--json'], { quiet: true });
  if (listJson.status === 0 && parseProjectListJson(listJson.output)) {
    process.stdout.write(`   ✅ มี project "${PROJECT_NAME}" อยู่แล้ว\n`);
    return 'exists';
  }
  const list = runWrangler(['pages', 'project', 'list'], { quiet: true });
  if (list.status === 0 && parseProjectList(list.output)) {
    process.stdout.write(`   ✅ มี project "${PROJECT_NAME}" อยู่แล้ว\n`);
    return 'exists';
  }
  if (classifyDeployFailure(`${listJson.output}\n${list.output}`) === 'auth') {
    process.stdout.write('   ❌ ยังไม่ล็อกอิน Cloudflare (หรือโทเคนหมดอายุ) — รัน: npx wrangler login\n');
    return 'auth';
  }
  process.stdout.write(`   ⚙️  มองไม่เห็น project ในรายการ — ลองสร้าง "${PROJECT_NAME}" (branch: ${PRODUCTION_BRANCH})\n`);
  // รันแบบ quiet: ถ้า project มีอยู่แล้วจริง wrangler จะพ่น ✘ [ERROR] code 8000002 ใส่จอ
  // ซึ่งไม่ใช่ความผิดพลาดของเรา (deploy ต่อได้ปกติ) จึงเก็บข้อความไว้แปลเองแล้วค่อยแสดงตอนจำเป็น
  const created = runWrangler(['pages', 'project', 'create', PROJECT_NAME, '--production-branch', PRODUCTION_BRANCH], { quiet: true });
  const kind = classifyDeployFailure(created.output);
  if (created.status === 0) {
    process.stdout.write(`   ✅ สร้าง project "${PROJECT_NAME}" แล้ว\n`);
    return 'created';
  }
  if (kind === 'exists') {
    process.stdout.write(`   ✅ project "${PROJECT_NAME}" มีอยู่แล้วบน Cloudflare (ข้ามขั้นสร้าง — deploy ต่อได้เลย)\n`);
    return 'exists';
  }
  if (kind === 'auth') {
    process.stdout.write('   ❌ ยังไม่ล็อกอิน Cloudflare — รัน: npx wrangler login แล้วค่อย deploy ใหม่\n');
    return 'auth';
  }
  process.stdout.write('   ❌ สร้าง project ไม่สำเร็จ — ข้อความจาก wrangler:\n');
  for (const line of created.output.split('\n').slice(-12)) if (line.trim()) process.stdout.write(`      ${line}\n`);
  process.stdout.write('      ลองรันเองดูข้อความเต็ม: npm run cf:project:create\n');
  return 'fatal';
}

async function deployWithRetry() {
  process.stdout.write('\n🚀 ขั้นที่ 3/4 — อัปโหลด dist/ ขึ้น Cloudflare Pages\n');
  const args = ['pages', 'deploy', OUTPUT_DIR, '--project-name', PROJECT_NAME, '--commit-dirty=true'];
  const attempts = RETRY_WAITS_SEC.length + 1;

  for (let attempt = 1; attempt <= attempts; attempt++) {
    if (attempt > 1) {
      const wait = RETRY_WAITS_SEC[attempt - 2] ?? 90;
      await countdown(wait, `รอให้ฝั่ง Cloudflare sync แล้วลองใหม่ (ครั้งที่ ${attempt}/${attempts})`);
    }
    process.stdout.write(`   ▶️  wrangler pages deploy (ครั้งที่ ${attempt}/${attempts})\n`);
    const res = runWrangler(args);
    if (res.status === 0 && /deployment complete|deployed|pages\.dev/i.test(res.output)) {
      return { ok: true, output: res.output };
    }
    if (res.status === 0) return { ok: true, output: res.output };

    const kind = classifyDeployFailure(res.output);
    if (kind === 'auth') {
      process.stdout.write('\n❌ ปัญหาล็อกอิน — รัน: npx wrangler login แล้วค่อย npm run cf:deploy ใหม่\n');
      return { ok: false, kind };
    }
    if (!isRetryable(kind)) {
      process.stdout.write('\n❌ deploy ไม่สำเร็จ (ไม่ใช่ error ที่รอแล้วหาย) — ดูข้อความข้างบน\n');
      return { ok: false, kind };
    }
    process.stdout.write(
      `   ⚠️  เจอ error ชนิด "${kind}" — ${
        kind === 'retry-project'
          ? 'project เพิ่งสร้าง/ยัง sync ไม่เสร็จ (code 8000007) ห้ามสร้าง project ซ้ำ'
          : 'เน็ตหรือฝั่ง Cloudflare ขัดจังหวะ'
      }\n`,
    );
  }
  process.stdout.write('\n❌ ลองครบทุกครั้งแล้วยังไม่ผ่าน — เช็คเน็ต/VPN หรือรัน npx wrangler login ใหม่\n');
  return { ok: false, kind: 'exhausted' };
}

/** หา path ของไฟล์ CSS หลักจาก HTML ของหน้าแรก (เช่น /assets/index-Ab12cd.css) */
export function extractCssAssetPath(html = '') {
  const m = String(html || '').match(/href="(\/[^"]*\/assets\/[^"]+\.css)"/) || String(html || '').match(/href="([^"]+\.css)"/);
  return m ? m[1] : '';
}

/** นับว่ามีฟอนต์ไทยที่โฮสต์เองปรากฏใน CSS กี่จุด (0 = build ที่ deploy ไปไม่มีฟอนต์ไทย) */
export function countThaiFontFaces(css = '') {
  return (String(css || '').match(/Noto Sans Thai Variable/g) || []).length;
}

/**
 * ตรวจเว็บ production ตัวจริงหลัง deploy ว่าได้ build ที่มีฟอนต์ไทยขึ้นไป ไม่ใช่ dist เก่า
 * (เคยเจอจริง: deploy จากเครื่องด้วย dist ที่ไม่ได้ build ใหม่ → เว็บถอยกลับไปเวอร์ชันที่ฟอนต์ไทยพัง)
 * @returns {Promise<{state:'ok'|'missing'|'no-css'|'offline', count?:number, cssPath?:string, detail?:string}>}
 */
export async function verifyProductionFonts(baseUrl) {
  try {
    const html = await (await fetch(`${baseUrl}/`, { headers: { 'cache-control': 'no-cache' } })).text();
    const cssPath = extractCssAssetPath(html);
    if (!cssPath) return { state: 'no-css', detail: 'ไม่เจอ <link> ไปไฟล์ CSS ในหน้าแรก' };
    const css = await (await fetch(`${baseUrl}${cssPath}`)).text();
    const count = countThaiFontFaces(css);
    return count > 0 ? { state: 'ok', count, cssPath } : { state: 'missing', cssPath };
  } catch (err) {
    return { state: 'offline', detail: err?.message || String(err) };
  }
}

async function postDeployAdvice() {
  process.stdout.write('\n🩺 ขั้นที่ 4/4 — ตรวจหลัง deploy\n');
  const baseUrl = `https://${PROJECT_NAME}.pages.dev`;
  const secrets = runWrangler(['pages', 'secret', 'list', '--project-name', PROJECT_NAME], { quiet: true });
  if (secrets.status === 0) {
    if (/GEMINI_API_KEY/.test(secrets.output)) {
      process.stdout.write('   ✅ ตั้ง GEMINI_API_KEY ไว้แล้ว (AI ตัวหลักพร้อม)\n');
    } else {
      process.stdout.write(
        '   ⚠️  ยังไม่มี GEMINI_API_KEY — เว็บยังใช้งานได้ (จะวิ่ง Workers AI แล้วค่อยลงโหมดสำรองในเครื่อง)\n' +
          '      ถ้าอยากได้คำตอบแม่นขึ้น: npm run cf:secret:gemini แล้ว npm run cf:deploy อีกรอบ\n',
      );
    }
    const hasId = /BIGGO_CLIENT_ID/.test(secrets.output);
    const hasSecret = /BIGGO_CLIENT_SECRET/.test(secrets.output);
    if (hasId && hasSecret) {
      process.stdout.write('   ✅ ตั้งใบรับรอง BigGo ไว้ครบทั้ง 2 ตัว\n');
      process.stdout.write('      ตรวจว่าขอโทเคนจาก BigGo ผ่านจริง: npm run cf:biggo:check\n');
      process.stdout.write('      (configured:true บอกแค่ว่ามีค่าอยู่ — ไม่ได้แปลว่าใบรับรองไม่หมดอายุ)\n');
    } else if (hasId || hasSecret) {
      process.stdout.write(`   ⚠️  มีใบรับรอง BigGo แค่ข้างเดียว (${hasId ? 'BIGGO_CLIENT_ID' : 'BIGGO_CLIENT_SECRET'}) — ต้องมีทั้งคู่ ถึงจะขอโทเคนได้\n`);
      process.stdout.write('      ตั้งใหม่ให้ครบ: npm run cf:secret:biggo แล้ว npm run cf:deploy อีกรอบ\n');
    }
  }

  const fonts = await verifyProductionFonts(baseUrl);
  if (fonts.state === 'ok') {
    process.stdout.write(`   ✅ เว็บ production มีฟอนต์ไทยที่โฮสต์เอง (${fonts.count} จุดใน ${fonts.cssPath})\n`);
  } else if (fonts.state === 'missing') {
    process.stdout.write('   ❌ เว็บ production ที่ได้ **ไม่มีฟอนต์ไทย** — น่าจะเพิ่งอัปโหลด dist เก่าทับของใหม่\n');
    process.stdout.write(`      (${fonts.cssPath} ไม่มี "Noto Sans Thai Variable")\n`);
    process.stdout.write('      แก้: npm run build แล้ว npm run cf:deploy อีกรอบ (หรือ npm run cf:release จบในคำสั่งเดียว)\n');
  } else if (fonts.state === 'no-css') {
    process.stdout.write(`   ⚠️  ตรวจฟอนต์บน production ไม่ได้: ${fonts.detail}\n`);
  } else {
    process.stdout.write(`   ⚠️  ตรวจฟอนต์บน production ไม่ได้ (${fonts.detail}) — เครื่องนี้อาจไม่ออกเน็ต\n`);
    process.stdout.write(`      ตรวจเอง: curl -s ${baseUrl}/ | grep -oE '/assets/[^"]+\\.css'\n`);
  }

  process.stdout.write(
    `\n   ทดสอบ production:\n` +
      `     curl ${baseUrl}/api/health\n` +
      `     curl ${baseUrl}/api/public-ai/status\n` +
      `     npm run cf:biggo:check   # ใบรับรอง BigGo ใช้ได้จริงไหม (ค้นด้วยรูป)\n` +
      `   เปิดเว็บในมือถือที่ร้านได้เลย — ไม่ต้องล็อกอิน\n\n`,
  );
}

async function main() {
  process.stdout.write(`\n⛅️  MotorBoy Shop → Cloudflare Pages (project: ${PROJECT_NAME}, branch: ${PRODUCTION_BRANCH})\n`);
  if (!preflight()) process.exit(1);

  const projectState = ensureProject();
  if (projectState === 'auth' || projectState === 'fatal') process.exit(1);
  if (shouldWaitAfterCreate(projectState)) {
    await countdown(WAIT_AFTER_CREATE_SEC, 'รอให้ Cloudflare sync project ใหม่ก่อนอัปโหลด (กัน error code 8000007)');
  }

  const result = await deployWithRetry();
  if (!result.ok) process.exit(1);

  await postDeployAdvice();
  process.stdout.write('✅ deploy สำเร็จ\n\n');
}

// รันเฉพาะตอนถูกเรียกตรงๆ (ตอนถูก import เพื่อเทสต์จะไม่ deploy จริง)
const invokedDirectly = process.argv[1] && /cf-deploy\.mjs$/.test(process.argv[1]);
if (invokedDirectly) {
  main().catch((err) => {
    console.error('\nสคริปต์ deploy พังระหว่างรัน:', err);
    process.exit(1);
  });
}
