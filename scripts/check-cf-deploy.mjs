#!/usr/bin/env node
// เช็คความพร้อมก่อน deploy ขึ้น Cloudflare Pages (แผนฟรี)
// รันอัตโนมัติก่อน `npm run cf:deploy` — เจอปัญหาจะบอกวิธีแก้เป็นภาษาไทยแล้วหยุด (ไม่ deploy ของพังขึ้นไป)
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { listFontFiles, staleSources } from './dist-checks.mjs';

const root = process.cwd();
const errors = [];
const warns = [];
const ok = [];

function read(path) {
  try {
    return readFileSync(join(root, path), 'utf-8');
  } catch {
    return null;
  }
}

// ---------- 1) wrangler.toml ----------
const wrangler = read('wrangler.toml');

// ⚠️ Pages project ไม่รับ [build] — เคยใส่จริง (อยากให้แดชบอร์ด Cloudflare build เองได้) แล้วขั้น deploy พังทั้งรอบ
// ทั้งที่ checkout/npm ci/lint/เทสต์/build/migrate D1 ผ่านหมด (deploy run 46362700835 บน main@1040e47)
// wrangler ฟ้องว่า: Configuration file for Pages projects does not support "build"
// ตรวจแบบข้อความธรรมดาได้เพราะ wrangler มอง section เป็นบรรทัดขึ้นต้นด้วย [build] (คอมเมนต์ที่เขียนเตือนไว้ไม่โดน)
if (/^\s*\[build\]/m.test(wrangler)) {
  errors.push('wrangler.toml มี section [build] — Pages project ไม่รองรับ wrangler จะปฏิเสธ config ทั้งไฟล์และ deploy พังทันที (ถอดออก แล้วไปตั้ง Build command ในแดชบอร์ด Cloudflare แทน: Settings → Builds & deployments)');
} else {
  ok.push('wrangler.toml ไม่มี [build] (คีย์ที่ Pages project ไม่รับ — เคยทำ deploy พังทั้งรอบมาแล้ว)');
}
if (!wrangler) {
  errors.push('ไม่พบ wrangler.toml — ไฟล์นี้คือตัวตั้ง binding ทั้งหมดของ Cloudflare Pages');
} else {
  if (!/pages_build_output_dir\s*=\s*"dist"/.test(wrangler)) {
    errors.push('wrangler.toml ต้องมี pages_build_output_dir = "dist"');
  } else {
    ok.push('wrangler.toml ชี้ output ไปที่ dist/');
  }

  if (/database_id\s*=\s*"PUT_YOUR_D1_ID_HERE"/.test(wrangler)) {
    const localId = (() => {
      try {
        return JSON.parse(read('.cf.local.json') || '{}').database_id || '';
      } catch {
        return '';
      }
    })();
    errors.push(
      'ยังไม่ได้ใส่ database_id ของ D1 (ยังเป็น PUT_YOUR_D1_ID_HERE)\n' +
        (localId
          ? `    พบ id ที่บันทึกไว้ในเครื่องแล้ว (${localId}) — รัน: npm run cf:d1:apply`
          : '    วิธีแก้: รัน  npx wrangler d1 create motorboy-db\n' +
            '    แล้วเซฟลงเครื่องด้วย  npm run cf:d1:save -- <database_id>\n' +
            '    (ถ้า repo นี้เชื่อม Cloudflare Pages แบบ Git integration ไว้ ต้อง commit ค่าจริงด้วย\n' +
            '     ไม่งั้น build ฝั่งคลาวด์จะพัง — ดู check "Cloudflare Pages" บน GitHub)\n' +
            '    (ค่าจะถูกเก็บใน .cf.local.json ที่ git ไม่ติดตาม → git pull ไม่ชนอีก\n' +
            '     อย่าแก้ wrangler.toml ด้วยมือ เพราะครั้งหน้าที่ repo แก้ไฟล์นี้ pull จะค้าง)')
    );
  } else if (/database_id\s*=\s*"([0-9a-f-]{36})"/i.test(wrangler)) {
    ok.push('ใส่ database_id ของ D1 แล้ว');
  } else {
    warns.push('wrangler.toml ไม่มี database_id ที่ดูเป็น UUID — เช็คว่าสร้าง D1 หรือยัง');
  }

  if (/binding\s*=\s*"DB"/.test(wrangler)) {
    ok.push('binding D1 ชื่อ DB พร้อมใช้');
  } else {
    errors.push('wrangler.toml ต้องมี [[d1_databases]] binding = "DB"');
  }

  const m = wrangler.match(/compatibility_date\s*=\s*"(\d{4}-\d{2}-\d{2})"/);
  if (!m) {
    errors.push('wrangler.toml ต้องมี compatibility_date');
  } else {
    const todayStr = new Date().toISOString().slice(0, 10);
    // เทียบเป็นวัน (YYYY-MM-DD) ตรงๆ ไม่ปัดเศษจากเวลาที่เหลือในวัน
    const daysAhead = Math.round((new Date(m[1] + 'T00:00:00Z') - new Date(todayStr + 'T00:00:00Z')) / 86_400_000);
    // "เป็นอดีต" ไม่ใช่ปัญหา: Cloudflare ให้ตั้ง compatibility_date ตายตัวไว้แล้วปล่อยทิ้ง
    // (ของเก่าเคยเตือนทุกวัน → ทำให้ repo ต้องแก้ wrangler.toml เรื่อยๆ และเป็นต้นเหตุให้เครื่องร้าน
    //  ที่แก้ไฟล์นี้ไว้ git pull ไม่ผ่าน) จึงเตือนเฉพาะกรณีที่พังจริงเท่านั้น
    if (daysAhead > 0) {
      warns.push(`compatibility_date (${m[1]}) เป็นอนาคตอีก ${daysAhead} วัน — Cloudflare อาจยังไม่รู้จัก runtime วันนี้ ควรใช้วันในอดีต`);
    } else if (daysAhead < -730) {
      warns.push(`compatibility_date (${m[1]}) เก่ากว่า 2 ปี — ใช้ได้ แต่ถ้าอยากได้บั๊กฟิกของ Workers runtime ให้อัปเดตเป็นวันใกล้ๆ นี้`);
    } else {
      ok.push(`compatibility_date ${m[1]} ตั้งตายตัวไว้และไม่อยู่ในอนาคต — ไม่ต้องไล่ตามวันที่`);
    }
  }

  // Cloudflare Pages แบบ Git integration จะ build บนเครื่องของมันเอง — ถ้าไม่ล็อก Node ไว้
  // จะได้ Node คนละรุ่นกับที่เทสต์ในเครื่อง/CI แล้วพังแบบไม่ซ้ำรอย (Cloudflare อ่าน .nvmrc หรือ env NODE_VERSION)
  const nvmrc = read('.nvmrc');
  if (nvmrc && /^\s*\d+/.test(nvmrc)) {
    ok.push(`.nvmrc ล็อก Node ${nvmrc.trim()} ให้ build ฝั่ง Cloudflare (ตรงกับ CI)`);
  } else if (pkg.engines?.node) {
    warns.push(`ไม่มี .nvmrc (มีแค่ engines.node = ${pkg.engines.node}) — Cloudflare Pages อาจใช้ Node คนละรุ่นกับที่เทสต์ไว้`);
  } else {
    warns.push('ไม่มีทั้ง .nvmrc และ engines.node — Cloudflare Pages จะเดารุ่น Node เอง เสี่ยง build พังแบบไม่ซ้ำรอย');
  }

  // ---- Workers AI binding for Whisper speech-to-text only (Notebook and Android input) ----
  // Pages ไม่ผูก binding AI ให้เอง และแดชบอร์ดก็ล็อกไว้ ("managed through wrangler.toml")
  // ถ้า voice-note/transcribe ใช้ env.AI แต่ไม่ได้ประกาศ [ai] ในไฟล์นี้ → Whisper route ใช้ไม่ได้
  // Chat/vision ไม่พึ่ง Workers AI; Gemini ใช้ GEMINI_API_KEY ฝั่ง server และมี Local-0.1 fallback เสมอ
  const usesWorkersAi = listFunctionFiles(join(root, 'functions')).some((f) => /env\??\.AI\b/.test(read(f) || ''));
  const hasAiBinding = /^\[ai\]\s*$/m.test(wrangler) && /binding\s*=\s*"AI"/.test(wrangler);
  if (usesWorkersAi && !hasAiBinding) {
    errors.push(
      'Notebook/Android speech-to-text ใช้ env.AI (Workers AI Whisper) แต่ wrangler.toml ยังไม่ประกาศ binding\n' +
        '      เพิ่มบรรทัดนี้แล้ว deploy ใหม่:  [ai]  /  binding = "AI"\n' +
        '      (เพิ่มในแดชบอร์ดไม่ได้ — Cloudflare ล็อกไว้เพราะ binding ของ project นี้จัดการผ่าน wrangler.toml)\n' +
        '      ตรวจหลัง deploy: npm run cf:ai:check → ดู voiceTranscription.workersAiReady; ถ้าไม่พร้อมใช้การพิมพ์แทนได้',
    );
  } else if (usesWorkersAi && hasAiBinding) {
    ok.push('binding Workers AI (AI) ประกาศไว้ใน wrangler.toml — Whisper speech-to-text route พร้อมใช้งาน');
  }
}

/** ไล่ไฟล์โค้ดใต้ functions/ (รวมโฟลเดอร์ย่อย) เพื่อสแกนว่ามีการใช้ binding ไหนบ้าง */
function listFunctionFiles(dir) {
  if (!existsSync(dir)) return [];
  const out = [];
  const walk = (p) => {
    for (const e of readdirSync(p, { withFileTypes: true })) {
      const fp = join(p, e.name);
      if (e.isDirectory()) walk(fp);
      else if (/\.(ts|js)$/.test(e.name)) out.push(fp.slice(root.length + 1));
    }
  };
  walk(dir);
  return out;
}

// ---------- 2) dist/ ----------
if (!existsSync(join(root, 'dist', 'index.html'))) {
  errors.push('ยังไม่มี dist/index.html — รัน  npm run build  ก่อน deploy');
} else {
  ok.push('dist/ พร้อม (build แล้ว)');
  for (const f of ['_redirects', '_headers']) {
    if (existsSync(join(root, 'dist', f))) ok.push(`dist/${f} พร้อม`);
    else warns.push(`ไม่พบ dist/${f} — เช็คว่า public/${f} ยังมีอยู่`);
  }
  const total = dirSize(join(root, 'dist'));
  const mb = total / 1_048_576;
  if (mb > 25000) errors.push(`dist/ ใหญ่ ${mb.toFixed(0)} MB เกินโควต้า Pages (25 GB รวม)`);
  else ok.push(`ขนาด dist/ รวม ${mb.toFixed(1)} MB (โควต้าฟรี 25 GB)`);

  // ---- กัน deploy "ของเก่าทับของใหม่" ----
  // เจอจริงบนเครื่องเจ้าของร้าน: pull โค้ดใหม่แล้วแต่รัน cf:deploy โดยไม่ build ใหม่
  // → อัปโหลด dist เก่าขึ้นทับ production ที่ CI เพิ่ง deploy ไว้ (ของใหม่อย่างฟอนต์ไทยหายจากเว็บจริง)
  const stale = staleSources(root);
  if (stale.length > 0) {
    errors.push(
      `dist/ เก่ากว่าโค้ด — ไฟล์แหล่งที่แก้ไขใหม่กว่า dist/index.html: ${stale.slice(0, 4).join(', ')}${stale.length > 4 ? ` (+${stale.length - 4} ไฟล์)` : ''}\n` +
        '      รัน npm run build ก่อน (หรือใช้ npm run cf:release = pull → เทสต์ 12 ชุด → build → deploy จบในคำสั่งเดียว)\n' +
        '      ไม่งั้นจะอัปโหลดเว็บเวอร์ชันเก่าขึ้นทับของใหม่ที่ deploy ไว้แล้ว',
    );
  } else {
    ok.push('dist/ ใหม่กว่าโค้ดทุกไฟล์ (ไม่เป็นการเอาของเก่าขึ้นทับของใหม่)');
  }

  // ---- กัน deploy เว็บที่ไม่มีฟอนต์ไทย (บั๊กที่เคยทำให้ผังอะไหล่แท้ฟอนต์พัง) ----
  const mainTsx = existsSync(join(root, 'src', 'main.tsx')) ? readFileSync(join(root, 'src', 'main.tsx'), 'utf-8') : '';
  if (mainTsx.includes('@fontsource')) {
    const fonts = listFontFiles(join(root, 'dist', 'assets'));
    if (fonts.length === 0) {
      errors.push(
        'โค้ดสั่งโฮสต์ฟอนต์เอง (@fontsource ใน src/main.tsx) แต่ไม่พบไฟล์ .woff2 ใน dist/assets\n' +
          '      deploy ไปแล้วภาษาไทยจะตกฟอนต์ระบบ (ผังอะไหล่แท้/ป้าย AI เพี้ยน) — รัน npm run build ใหม่\n' +
          '      ถ้า build แล้วยังไม่มี: เช็คว่า npm ci ติดตั้งแพ็กเกจ @fontsource-* ครบตาม package.json',
      );
    } else {
      const kb = fonts.reduce((sum, f) => sum + f.size, 0) / 1024;
      const woff2 = fonts.filter((f) => f.name.endsWith('.woff2')).length;
      const legacy = fonts.length - woff2;
      ok.push(`ฟอนต์ที่โฮสต์เองอยู่ใน dist ครบ: woff2 ${woff2} ไฟล์${legacy > 0 ? ` + woff สำรอง ${legacy} ไฟล์` : ''} (รวม ${kb.toFixed(0)} KB)`);
      if (woff2 < 20) {
        warns.push(`พบ woff2 แค่ ${woff2} ไฟล์ (ปกติ 34 ไฟล์: ไทย + ละติน + โมโน + หัวข้อ) — เช็คว่า import @fontsource ใน src/main.tsx หายไปไหม`);
      }
    }
  }
}


function dirSize(p) {
  let sum = 0;
  for (const e of readdirSync(p, { withFileTypes: true })) {
    const fp = join(p, e.name);
    if (e.isDirectory()) sum += dirSize(fp);
    else {
      try {
        sum += readFileSync(fp).length;
      } catch {
        /* ข้าม */
      }
    }
  }
  return sum;
}

// ---------- 3) migrations + functions ----------
const migrations = existsSync(join(root, 'migrations')) ? readdirSync(join(root, 'migrations')).filter((f) => f.endsWith('.sql')) : [];
if (migrations.length === 0) errors.push('ไม่พบ migrations/*.sql — D1 จะไม่มีตารางให้ใช้');
else ok.push(`มี migration ${migrations.length} ไฟล์: ${migrations.join(', ')}`);

const routes = [];
function walk(dir, prefix) {
  if (!existsSync(dir)) return;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const fp = join(dir, e.name);
    if (e.isDirectory()) walk(fp, `${prefix}/${e.name}`);
    else if (e.name.endsWith('.ts') && !e.name.startsWith('_')) {
      const name = e.name.replace(/\.ts$/, '');
      if (name.startsWith('[[') && name.endsWith(']]')) routes.push(`${prefix}/* (catch-all)`);
      else if (name.startsWith('[')) routes.push(`${prefix}/:${name.replace(/\[|\]/g, '')}`);
      else routes.push(name === 'index' ? prefix || '/' : `${prefix}/${name}`);
    }
  }
}
walk(join(root, 'functions', 'api'), '/api');
if (routes.length < 8) errors.push(`พบ Pages Functions แค่ ${routes.length} เส้นทาง — น่าจะขาดไฟล์`);
else ok.push(`Pages Functions พร้อม ${routes.length} เส้นทาง: ${routes.sort().join(', ')}`);

if (!read('functions/_shared.ts')) errors.push('ไม่พบ functions/_shared.ts (ตัวช่วยกลางของทุก endpoint)');

// ---------- 4) package.json ----------
const pkg = JSON.parse(read('package.json') || '{}');
for (const s of ['cf:deploy', 'cf:db:migrate:remote', 'cf:dev', 'cf:project:create', 'cf:project:list', 'cf:d1:save', 'cf:update', 'cf:release', 'cf:secret:biggo', 'cf:secret:list']) {
  if (!pkg.scripts?.[s]) errors.push(`package.json ขาด script "${s}"`);
}
if (pkg.scripts?.['cf:project:create']?.includes('pages project create')) {
  ok.push('มี npm run cf:project:create สำหรับสร้าง Pages project ครั้งแรก');
}
// cf:deploy ต้องวิ่งผ่าน scripts/cf-deploy.mjs ซึ่งสร้าง project ให้เองถ้ายังไม่มี
// + retry อัตโนมัติเมื่อเจอ race ของฝั่ง Cloudflare (code 8000007) และแนบ --commit-dirty=true
const deployScript = read('scripts/cf-deploy.mjs');
if (pkg.scripts?.['cf:deploy']?.includes('scripts/cf-deploy.mjs') && deployScript) {
  ok.push('cf:deploy ใช้ scripts/cf-deploy.mjs (สร้าง project ให้อัตโนมัติ + retry เมื่อเจอ code 8000007)');
  for (const [needle, label] of [
    ['--commit-dirty=true', 'แนบ --commit-dirty=true (ไม่ติดคำเตือน uncommitted changes)'],
    ["'project', 'create'", 'สร้าง Pages project ให้เองถ้ายังไม่มี'],
    ['8000007', 'รู้จัก error code 8000007 (project เพิ่งสร้าง ยัง sync ไม่เสร็จ)'],
    ['authentication error', 'แยกปัญหาล็อกอินออกจากรอแล้วหาย (จะได้ไม่ retry เปลืองเวลา)'],
  ]) {
    if (deployScript.includes(needle)) ok.push(`cf-deploy.mjs: ${label}`);
    else errors.push(`scripts/cf-deploy.mjs ขาด "${needle}" — ${label}`);
  }
} else {
  errors.push('cf:deploy ต้องชี้ไปที่ scripts/cf-deploy.mjs (ตัวที่สร้าง project + retry ให้อัตโนมัติ)');
}

// cf:release คือคำสั่งเดียวจบของร้าน: pull ปลอดภัย + รันเทสต์ก่อน + deploy
const release = String(pkg.scripts?.['cf:release'] || '');
if (release.includes('cf-update.mjs') && release.includes('--test') && release.includes('--deploy')) {
  ok.push('cf:release พร้อมใช้ (pull ปลอดภัย → รันชุดเทสต์ → build → deploy ในคำสั่งเดียว)');
} else {
  errors.push('cf:release ต้องเป็น "node scripts/cf-update.mjs --test --deploy"');
}

// Remove credentials saved by older app versions while keeping the provider-key editor out of Settings.
const appSource = read('src/App.tsx') || '';
const migrationSource = read('src/lib/aiConfigMigration.ts') || '';
const settingsSource = read('src/components/SettingsModal.tsx') || '';
const legacySecretFields = migrationSource.match(/const CLIENT_SECRET_FIELDS\s*=\s*\[([\s\S]*?)\]\s*as const/);
const removesLegacySecrets = Boolean(
  legacySecretFields
  && ['geminiApiKey', 'geminiModel', 'apiKey', 'api_key', 'GEMINI_API_KEY'].every((field) => legacySecretFields[1].includes(`'${field}'`))
  && migrationSource.includes('for (const key of CLIENT_SECRET_FIELDS) delete clean[key]'),
);
if (appSource.includes('migrateAIConfig(aiConfig)') && migrationSource.includes('migrateAIConfig')
  && removesLegacySecrets
  && !settingsSource.includes('geminiApiKey') && !settingsSource.includes('API Key')) {
  ok.push('legacy credentials are removed by migration; Settings has no provider-key editor');
} else {
  errors.push('ต้องลบ credentials จาก config เดิมโดยไม่แสดงช่อง API key ใน Settings');
}

// database_id ประจำเครื่องต้องไม่มีวันหลุดขึ้น repo
if (/^\.cf\.local\.json$/m.test(read('.gitignore') || '')) {
  ok.push('.gitignore ซ่อน .cf.local.json แล้ว (database_id ประจำเครื่องจะไม่หลุดขึ้น repo)');
} else {
  errors.push('.gitignore ต้องมีบรรทัด .cf.local.json — ไม่งั้น database_id ประจำเครื่องจะถูก commit ขึ้น repo');
}
if (!pkg.devDependencies?.wrangler) warns.push('ไม่มี wrangler ใน devDependencies — ต้องใช้ npx wrangler แทน (ช้ากว่าเพราะดาวน์โหลดทุกครั้ง)');
else ok.push(`wrangler ${pkg.devDependencies.wrangler} อยู่ใน devDependencies`);

// ---------- 5) ของที่ไม่ควรหลุดขึ้น deploy ----------
if (existsSync(join(root, '.dev.vars'))) {
  ok.push('มี .dev.vars (ตัวแปรสำหรับทดสอบในเครื่อง) — ต้องไม่ถูก commit');
}
function walkTs(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const fp = join(dir, e.name);
    if (e.isDirectory()) walkTs(fp, out);
    else if (/\.(ts|js|toml|json)$/.test(e.name)) out.push(fp);
  }
  return out;
}
const leakFiles = walkTs(join(root, 'functions'))
  .concat(['wrangler.toml'].map((f) => join(root, f)))
  .filter((f) => {
    const t = read(f) || '';
    // ตรวจคีย์ provider ที่ยังรองรับจริง (OpenAI/Anthropic) ในไฟล์ deploy-side เท่านั้น
    return /sk-ant-[0-9A-Za-z_\-]{20,}|sk-[A-Za-z0-9_\-]{20,}/.test(t);
  });
if (leakFiles.length) {
  errors.push(`พบ API key จริงฝังในโค้ด: ${leakFiles.join(', ')} — ลบออกแล้วตั้งผ่าน wrangler pages secret put แทน`);
} else {
  ok.push('ไม่มี API key ฝังใน functions/ หรือ wrangler.toml');
}

// ---------- สรุป ----------
console.log('\n🔍  ตรวจความพร้อม Cloudflare Pages (แผนฟรี)\n');
for (const o of ok) console.log(`  ✅ ${o}`);
for (const w of warns) console.log(`  ⚠️  ${w}`);
for (const e of errors) console.log(`  ❌ ${e}`);
console.log('');

if (errors.length) {
  console.log(`❌ ยังไม่พร้อม deploy — เจอ ${errors.length} ปัญหา (แก้ตามข้างบนแล้วรันใหม่)\n`);
  console.log('   คู่มือฉบับเต็ม: docs/DEPLOY_CLOUDFLARE.md\n');
  process.exit(1);
}
console.log(warns.length ? `⚠️  พร้อม deploy (มี ${warns.length} คำเตือน ควรดูก่อน)\n` : '✅ พร้อม deploy ขึ้น Cloudflare Pages แล้ว\n');

console.log('   📌 npm run cf:release = คำสั่งเดียวจบของร้าน (pull ปลอดภัย → เทสต์ 12 ชุด → build → deploy)');
console.log('   📌 npm run cf:update   = อัปเดตโค้ดอย่างเดียว (เก็บ database_id → pull → build → ใส่ id กลับ)');
console.log('   📌 npm run cf:deploy ทำให้เองครบ: ตรวจความพร้อม → สร้าง Pages project ถ้ายังไม่มี');
console.log('      → รอ 30 วินาทีให้ Cloudflare sync → อัปโหลด dist/ → retry อัตโนมัติ (20/45/90 วินาที)');
console.log('      ถ้าเจอ "Project not found [code: 8000007]" หรือ "fetch failed" สคริปต์จะรอแล้วลองใหม่เอง');
console.log('      กรณีเดียวที่ต้องทำมือ: "Authentication error" → รัน npx wrangler login\n');
