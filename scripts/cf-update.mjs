#!/usr/bin/env node
/**
 * npm run cf:update   — อัปเดตโค้ดจาก repo อย่างปลอดภัย (ไม่ deploy)
 * npm run cf:release  — อัปเดต + รันเทสต์ + build + deploy ขึ้น Cloudflare (คำสั่งเดียวจบ)
 *
 * เคยเกิดจริง: เครื่องร้านแก้ wrangler.toml ไว้ (ใส่ database_id) แล้ว
 *   git pull → error: Your local changes to the following files would be overwritten by merge: wrangler.toml
 * ทำให้เครื่องค้างอยู่บนโค้ดเก่าทั้งที่คิดว่าอัปเดตแล้ว (cf:deploy จึงไปวิ่งสคริปต์รุ่นเก่า)
 *
 * ลำดับสำคัญมาก — "เช็คก่อน แล้วค่อยทิ้งของในเครื่อง" ห้ามสลับ:
 *   1) กันของหาย: ถ้า wrangler.toml มี database_id จริง แต่ยังไม่ได้บันทึก → เซฟลง .cf.local.json
 *   2) เช็คก่อนว่า pull ได้จริงไหม (fetch + ต้อง fast-forward ได้ + ต้องมี upstream + ต้องอยู่ main)
 *      → ถ้าไม่ได้ ให้หยุดทันทีโดยยังไม่แตะไฟล์ใดๆ ในเครื่อง
 *   3) คืนไฟล์ที่ repo เป็นเจ้าของ (wrangler.toml, package-lock.json)
 *   4) merge แบบ fast-forward
 *   5) npm ci เฉพาะเมื่อจำเป็น (lock เปลี่ยน หรือ node_modules หาย/ไม่ครบ)
 *   6) รันเทสต์ทั้ง 12 ชุด (--test / cf:release) — ตกแม้แต่ข้อเดียวคือหยุด ไม่ปล่อยขึ้น production
 *   7) npm run build
 *   8) ฉีด database_id ของเครื่องกลับเข้า wrangler.toml
 *   9) deploy (--deploy / cf:release) — ผ่าน npm run cf:deploy ซึ่งตรวจความพร้อม + retry ให้เอง
 *
 * ห้ามรันสคริปต์นี้ในโฟลเดอร์ที่กำลังแก้โค้ดอยู่ (มันจะทิ้งการแก้ wrangler.toml / package-lock.json ตามออกแบบ)
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readLocalD1Id, writeLocalD1Id, readWranglerD1Id, wranglerHasRealD1Id, syncWranglerFromLocal, resolveD1Id, LOCAL_FILE } from './cf-local-id.mjs';

const root = process.cwd();
/** ไฟล์ที่ repo เป็นเจ้าของ — เครื่องแก้ได้ชั่วคราว แต่ต้องคืนก่อน pull */
export const OWNED_FILES = ['wrangler.toml', 'package-lock.json'];
/** เทสต์ที่ต้องผ่านก่อนปล่อยขึ้น production (รันออฟไลน์ ไม่ต้องมีเน็ต/คีย์/ฐานข้อมูลจริง) */
export const RELEASE_TESTS = ['test:bill', 'test:inventory', 'test:inventory-planning', 'test:offline', 'test:cf', 'test:express', 'test:catalog', 'test:cal', 'test:ev', 'test:ai-config', 'test:gemini-api', 'test:biggo', 'test:ux', 'test:mascot-activity', 'test:mascot-characters', 'test:dept', 'test:real-data', 'test:field-symptom'];

/** อ่าน flag จาก argv — npm ส่ง "--" มาคั่นตอนใช้ `npm run cf:release -- --test` จึงต้องกรองทิ้ง */
export function parseFlags(argv = []) {
  const list = Array.isArray(argv) ? argv : [];
  return new Set(list.filter((a) => typeof a === 'string' && a.startsWith('--') && a !== '--'));
}

function git(args, { quiet = false } = {}) {
  const res = spawnSync('git', args, { cwd: root, encoding: 'utf-8', stdio: ['ignore', 'pipe', 'pipe'] });
  // ตัดเฉพาะช่องว่างท้ายข้อความ — ห้าม trim ทั้งก้อน เพราะ `git status --porcelain`
  // ขึ้นต้นบรรทัดด้วยรหัสสถานะ 2 ตัวที่มักมีช่องว่างนำหน้า (" M file") การ trim จะกินช่องว่างนั้นไป
  const out = `${res.stdout || ''}${res.stderr || ''}`.replace(/\s+$/, '');
  if (!quiet && out) process.stdout.write(out + '\n');
  return { status: res.status ?? 1, output: out };
}

function npm(args, { quiet = false } = {}) {
  const res = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', args, {
    cwd: root,
    stdio: quiet ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    encoding: quiet ? 'utf-8' : undefined,
  });
  return { status: res.status ?? 1, output: `${res.stdout || ''}${res.stderr || ''}` };
}

function readText(path) {
  try {
    return readFileSync(join(root, path), 'utf-8');
  } catch {
    return '';
  }
}

/** ชื่อไฟล์ที่ git มองว่าถูกแก้ในเครื่อง (จากผล --porcelain) */
export function parseDirtyFiles(porcelainOutput = '') {
  return String(porcelainOutput || '')
    .split('\n')
    .map((line) => {
      // รหัสสถานะ 2 ตัว (เช่น " M", "M ", "??") ตามด้วยเว้นวรรคแล้วค่อยเป็นชื่อไฟล์
      const m = line.match(/^\s*[MADRCU?!]{1,2}\s+(.+)$/);
      return m ? m[1].trim() : '';
    })
    .filter(Boolean);
}

function stop(message) {
  process.stdout.write(`\n${message}\n\n`);
  process.exit(1);
}

async function main() {
  const flags = parseFlags(process.argv.slice(2));
  const wantTests = flags.has('--test');
  const wantDeploy = flags.has('--deploy');
  const state = { upToDate: false, headBefore: '', headAfter: '' };

  process.stdout.write(
    `\n🔄 ${wantDeploy ? 'ปล่อยรุ่นขึ้น Cloudflare' : 'อัปเดตโค้ดจาก repo'} (แบบไม่ทำให้ git pull ค้าง)` +
      `${wantTests ? ' + รันเทสต์ก่อน' : ''}\n`,
  );

  if (!existsSync(join(root, '.git'))) {
    stop('❌ โฟลเดอร์นี้ไม่ใช่ git repo — cd ไปที่โฟลเดอร์ motorboy-shop ก่อน');
  }

  // ---------- 1) กันของหาย (ไม่แตะไฟล์ repo) ----------
  const stepSaveId = () => {
    const wranglerBefore = readText('wrangler.toml');
    const localBefore = readLocalD1Id(root);
    if (wranglerHasRealD1Id(wranglerBefore) && !localBefore) {
      const id = readWranglerD1Id(wranglerBefore);
      writeLocalD1Id(id, root);
      process.stdout.write(`   💾 พบ id ใน wrangler.toml แต่ยังไม่ได้บันทึก → เซฟลง ${LOCAL_FILE} แล้ว (${id})\n`);
    } else if (resolveD1Id(root)) {
      process.stdout.write(`   ✅ มี database_id ของเครื่องนี้อยู่แล้ว (${resolveD1Id(root)})\n`);
    } else {
      process.stdout.write(`   ⚠️  ยังไม่มี database_id ทั้งใน ${LOCAL_FILE}, env D1_DATABASE_ID และ wrangler.toml\n`);
      process.stdout.write('      (ไม่เป็นไร — ตอนตรวจความพร้อม deploy จะเตือนให้อีกครั้ง)\n');
    }
  };

  // ---------- 2) เช็คว่า pull ได้จริงไหม ก่อนทิ้งอะไรในเครื่อง ----------
  const stepPreflight = () => {
    const branch = git(['rev-parse', '--abbrev-ref', 'HEAD'], { quiet: true }).output;
    if (branch !== 'main') {
      stop(
        `❌ ตอนนี้เครื่องอยู่ที่ branch "${branch}" ไม่ใช่ main — สคริปต์นี้ใช้กับเครื่องร้านที่เกาะ main เท่านั้น\n` +
          '   ถ้าตั้งใจจะทำ development ให้ใช้ git ด้วยมือ (หรือรัน npm run cf:deploy อย่างเดียว)',
      );
    }
    const upstream = git(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'], { quiet: true });
    if (upstream.status !== 0) {
      stop('❌ branch main ในเครื่องนี้ยังไม่ได้ผูกกับ upstream — รัน: git branch --set-upstream-to=origin/main main');
    }
    git(['fetch', 'origin']);
    const behind = Number(git(['rev-list', '--count', 'HEAD..@{u}'], { quiet: true }).output || '0');
    const ahead = Number(git(['rev-list', '--count', '@{u}..HEAD'], { quiet: true }).output || '0');
    if (!Number.isFinite(behind) || !Number.isFinite(ahead)) {
      stop('❌ อ่านสถานะ git ไม่ได้ — รัน git status ดูเองแล้วส่งข้อความมาให้ดู');
    }
    if (ahead > 0) {
      stop(
        `❌ เครื่องนี้มี commit ของตัวเอง ${ahead} commit ที่ยังไม่ได้ดันขึ้น repo (diverged)\n` +
          '   สคริปต์จะไม่ทิ้ง commit ของคุณ — ดูด้วย: git log --oneline @{u}..HEAD\n' +
          '   ถ้าเป็น commit ที่ไม่ได้ตั้งใจสร้างไว้: git reset --hard @{u} (ระวัง: ทิ้งงานในเครื่อง)',
      );
    }
    state.headBefore = git(['rev-parse', 'HEAD'], { quiet: true }).output;
    if (behind === 0) {
      state.upToDate = true;
      process.stdout.write(
        wantDeploy
          ? '   ✅ โค้ดเป็นรุ่นล่าสุดแล้ว — ข้ามขั้น pull ไป build/deploy ต่อ\n'
          : '   ✅ เป็นรุ่นล่าสุดอยู่แล้ว — ไม่ต้องทำอะไรต่อ\n',
      );
      if (!wantDeploy && !wantTests) process.stdout.write('\n');
      return;
    }
    process.stdout.write(`   ✅ มีของใหม่ ${behind} commit และ fast-forward ได้ ปลอดภัยที่จะอัปเดต\n`);
  };

  // ---------- 3) คืนไฟล์ที่ repo เป็นเจ้าของ ----------
  const stepRestore = () => {
    if (state.upToDate) {
      process.stdout.write('   ✅ ข้าม (ไม่มีอะไรต้อง pull)\n');
      return;
    }
    const dirty = parseDirtyFiles(git(['status', '--porcelain', '--', ...OWNED_FILES], { quiet: true }).output);
    if (dirty.length === 0) {
      process.stdout.write('   ✅ ไม่มีอะไรต้องคืน\n');
      return;
    }
    for (const file of dirty) process.stdout.write(`   ↩️  ทิ้งการแก้ในเครื่อง: ${file}\n`);
    const reset = git(['checkout', '--', ...OWNED_FILES], { quiet: true });
    if (reset.status !== 0) stop(`   ❌ คืนไฟล์ไม่สำเร็จ: ${reset.output}`);
  };

  // ---------- 4) merge ----------
  const stepMerge = () => {
    if (state.upToDate) {
      process.stdout.write('   ✅ ข้าม (เป็นรุ่นล่าสุดอยู่แล้ว)\n');
      return;
    }
    const merge = git(['merge', '--ff-only', '@{u}']);
    if (merge.status !== 0) stop('❌ merge แบบ fast-forward ไม่ผ่าน — ส่งข้อความข้างบนมาให้ดู');
    state.headAfter = git(['rev-parse', 'HEAD'], { quiet: true }).output;
    process.stdout.write(`   ✅ อัปเดตแล้ว ${state.headBefore.slice(0, 7)} → ${state.headAfter.slice(0, 7)}\n`);
  };

  // ---------- 5) npm ci เฉพาะเมื่อจำเป็น ----------
  const stepInstall = () => {
    if (state.upToDate) {
      process.stdout.write('   ✅ ข้าม (ไม่ได้ pull ของใหม่)\n');
      return;
    }
    const changed = git(['diff', '--name-only', state.headBefore, state.headAfter, '--', 'package-lock.json', 'package.json'], { quiet: true }).output;
    // เช็คว่ามีของใช้จริงในเครื่องไหม — lock ไม่เปลี่ยนแต่ node_modules หาย/ไม่ครบ ก็ต้องติดตั้ง
    const depsPresent = existsSync(join(root, 'node_modules', 'vite', 'package.json'));
    if (!depsPresent) process.stdout.write('   ⚙️  ยังไม่มี node_modules (หรือยังไม่ครบ) → npm ci\n');
    else if (changed.trim()) process.stdout.write(`   ⚙️  ${changed.trim().split('\n').join(', ')} เปลี่ยน → npm ci\n`);
    else {
      process.stdout.write('   ✅ package.json / lock ไม่เปลี่ยน และมี node_modules ครบ — ข้าม npm ci\n');
      return;
    }
    if (npm(['ci', '--no-audit', '--no-fund']).status !== 0) {
      stop('❌ npm ci ไม่ผ่าน — ลองลบ node_modules แล้วรันใหม่');
    }
  };

  // ---------- 6) เทสต์ก่อนปล่อย (--test) ----------
  const stepTests = () => {
    process.stdout.write(`   🧪 รัน ${RELEASE_TESTS.map((s) => `npm run ${s}`).join(' → ')}\n`);
    for (const script of RELEASE_TESTS) {
      const res = npm(['run', script], { quiet: true });
      // หยิบเฉพาะบรรทัดสรุปผล (เช่น "205 passed, 0 failed") — log ระหว่างรันมีทั้ง
      // ข้อความ "failed: fetch failed" ของการเทสต์สายสำรอง ซึ่งอ่านแล้วเข้าใจผิดว่าเทสต์ตก
      const lines = res.output.split('\n').map((l) => l.trim()).filter(Boolean);
      const summary =
        lines.filter((l) => /\d+\s*passed/i.test(l)).pop() ||
        lines.filter((l) => /^RESULT:/i.test(l)).pop() ||
        lines.slice(-1)[0] ||
        'ผ่าน';
      if (res.status !== 0) {
        process.stdout.write(res.output.split('\n').slice(-40).join('\n') + '\n');
        stop(`❌ npm run ${script} ไม่ผ่าน — หยุด ไม่ปล่อยขึ้น production (แก้ให้ผ่านก่อนแล้วรันใหม่)`);
      }
      process.stdout.write(`   ✅ ${script}: ${summary}\n`);
    }
  };

  // ---------- 7) build ----------
  const stepBuild = () => {
    if (npm(['run', 'build']).status !== 0) {
      stop('❌ build ไม่ผ่าน — อย่าเพิ่ง deploy ส่งข้อความ error มาให้ดูก่อน');
    }
  };

  // ---------- 8) ฉีด id กลับ ----------
  const stepApplyId = () => {
    process.stdout.write(`   ${syncWranglerFromLocal(root) === 'applied' ? '✅ เขียนลง wrangler.toml แล้ว' : '✅ พร้อมอยู่แล้ว'}\n`);
  };

  // ---------- 9) deploy (--deploy) ----------
  const stepDeploy = () => {
    process.stdout.write('   🚀 เรียก npm run cf:deploy (ตรวจความพร้อม + สร้าง project ถ้ายังไม่มี + retry ให้อัตโนมัติ)\n');
    if (npm(['run', 'cf:deploy']).status !== 0) {
      stop(
        '❌ deploy ไม่ผ่าน — อ่านข้อความข้างบนก่อน\n' +
          '   • ถ้าเป็นเรื่องล็อกอิน (Authentication error / CLOUDFLARE_API_TOKEN) → รัน npx wrangler login แล้วค่อย npm run cf:deploy ใหม่\n' +
          '   • ถ้าเป็นเน็ตขัดจังหวะ (fetch failed / code 8000007) → npm run cf:deploy ใหม่ได้เลย deploy ซ้ำไม่เสียอะไร',
      );
    }
  };

  const steps = [
    { icon: '🛡️', title: 'เก็บ database_id ของเครื่องไว้ก่อน', run: stepSaveId },
    { icon: '🔍', title: 'เช็คว่าอัปเดตได้จริงไหม (ยังไม่แตะไฟล์ในเครื่อง)', run: stepPreflight },
    { icon: '🧹', title: 'คืนไฟล์ที่ repo เป็นเจ้าของก่อน merge', run: stepRestore },
    { icon: '⬇️', title: 'อัปเดตโค้ด', run: stepMerge },
    { icon: '📦', title: 'ติดตั้ง dependency', run: stepInstall },
    ...(wantTests ? [{ icon: '🧪', title: 'รันเทสต์ก่อนปล่อยขึ้น production', run: stepTests }] : []),
    { icon: '🔨', title: 'npm run build', run: stepBuild },
    { icon: '🔑', title: 'ใส่ database_id ของเครื่องกลับเข้า wrangler.toml', run: stepApplyId },
    ...(wantDeploy ? [{ icon: '🚀', title: 'deploy ขึ้น Cloudflare Pages', run: stepDeploy }] : []),
  ];

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    process.stdout.write(`\n${step.icon}  ขั้นที่ ${i + 1}/${steps.length} — ${step.title}\n`);
    // หมายเหตุ: ขั้น build รันเสมอแม้โค้ดเป็นรุ่นล่าสุด เพราะ dist/ ในเครื่องอาจเป็นของ commit เก่า
    await step.run();
    // โค้ดเป็นรุ่นล่าสุดและไม่ได้สั่ง deploy/เทสต์ = ไม่มีอะไรต้องทำต่อ
    if (state.upToDate && step === steps[1] && !wantDeploy && !wantTests) return;
  }

  process.stdout.write(
    wantDeploy
      ? `\n✅ ปล่อยรุ่นเสร็จแล้ว — เปิดเว็บตรวจอีกครั้ง: https://motorboy-shop.pages.dev\n\n`
      : '\n👉 ขั้นต่อไป: npm run cf:deploy\n\n',
  );
}

const invokedDirectly = process.argv[1] && /cf-update\.mjs$/.test(process.argv[1]);
if (invokedDirectly) {
  main().catch((err) => {
    console.error('\n❌ สคริปต์อัปเดตพังระหว่างรัน:', err?.message || err);
    process.exit(1);
  });
}
