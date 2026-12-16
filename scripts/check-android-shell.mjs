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

/** ชื่อเมธอดจริงของ legacy android.speech.RecognitionListener (พิมพ์ผิดตัวเดียว = บิลด์พังทั้งรอบ); live speech ใช้ cloud shim */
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
  // Native SpeechRecognizer bridge รุ่นเก่ายังต้องประกาศ RECORD_AUDIO แม้โค้ดไม่เอ่ย permission constant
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
    const manifestCode = manifest.replace(/<!--[\s\S]*?-->/g, '');
    const missing = missingPermissions(ktAll, manifestCode);
    if (missing.length) {
      errors.push(`โค้ดใช้สิทธิ์ที่ยังไม่ได้ประกาศใน manifest: ${missing.map((p) => `android.permission.${p}`).join(', ')} → ฟีเจอร์นั้นจะพังเงียบตอนรัน`);
    } else {
      oks.push('สิทธิ์ที่โค้ดใช้จริงประกาศไว้ใน manifest ครบ');
    }

    const declared = [...manifestCode.matchAll(/<uses-permission(?:-sdk-\d+)?\s+[^>]*android:name="android\.permission\.([A-Z_]+)"/g)].map((m) => m[1]);
    const duplicateDeclarations = declared.filter((name, index) => declared.indexOf(name) !== index);
    if (duplicateDeclarations.length) {
      errors.push(`manifest ประกาศ permission ซ้ำ: ${[...new Set(duplicateDeclarations)].join(', ')} — คงรายการเดียว แล้วตรวจว่าเป็น permission เดียวกันหรือคนละชั้น`);
    } else {
      oks.push('manifest ไม่มี uses-permission ซ้ำ — app-level RECORD_AUDIO มีรายการเดียว');
    }
    const permissionAllowlist = new Set([
      'INTERNET', 'ACCESS_NETWORK_STATE', 'RECORD_AUDIO', 'CAMERA', 'WRITE_EXTERNAL_STORAGE', 'VIBRATE',
      'BLUETOOTH', 'BLUETOOTH_ADMIN', 'BLUETOOTH_SCAN', 'BLUETOOTH_CONNECT',
    ]);
    const unnecessary = [...new Set(declared)].filter((name) => !permissionAllowlist.has(name));
    if (unnecessary.length) {
      errors.push(`manifest ขอสิทธิ์นอก allowlist ที่ฟีเจอร์ร้านใช้จริง: ${unnecessary.join(', ')} — ตรวจความจำเป็นก่อนเพิ่มสิทธิ์`);
    } else {
      oks.push('manifest ใช้ allowlist 10 สิทธิ์ตามฟีเจอร์จริง; BLE ขอเฉพาะตอนสแกน OBD-II');
    }
    if (declared.includes('BLUETOOTH_SCAN') &&
        (!/android:usesPermissionFlags="neverForLocation"/.test(manifestCode) ||
         !/android:name="android\.permission\.BLUETOOTH"[\s\S]{0,100}maxSdkVersion="30"/.test(manifestCode) ||
         !/android:name="android\.permission\.BLUETOOTH_ADMIN"[\s\S]{0,100}maxSdkVersion="30"/.test(manifestCode))) {
      errors.push('BLE ต้องใช้ neverForLocation และจำกัดสิทธิ์ Bluetooth รุ่นเก่าไว้ที่ API 30 หรือต่ำกว่า');
    } else if (declared.includes('BLUETOOTH_SCAN')) {
      oks.push('BLE scan ประกาศ neverForLocation; Bluetooth/ADMIN รุ่นเก่าจำกัด API ≤30 และไม่มี location permission');
    }
    if (declared.includes('WRITE_EXTERNAL_STORAGE') && !/android:name="android\.permission\.WRITE_EXTERNAL_STORAGE"[\s\S]{0,140}maxSdkVersion="28"/.test(manifestCode)) {
      errors.push('WRITE_EXTERNAL_STORAGE ต้องจำกัด maxSdkVersion="28" — Android 10+ ใช้ MediaStore โดยไม่ต้องขอสิทธิ์กว้าง');
    }

    const activitySource = ktAll;
    const nativeObdBridgeComplete = [
      'fun obdConnect()',
      'fun obdWrite(text: String)',
      'fun obdDisconnect()',
      'private fun beginObdBleConnection()',
      'private fun startObdBleScan()',
      'private fun selectObdGattProfile(',
      'private fun closeObdGatt(',
      'BluetoothGattCallback()',
      'onCharacteristicChanged(',
      'text.length > 64',
    ].every((marker) => activitySource.includes(marker));
    const obdConnectIndex = activitySource.indexOf('fun obdConnect()');
    const obdWriteIndex = activitySource.indexOf('fun obdWrite(text: String)');
    const obdDisconnectIndex = activitySource.indexOf('fun obdDisconnect()');
    const obdDestroyIndex = activitySource.indexOf('override fun onDestroy()');
    const nativeObdCleanup = obdDestroyIndex >= 0 &&
      activitySource.slice(obdDestroyIndex, obdDestroyIndex + 600).includes('stopObdBleScan()') &&
      activitySource.slice(obdDestroyIndex, obdDestroyIndex + 600).includes('closeObdGatt(emitEvent = false)');
    const nativeObdTrustedPage = obdConnectIndex >= 0 && activitySource.slice(obdConnectIndex, obdConnectIndex + 180).includes('isTrustedShellPage()') &&
      obdWriteIndex >= 0 && activitySource.slice(obdWriteIndex, obdWriteIndex + 180).includes('isTrustedShellPage()') &&
      obdDisconnectIndex >= 0 && activitySource.slice(obdDisconnectIndex, obdDisconnectIndex + 180).includes('isTrustedShellPage()');
    if (!nativeObdBridgeComplete || !nativeObdCleanup || !nativeObdTrustedPage) {
      errors.push('OBD-II native bridge ต้องมี connect/write/disconnect ที่จำกัด trusted shell และคำสั่ง ≤64 ตัว พร้อม cleanup BLE scan/GATT ใน lifecycle');
    } else {
      oks.push('OBD-II native BLE bridge จำกัด trusted shell/คำสั่งสั้น และปิด scan/GATT เมื่อ Activity ถูกทำลาย');
    }

    const androidShellSource = read('src/lib/androidShell.ts') || '';
    const cloudSpeechSource = read('src/services/cloudSpeechRecognition.ts') || '';
    const providerIndependentSpeech = androidShellSource.includes('w.SpeechRecognition = CloudSpeechRecognition') &&
      androidShellSource.includes('w.webkitSpeechRecognition = CloudSpeechRecognition') &&
      cloudSpeechSource.includes('new MediaRecorder(') &&
      cloudSpeechSource.includes("transcribeVoiceNote(blob, mimeType, 'workers-ai')") &&
      !androidShellSource.includes('.startSpeech(') && !androidShellSource.includes('.stopSpeech(');
    if (!providerIndependentSpeech) {
      errors.push('Android live speech ต้องติดตั้ง MediaRecorder + Workers AI Whisper shim และห้ามเรียก native SpeechRecognizer bridge');
    } else {
      oks.push('Android live speech ใช้ MediaRecorder + Workers AI Whisper เท่านั้น (ไม่เรียก native SpeechRecognizer bridge)');
    }

    const onCreateStart = activitySource.indexOf('override fun onCreate(savedInstanceState: Bundle?)');
    const onCreateEnd = activitySource.indexOf('private fun applySystemBarInsets()', onCreateStart);
    const onCreateBlock = onCreateStart >= 0 && onCreateEnd > onCreateStart ? activitySource.slice(onCreateStart, onCreateEnd) : '';
    const webPermissionCoordinator = activitySource.match(/private fun requestRemainingWebPermissions[\s\S]*?(?=\n    private fun handleWebPermissionRequest|\n    override fun onRequestPermissionsResult)/)?.[0] || '';
    const lazyPermissionFlow = Boolean(onCreateBlock) && !/requestPermissions\s*\(/.test(onCreateBlock) &&
      activitySource.includes('PermissionRequest.RESOURCE_AUDIO_CAPTURE') &&
      webPermissionCoordinator.includes('requestMicrophonePermission') &&
      activitySource.includes('params.isCaptureEnabled') && activitySource.includes('startActivityForResult(cameraIntents[0], REQ_FILE_PICKER)') &&
      !activitySource.includes('requestPermissions(arrayOf(Manifest.permission.CAMERA), REQ_CAPTURE_PERMISSION)');
    if (!lazyPermissionFlow) {
      errors.push('CAMERA/RECORD_AUDIO ต้องขอเมื่อ WebView เรียกใช้ฟีเจอร์เท่านั้น: ไม่เด้งตอนเปิดแอป และกล้องขอเฉพาะ resource ที่เรียก');
    } else {
      oks.push('CAMERA/RECORD_AUDIO ขอเมื่อใช้ฟีเจอร์ — ไม่มี prompt ตอนเปิดแอป; แอปกล้องภายนอกจัดการสิทธิ์ capture ของตัวเอง');
    }

    const webMicrophoneGate = activitySource.includes('private fun requestMicrophonePermission(') &&
      activitySource.includes('pendingMicrophonePermissionCallbacks.add(onResult)') && activitySource.includes('microphonePermissionRequestInFlight') &&
      activitySource.includes('REQ_MIC_PERMISSION') && webPermissionCoordinator.includes('requestRemainingWebPermissions(request)') &&
      webPermissionCoordinator.includes('requestMicrophonePermission');
    if (!webMicrophoneGate) {
      errors.push('WebView getUserMedia ต้องใช้ coordinator RECORD_AUDIO แบบ on-demand เดียว เพื่อกัน prompt ซ้อน/ชน callback');
    } else {
      oks.push('WebView getUserMedia ใช้ Android RECORD_AUDIO coordinator แบบ on-demand (มี in-flight guard)');
    }

    const webPermissionFlow = activitySource.includes('PermissionRequest.RESOURCE_AUDIO_CAPTURE') &&
      activitySource.includes('PermissionRequest.RESOURCE_VIDEO_CAPTURE') &&
      activitySource.includes('requested.any { androidPermissionForWebResource(it) == null }') &&
      activitySource.includes('isTrustedWebPermissionOrigin(request.origin)') &&
      activitySource.includes('request.grant(granted.toTypedArray())') && !activitySource.includes('request.grant(request.resources)');
    if (!webPermissionFlow) {
      errors.push('WebView ต้อง whitelist เฉพาะ audio/video ของ origin ร้าน และห้าม grant request.resources แบบกว้าง');
    } else {
      oks.push('WebView ให้สิทธิ์เฉพาะ AUDIO/VIDEO ที่ร้องขอจาก origin ร้านที่เชื่อถือได้');
    }

    const trustedOriginBlock = activitySource.match(/private fun isTrustedWebPermissionOrigin\([\s\S]*?\n    }/)?.[0] || '';
    const configuredOriginFlow = trustedOriginBlock.includes('host !in allowedHosts()') &&
      trustedOriginBlock.includes('configuredWebPermissionOrigins().any') &&
      trustedOriginBlock.includes('effectiveOriginPort(configured) == originPort') &&
      activitySource.includes('private fun effectiveOriginPort(uri: Uri): Int?') &&
      activitySource.includes('"https" -> 443') && activitySource.includes('"http" -> 80');
    if (!configuredOriginFlow || !trustedOriginBlock.includes('"https"') || !trustedOriginBlock.includes('"http"')) {
      errors.push('WebView permission: origin ต้องตรงกับ scheme/host/port ที่ตั้งไว้ และจำกัด HTTPS หรือ private LAN ที่อนุญาต');
    } else {
      oks.push('WebView permission: origin ใช้ scheme/host/effective port ที่ตรงกับ URL ตั้งค่า และจำกัด scheme ที่อนุญาต');
    }

    if (!activitySource.includes('override fun onPermissionRequestCanceled') ||
        !activitySource.includes('pendingWebPermissionResources = null') ||
        !activitySource.includes('pendingPermissionRequest?.deny()')) {
      errors.push('WebView permission ต้องเคลียร์ pending request เมื่อเว็บยกเลิกหรือ WebView ถูกทำลาย');
    } else {
      oks.push('WebView permission มี cleanup เมื่อ request ถูกยกเลิกหรือ WebView ถูกทำลาย');
    }

    const webHeaders = read('public/_headers');
    if (!webHeaders || !/Permissions-Policy:\s*camera=\(self\),\s*microphone=\(self\),\s*geolocation=\(\)/.test(webHeaders)) {
      errors.push('เว็บต้องอนุญาตเฉพาะกล้อง/ไมค์ของ origin ตัวเอง และปิด geolocation ตามนโยบายร้าน');
    } else {
      oks.push('Permissions-Policy ของเว็บตรงกับฟีเจอร์: camera/microphone self, geolocation ปิด');
    }

    const permissionHelp = read('src/lib/devicePermissions.ts') || '';
    if (permissionHelp.includes('ครั้งเดียวตอนติดตั้ง') || !permissionHelp.includes('เริ่มฟีเจอร์เพื่อขอสิทธิ์ครั้งแรก')) {
      errors.push('ข้อความช่วยเหลือเว็บต้องบอกว่า APK ขอ CAMERA/RECORD_AUDIO ตอนใช้ฟีเจอร์ ไม่ใช่ตอนติดตั้ง');
    } else {
      oks.push('ข้อความช่วยเหลือสิทธิ์ในเว็บตรงกับการขอ Android permission แบบ on-demand');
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

  if (manifest) {
    const forbiddenPermissions = [
      'ACCESS_FINE_LOCATION', 'ACCESS_COARSE_LOCATION', 'ACCESS_BACKGROUND_LOCATION',
      'READ_MEDIA_IMAGES', 'READ_MEDIA_VIDEO', 'READ_MEDIA_AUDIO', 'POST_NOTIFICATIONS',
    ];
    const unnecessary = forbiddenPermissions.filter((permission) =>
      new RegExp('android\\.permission\\.' + permission + '\\b').test(manifest),
    );
    if (unnecessary.length) {
      errors.push('manifest มีสิทธิ์ที่ไม่มีฟีเจอร์รองรับ/นโยบายปิดไว้: ' + unnecessary.join(', '));
    } else {
      oks.push('manifest ไม่ขอตำแหน่ง/อ่านสื่อ/แจ้งเตือนที่ยังไม่มีฟีเจอร์ใช้');
    }

    if (!/android\.permission\.WRITE_EXTERNAL_STORAGE"[\s\S]*?android:maxSdkVersion="28"/.test(manifest)) {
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
