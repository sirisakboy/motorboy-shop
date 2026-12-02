#!/usr/bin/env node
/**
 * ด่านตรวจ shell Android "แบบไม่ต้องมี JDK" — npm run android:check (รันอัตโนมัติก่อน gradle ใน CI)
 *
 * ทำไมต้องมี: เครื่อง dev (และแซนด์บ็อกซ์ที่ผู้ช่วยทำงาน) ไม่มี JDK/Gradle/kotlinc → คอมไพล์ Kotlin ได้
 * ที่เดียวคือ CI ซึ่งกินเวลา 1 นาทีต่อรอบ และ error ที่ได้ในอดีตก็อ่านยาก เคยพังจริงมาแล้ว 2 แบบ:
 *
 *   1) `Syntax error: Unclosed comment` ใน ShellFileProvider.kt
 *      สาเหตุ: เขียน MIME glob (ทับตามด้วยดาว) ไว้ "ในคอมเมนต์" — Kotlin ให้ block comment ซ้อนกันได้
 *      ลำดับนั้นจึงเปิดคอมเมนต์ซ้อน แล้วตัวปิดท้ายบล็อกไปปิดตัวซ้อน → คอมเมนต์ตัวนอกไม่ถูกปิด
 *      ผลลามทั้งไฟล์: คลาสมองไม่เห็น → MainActivity ขึ้น "Unresolved reference 'ShellFileProvider'" 3 จุด
 *
 *   2) `Class '<anonymous>' is not abstract and does not implement abstract member 'onRmsChanged'`
 *      สาเหตุ: เขียน override fun onRMSChanged (พิมพ์ใหญ่ RMS) ทั้งชื่อจริงใน Android API คือ onRmsChanged
 *
 * สคริปต์นี้จับบั๊กทั้งสองชนิด + โครงสร้างที่พังเงียบ ๆ (authority ไม่ตรง manifest, สิทธิ์ใช้แต่ไม่ประกาศ,
 * XML ใน manifest แท็กไม่ปิด) ภายในไม่ถึงวินาที และฟ้องเป็นภาษาไทยพร้อมบอกบรรทัด
 *
 * ทั้งหมดเป็น pure function (ส่งออกให้เทสต์ได้) + ส่วน main() ที่อ่านไฟล์จริงและ exit 1 เมื่อเจอปัญหา
 */

import * as fs from 'node:fs';
import * as path from 'node:path';

export const KT_DIR = 'app/src/main/java/com/example/motorboy';
export const MANIFEST = 'app/src/main/AndroidManifest.xml';
export const GRADLE_APP = 'app/build.gradle.kts';

/** ชื่อเมธอดจริงของ android.speech.RecognitionListener (พิมพ์ผิดตัวเดียว = บิลด์พังทั้งรอบ) */
export const RECOGNITION_LISTENER_METHODS = [
  'onReadyForSpeech',
  'onBeginningOfSpeech',
  'onRmsChanged',
  'onBufferReceived',
  'onEndOfSpeech',
  'onError',
  'onResults',
  'onPartialResults',
  'onEvent',
];

/**
 * เดินคอมเมนต์/สตริงในโค้ด Kotlin แบบนับ block comment ซ้อน (Kotlin ซ้อนกันได้จริง)
 * @returns {{ unclosed: number, nestedAt: Array<{line:number}>, lastLine: number }}
 */
export function scanKotlinComments(src = '') {
  const s = String(src ?? '');
  let i = 0;
  let depth = 0;
  let line = 1;
  let inStr = false;
  let inLineComment = false;
  const nestedAt = [];
  while (i < s.length) {
    const c = s[i];
    if (c === '\n') {
      line++;
      inLineComment = false;
      i++;
      continue;
    }
    if (inLineComment) { i++; continue; }
    if (inStr) {
      if (c === '\\') { i += 2; continue; }
      if (c === '"') inStr = false;
      i++;
      continue;
    }
    if (depth > 0) {
      // อยู่ใน block comment: เจอลำดับ "ทับ-ดาว" อีก = เปิดคอมเมนต์ซ้อน (จุดที่ CI เคยพัง)
      if (s.startsWith('/*', i)) { depth++; nestedAt.push({ line }); i += 2; continue; }
      if (s.startsWith('*/', i)) { depth--; i += 2; continue; }
      i++;
      continue;
    }
    if (s.startsWith('//', i)) { inLineComment = true; i += 2; continue; }
    if (s.startsWith('/*', i)) { depth++; i += 2; continue; }
    if (c === '"') {
      if (s.startsWith('"""', i)) {
        const end = s.indexOf('"""', i + 3);
        const stop = end > 0 ? end + 3 : s.length;
        line += (s.slice(i, stop).match(/\n/g) || []).length;
        i = stop;
        continue;
      }
      inStr = true;
      i++;
      continue;
    }
    i++;
  }
  return { unclosed: depth, nestedAt, lastLine: line };
}

/**
 * ตรวจ override ของ RecognitionListener: ต้องมีครบ 9 เมธอดและพิมพ์ถูกทุกตัว
 * @returns {{ ok: boolean, missing: string[], wrongCase: string[] }}
 */
export function checkRecognitionListener(src = '') {
  const s = String(src ?? '');
  if (!s.includes('RecognitionListener')) return { ok: true, missing: [], wrongCase: [] };
  const overridden = new Set([...s.matchAll(/override\s+fun\s+([A-Za-z0-9_]+)\s*\(/g)].map((m) => m[1]));
  const missing = RECOGNITION_LISTENER_METHODS.filter((m) => !overridden.has(m));
  // ชื่อที่ "ใกล้แต่พิมพ์ผิด" (เช่น onRMSChanged) — ตัวนี้ทำให้คลาสไม่ implement เมธอดบังคับ
  const lower = new Map(RECOGNITION_LISTENER_METHODS.map((m) => [m.toLowerCase(), m]));
  const wrongCase = [...overridden]
    .filter((name) => !RECOGNITION_LISTENER_METHODS.includes(name) && lower.has(name.toLowerCase()))
    .map((name) => `${name} → ที่ถูกคือ ${lower.get(name.toLowerCase())}`);
  return { ok: missing.length === 0 && wrongCase.length === 0, missing, wrongCase };
}

/** ท้ายของ authority ที่ทั้งสองฝั่งต้องตรงกัน (manifest ประกาศ / Kotlin สร้าง URI) */
export function authoritySuffix(manifestSrc = '', ktSrc = '') {
  const m = String(manifestSrc ?? '').match(/android:authorities="\$\{applicationId\}([^"]*)"/);
  const k = String(ktSrc ?? '').match(/authorityFor\([^)]*\):\s*String\s*=\s*"\$\{context\.packageName\}([^"]*)"/);
  return { manifest: m ? m[1] : null, kotlin: k ? k[1] : null, match: Boolean(m && k && m[1] === k[1]) };
}

/** สิทธิ์ที่โค้ด Kotlin เรียกใช้จริง แต่ไม่ได้ประกาศใน manifest (พังเงียบตอนรัน เช่น ไมค์ไม่ทำงาน) */
export function missingPermissions(ktSrc = '', manifestSrc = '') {
  const kt = String(ktSrc ?? '');
  const manifest = String(manifestSrc ?? '');
  const used = new Set([...kt.matchAll(/Manifest\.permission\.([A-Z_]+)/g)].map((m) => m[1]));
  // SpeechRecognizer ต้องมี RECORD_AUDIO เสมอ แม้โค้ดจะไม่เอ่ย Manifest.permission.RECORD_AUDIO
  if (/SpeechRecognizer/.test(kt)) used.add('RECORD_AUDIO');
  if (/Intent\(MediaStore\.ACTION_(IMAGE|VIDEO)_CAPTURE\)/.test(kt)) used.add('CAMERA');
  const declared = new Set([...manifest.matchAll(/android\.permission\.([A-Z_]+)/g)].map((m) => m[1]));
  return [...used].filter((p) => !declared.has(p));
}

/**
 * ตรวจแท็ก XML ใน manifest แบบไม่พึ่ง parser: นับแท็กเปิด/แท็กปิด/แท็กที่ปิดตัวเอง โดยข้ามคอมเมนต์และค่าใน attribute
 * (เคยพังจริง: ใส่คอมเมนต์ XML คั่นกลางรายการ attribute → bิลด์พังแบบอ่าน log ไม่รู้เรื่อง)
 * @returns {{ ok: boolean, stack: string[], note: string }}
 */
export function tagBalance(xml = '') {
  const s = String(xml ?? '');
  const stack = [];
  let i = 0;
  let inQuote = '';
  while (i < s.length) {
    const c = s[i];
    if (inQuote) {
      if (c === inQuote) inQuote = '';
      i++;
      continue;
    }
    if (c === '"' || c === "'") { inQuote = c; i++; continue; }
    if (s.startsWith('<!--', i)) {
      const end = s.indexOf('-->', i + 4);
      if (end < 0) return { ok: false, stack, note: 'คอมเมนต์ XML ไม่ถูกปิด' };
      i = end + 3;
      continue;
    }
    if (c === '<') {
      if (s.startsWith('<?', i)) { const end = s.indexOf('?>', i); i = end > 0 ? end + 2 : s.length; continue; }
      const close = s[i + 1] === '/';
      const end = s.indexOf('>', i);
      if (end < 0) return { ok: false, stack, note: 'แท็กไม่ถูกปิด (หา > ไม่เจอ)' };
      const inner = s.slice(i + (close ? 2 : 1), end);
      const name = (inner.match(/^[A-Za-z_][\w.:-]*/) || [''])[0];
      const selfClose = inner.trimEnd().endsWith('/');
      // attribute ที่มี "<" หรือคอมเมนต์ค้างในนี้จะทำให้ชื่อแท็กเพี้ยน → จับเป็น error
      if (!name) return { ok: false, stack, note: `แท็กอ่านชื่อไม่ได้แถว "${inner.slice(0, 40)}"` };
      if (close) {
        const top = stack.pop();
        if (top !== name) return { ok: false, stack, note: `แท็กปิด </${name}> ไม่ตรงกับที่เปิดไว้ (${top || 'ไม่มี'})` };
      } else if (!selfClose) {
        stack.push(name);
      }
      i = end + 1;
      continue;
    }
    i++;
  }
  return { ok: stack.length === 0, stack, note: stack.length ? `แท็กยังไม่ปิด: ${stack.join(', ')}` : '' };
}

/** อ่าน versionCode/versionName จาก build.gradle.kts ของโมดูลแอป */
export function readVersions(gradleSrc = '') {
  const s = String(gradleSrc ?? '');
  const code = s.match(/versionCode\s*=\s*(\d+)/);
  const name = s.match(/versionName\s*=\s*"([^"]+)"/);
  return { versionCode: code ? Number(code[1]) : null, versionName: name ? name[1] : null };
}

// ---------- รันจริง ----------

function listKotlinFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.kt')) out.push(p);
    }
  };
  walk(dir);
  return out.sort();
}

export function checkAll(root = process.cwd()) {
  const errors = [];
  const warns = [];
  const oks = [];
  const read = (rel) => {
    const p = path.join(root, rel);
    return fs.existsSync(p) ? fs.readFileSync(p, 'utf-8') : null;
  };

  const ktFiles = listKotlinFiles(path.join(root, KT_DIR));
  if (ktFiles.length === 0) {
    errors.push(`ไม่พบไฟล์ Kotlin ใน ${KT_DIR} — shell Android หายไปทั้งโฟลเดอร์?`);
  }

  for (const file of ktFiles) {
    const rel = path.relative(root, file);
    const src = fs.readFileSync(file, 'utf-8');
    const scan = scanKotlinComments(src);
    if (scan.nestedAt.length > 0) {
      errors.push(
        `${rel}: มี block comment ซ้อนกันที่บรรทัด ${scan.nestedAt.map((n) => n.line).join(', ')} — ` +
        'Kotlin อนุญาตให้ซ้อนได้ แต่ถ้าปิดไม่ครบทั้งคู่จะกลายเป็น "Unclosed comment" แล้วพังทั้งไฟล์ ' +
        '(สาเหตุที่พบบ่อยสุด: เขียน MIME glob เช่น ทับตามด้วยดาว ไว้ในคอมเมนต์ → ให้เว้นวรรคคั่นแทน)',
      );
    }
    if (scan.unclosed > 0) {
      errors.push(`${rel}: คอมเมนต์ไม่ถูกปิด (ค้าง ${scan.unclosed} ชั้น) — kotlinc จะฟ้อง "Syntax error: Unclosed comment"`);
    }
    const listener = checkRecognitionListener(src);
    if (!listener.ok) {
      if (listener.wrongCase.length) errors.push(`${rel}: ชื่อเมธอด RecognitionListener พิมพ์ผิด → ${listener.wrongCase.join(' · ')}`);
      if (listener.missing.length) errors.push(`${rel}: implement RecognitionListener ไม่ครบ ขาด ${listener.missing.join(', ')}`);
    }
    if (!scan.nestedAt.length && !scan.unclosed && listener.ok) oks.push(`${rel}: คอมเมนต์ปิดครบ + override ตรง API`);
  }

  const manifest = read(MANIFEST);
  if (!manifest) {
    errors.push(`ไม่พบ ${MANIFEST}`);
  } else {
    const bal = tagBalance(manifest);
    if (!bal.ok) errors.push(`${MANIFEST}: โครงสร้าง XML พัง — ${bal.note}`);
    else oks.push(`${MANIFEST}: แท็ก XML ปิดครบ (ไม่มีการ์ดคอมเมนต์คั่นกลาง attribute)`);

    const provider = ktFiles.map((f) => [f, fs.readFileSync(f, 'utf-8')]).find(([, s]) => s.includes('authorityFor'));
    if (provider) {
      const auth = authoritySuffix(manifest, provider[1]);
      if (!auth.match) {
        errors.push(`authority ของ FileProvider ไม่ตรงกัน: manifest="${auth.manifest}" แต่ Kotlin="${auth.kotlin}" → ถ่ายรูป/แชร์ไฟล์จะพังตอนรัน (SecurityException)`);
      } else {
        oks.push(`authority ตรงกันทั้งสองฝั่ง (${auth.manifest})`);
      }
    }

    const ktAll = ktFiles.map((f) => fs.readFileSync(f, 'utf-8')).join('\n');
    const missing = missingPermissions(ktAll, manifest);
    if (missing.length) {
      errors.push(`โค้ดใช้สิทธิ์ที่ยังไม่ได้ประกาศใน manifest: ${missing.map((p) => `android.permission.${p}`).join(', ')} → ฟีเจอร์นั้นจะพังเงียบตอนรัน`);
    } else {
      oks.push('สิทธิ์ที่โค้ดใช้จริงประกาศไว้ใน manifest ครบ');
    }

    if (!/<queries>/.test(manifest)) {
      warns.push('manifest ไม่มี <queries> — บน Android 11+ จะมองไม่เห็นแอปกล้อง/แอปแชร์ (resolveActivity ตอบ null)');
    }
    const nsc = manifest.match(/android:networkSecurityConfig="@xml\/([\w-]+)"/);
    if (nsc && !fs.existsSync(path.join(root, `app/src/main/res/xml/${nsc[1]}.xml`))) {
      errors.push(`manifest อ้าง @xml/${nsc[1]} แต่ไม่มีไฟล์ app/src/main/res/xml/${nsc[1]}.xml → บิลด์พัง`);
    } else if (nsc) {
      oks.push(`มีไฟล์ network security config (@xml/${nsc[1]}) ครบ`);
    }
  }

  const mainActivity = read('app/src/main/java/com/example/motorboy/MainActivity.kt');
  if (!mainActivity) {
    errors.push('ไม่พบ MainActivity.kt — ไม่สามารถตรวจสิทธิ์ WebView ได้');
  } else {
    const onCreate = mainActivity.match(/override fun onCreate\\([\\s\\S]*?\\n    }/)?.[0] || '';
    if (onCreate.includes('requestPermissions') || onCreate.includes('ensureRuntimePermissions')) {
      errors.push('MainActivity: ห้ามขอ CAMERA/RECORD_AUDIO ตอนเปิดแอป ต้องขอเมื่อเรียกฟีเจอร์เท่านั้น');
    } else {
      oks.push('ไม่มีการขอสิทธิ์ไมค์/กล้องตอนเริ่มแอป');
    }

    const webPermission = mainActivity.match(/private fun handleWebPermissionRequest\\([\\s\\S]*?\\n    }/)?.[0] || '';
    const hasAllowlist =
      webPermission.includes('isTrustedWebPermissionOrigin(origin)') &&
      webPermission.includes('PermissionRequest.RESOURCE_AUDIO_CAPTURE') &&
      webPermission.includes('PermissionRequest.RESOURCE_VIDEO_CAPTURE') &&
      webPermission.includes('allowed.size != requested.size') &&
      webPermission.includes('request.grant(allowed.toTypedArray())') &&
      !webPermission.includes('request.grant(request.resources)');
    if (!hasAllowlist) {
      errors.push('WebView permission: ต้องตรวจ trusted origin + allowlist AUDIO/VIDEO และ grant เฉพาะ resource ที่อนุญาต');
    } else {
      oks.push('WebView permission: ตรวจ origin และอนุมัติเฉพาะไมค์/กล้องตามที่ร้องขอ');
    }

    const trustedOrigin = mainActivity.match(/private fun isTrustedWebPermissionOrigin\\([\\s\\S]*?\\n    }/)?.[0] || '';
    if (!trustedOrigin.includes('host !in allowedHosts()') || !trustedOrigin.includes('"https"') || !trustedOrigin.includes('"http"')) {
      errors.push('WebView permission: origin ต้องตรงกับ host ที่ตั้งไว้ และจำกัด scheme เป็น HTTPS หรือ private LAN ที่อนุญาต');
    } else {
      oks.push('WebView permission: origin ใช้ exact configured host และ scheme ที่อนุญาต');
    }

    if (!mainActivity.includes('requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), REQ_SPEECH_PERMISSION)') ||
        !mainActivity.includes('if (!ensureAudioPermission())')) {
      errors.push('SpeechRecognizer ต้องขอ RECORD_AUDIO อย่างเดียว ไม่ขอ CAMERA พ่วง');
    } else {
      oks.push('SpeechRecognizer ขอเฉพาะ RECORD_AUDIO');
    }

    if (!mainActivity.includes('override fun onPermissionRequestCanceled') ||
        !mainActivity.includes('pendingWebPermissionResources = null')) {
      errors.push('WebView permission ต้องเคลียร์ pending request เมื่อเว็บยกเลิกหรือ WebView ถูกทำลาย');
    } else {
      oks.push('WebView permission มี cleanup เมื่อ request ถูกยกเลิก');
    }
  }

  if (manifest) {
    const forbiddenPermissions = [
      'ACCESS_FINE_LOCATION', 'ACCESS_COARSE_LOCATION', 'ACCESS_BACKGROUND_LOCATION',
      'READ_MEDIA_IMAGES', 'READ_MEDIA_VIDEO', 'READ_MEDIA_AUDIO', 'POST_NOTIFICATIONS',
    ];
    const unnecessary = forbiddenPermissions.filter((permission) =>
      new RegExp('android\\\\.permission\\\\.' + permission + '\\\\b').test(manifest),
    );
    if (unnecessary.length) {
      errors.push('manifest มีสิทธิ์ที่ไม่มีฟีเจอร์รองรับ/นโยบายปิดไว้: ' + unnecessary.join(', '));
    } else {
      oks.push('manifest ไม่ขอตำแหน่ง/อ่านสื่อ/แจ้งเตือนที่ยังไม่มีฟีเจอร์ใช้');
    }

    if (!/android\\.permission\\.WRITE_EXTERNAL_STORAGE"[\\s\\S]*?android:maxSdkVersion="28"/.test(manifest)) {
      errors.push('WRITE_EXTERNAL_STORAGE ต้องจำกัด maxSdkVersion=28 (Android รุ่นใหม่ใช้ MediaStore)');
    } else {
      oks.push('WRITE_EXTERNAL_STORAGE จำกัดเฉพาะ Android 9 ลงไป');
    }
  }

  const gradle = read(GRADLE_APP);
  if (!gradle) {
    errors.push(`ไม่พบ ${GRADLE_APP}`);
  } else {
    const v = readVersions(gradle);
    if (!v.versionCode || !v.versionName) errors.push(`${GRADLE_APP}: อ่าน versionCode/versionName ไม่ได้ — มือถือจะติดตั้งทับของเดิมไม่ได้`);
    else oks.push(`รุ่นแอป: versionName ${v.versionName} / versionCode ${v.versionCode}`);
  }

  if (fs.existsSync(path.join(root, 'app/src/main/assets'))) {
    warns.push('มีโฟลเดอร์ app/src/main/assets — ถ้าเอาเว็บไปใส่ในนี้ ทุกครั้งที่แก้เว็บต้องออก APK ใหม่ (นโยบายร้านคือไม่ต้อง)');
  } else {
    oks.push('ไม่มี app/src/main/assets → แก้เว็บแล้วไม่ต้องออก APK ใหม่ (WebView โหลดจาก production)');
  }

  return { errors, warns, oks };
}

function main() {
  const { errors, warns, oks } = checkAll();
  process.stdout.write('\n🤖 ด่านตรวจ shell Android (ไม่ต้องมี JDK — จับบั๊กที่ CI เคยพังมาแล้ว)\n');
  for (const o of oks) process.stdout.write(`  ✅ ${o}\n`);
  for (const w of warns) process.stdout.write(`  ⚠️  ${w}\n`);
  for (const e of errors) process.stdout.write(`  ❌ ${e}\n`);
  if (errors.length > 0) {
    process.stdout.write(`\nพบ ${errors.length} ปัญหาที่ต้องแก้ก่อนบิลด์ APK (แก้แล้วรัน npm run android:check ซ้ำ)\n\n`);
    process.exit(1);
  }
  process.stdout.write('\nพร้อมบิลด์ APK (gradle :app:assembleDebug)\n\n');
  process.exit(0);
}

const invokedDirectly = process.argv[1] && /check-android-shell\.mjs$/.test(process.argv[1]);
if (invokedDirectly) main();
