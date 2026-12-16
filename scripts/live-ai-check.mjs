#!/usr/bin/env node
/**
 * ตรวจสถานะ chat, Notebook transcription/Android speech-to-text และ TTS จาก runtime — npm run cf:ai:check
 *
 *   npm run cf:ai:check                          # ตรวจ https://motorboy-shop.pages.dev
 *   npm run cf:ai:check -- --url http://localhost:3000   # ตรวจเครื่องตัวเอง (รัน npm run dev ไว้)
 *   npm run cf:ai:check -- --json                # ดูคำตอบดิบของ /api/health
 *
 * ตรวจ readiness ของ Gemini server key/chat cascade แยกจาก Workers AI Whisper speech-to-text (Notebook และ Android input)
 * (`/api/health` → ai.geminiReady / ai.voiceTranscription.workersAiReady) โดยอ่านเฉพาะสถานะจริง
 * ไม่รับ/ไม่ส่ง key และไม่ลองเรียก provider
 */

export const DEFAULT_URL = 'https://motorboy-shop.pages.dev';

// ---------- ตรรกะบริสุทธิ์ (เทสต์ได้โดยไม่ต้องมีเน็ต) ----------

/** ตัดข้อความยาวให้พอดีจอ */
export function clip(text = '', max = 110) {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/**
 * แปลงคำตอบ /api/health เป็นบรรทัดวินิจฉัยภาษาไทย
 * @returns {{ ok: boolean, headline: string, lines: string[], help: string[] }}
 */
export function explainHealth(health) {
  const lines = [];
  const help = [];
  if (!health || typeof health !== 'object') {
    return {
      ok: false,
      headline: '❌ /api/health ไม่ได้ตอบ JSON ที่อ่านได้',
      lines: [],
      help: ['เช็กว่า deploy ล่าสุดสำเร็จ (npm run cf:check) และ URL ถูกต้อง'],
    };
  }

  const ai = health.ai && typeof health.ai === 'object' ? health.ai : health;
  const runtime = String(health.runtime || '');
  if (runtime) lines.push(`ℹ️  รันไทม์: ${runtime}`);
  if (ai.voice && Array.isArray(ai.voice.stt)) {
    lines.push(`🎙️ สายเสียง: ถอดเสียง = ${ai.voice.stt.join(' → ')} · พูดตอบ = ${ai.voice.tts || '-'} · ทางด่วนคำสั่ง = ${ai.voice.commandFastPath || '-'}`);
  }

  // Gemini readiness means that the server has a configured key; it does not verify the key or quota.
  const geminiTier = Array.isArray(ai.chatCascade)
    ? ai.chatCascade.find((tier) => tier?.id === 'gemini')
    : Array.isArray(ai.cascade) ? ai.cascade.find((tier) => tier?.id === 'gemini') : null;
  const geminiReady = ai.geminiReady === true || geminiTier?.ready === true;
  if (geminiReady) {
    lines.push('✅ Google Gemini ตั้งค่า server-side แล้ว (รายงานแค่ readiness; ไม่ทดสอบ key/โควต้า)');
  } else {
    lines.push('ℹ️  Gemini server key ยังไม่พร้อม — chat ยังตอบได้ด้วย Local-0.1');
  }

  // Notebook/Android speech-to-text shares a separate Workers AI Whisper endpoint; it never changes chat routing.
  const voiceTranscription = ai.voiceTranscription && typeof ai.voiceTranscription === 'object'
    ? ai.voiceTranscription
    : health.voiceNote && typeof health.voiceNote === 'object' ? health.voiceNote : null;
  if (voiceTranscription?.ready === true || voiceTranscription?.workersAiReady === true) {
    const model = voiceTranscription.model ? ` · model ${clip(voiceTranscription.model, 48)}` : '';
    const maxBytes = Number(voiceTranscription.maxRawBytes);
    lines.push(`ℹ️  Notebook/Android speech-to-text: Workers AI Whisper พร้อม${model}${maxBytes > 0 ? ` · ไฟล์ดิบไม่เกิน ${maxBytes.toLocaleString()} ไบต์` : ''} — ผลจริงยืนยันเมื่อส่งคลิป`);
  } else {
    const note = voiceTranscription?.note || 'Workers AI Whisper ไม่มีใน runtime นี้';
    lines.push(`ℹ️  Whisper speech-to-text (Notebook/Android) ไม่พร้อม: ${clip(note, 130)} — ใช้การพิมพ์แทนได้`);
  }

  // Chat tiers must be exactly Gemini followed by the guaranteed local fallback.
  const cascade = Array.isArray(ai.chatCascade) ? ai.chatCascade : Array.isArray(ai.cascade) ? ai.cascade : [];
  const chainText = Array.isArray(ai.chatChain) ? ai.chatChain.join(' -> ') : String(ai.chain || '');
  if (cascade.length > 0) {
    const ids = cascade.map((tier) => tier?.id).filter(Boolean);
    const ready = cascade.filter((tier) => tier?.ready).map((tier) => tier.id);
    const notReady = cascade.filter((tier) => !tier?.ready).map((tier) => tier.id);
    lines.push(`ℹ️  Chat tiers พร้อม: ${ready.join(', ') || '(ไม่มี)'}${notReady.length ? ` · ยังไม่พร้อม: ${notReady.join(', ')}` : ''}`);
    lines.push(`ℹ️  chat route: ${clip(chainText || ids.join(' -> '), 90)} · เพดานออนไลน์ก่อน Local-0.1 ${ai.totalBudgetMs ?? '?'} ms`);
    if (ids.join(',') !== 'gemini,offline-isan') {
      lines.push(`❌ Chat tiers ไม่ตรง allowlist Gemini → Local-0.1: ${ids.join(', ') || '(ว่าง)'}`);
      help.push('ตรวจ chatCascade ใน /api/health และ src/lib/aiModelCatalog.ts — public providers และ Workers AI Whisper ห้ามอยู่ใน chat chain');
    }
    if (!cascade.some((tier) => tier?.id === 'offline-isan' && tier?.ready === true)) {
      lines.push('❌ Local-0.1 fallback ไม่พร้อม');
      help.push('ตรวจ src/lib/offlineIsanAi.ts แล้วรัน npm run test:cf');
    }
  } else {
    lines.push('❌ /api/health ไม่มีรายการ chatCascade');
    help.push('deploy API health รุ่นล่าสุด และให้ /api/health รายงาน Gemini → Local-0.1');
  }

  // Department summaries should use only the Gemini/Local chat allowlist; transcription is separate.
  const departments = Array.isArray(ai.departments) ? ai.departments : [];
  if (departments.length > 0) {
    lines.push(`ℹ️  แผนก AI ${departments.length} แผนก — งานไหนให้ใครตอบก่อน:`);
    for (const dept of departments) {
      lines.push(`      ${dept.emoji || '•'} ${clip(dept.name || dept.id, 44)} → ${clip(dept.plan || '—', 58)}${dept.localFirst ? ' (ถามเครื่องก่อน)' : ''}`);
      if (dept.id === 'transcribe') continue;
      if (/https?:\/\/|workers-ai|pollinations|duckchat/i.test(String(dept.plan || ''))) {
        lines.push(`❌ แผนก ${clip(dept.name || dept.id, 40)} มี provider ที่ไม่อนุญาตใน chat plan`);
        help.push(`ตรวจ src/lib/aiDepartments.ts → tierOrder ของแผนก ${dept.id} แล้วรัน npm run test:dept`);
      }
    }
  } else {
    lines.push('ℹ️  คำตอบนี้ยังไม่มีตารางแผนก AI — เป็น deploy รุ่นก่อนแยกแผนก');
  }

  // Local-0.1 is always expected to be available regardless of Gemini configuration.
  if (ai.offline?.ready === true) {
    lines.push(`✅ Chat fallback พร้อมเสมอ: ${clip(ai.offline.id || 'offline-isan', 30)} / ${clip(ai.offline.model || '', 20)} (${clip(ai.offline.language || 'th', 20)})`);
  } else {
    lines.push('❌ ชั้นออฟไลน์ (Local-0.1) ไม่พร้อม — ร้านจะไม่มีคำตอบสำรองเมื่อ Gemini ใช้ไม่ได้');
    help.push('ตรวจ src/lib/offlineIsanAi.ts แล้วรัน npm run test:cf / test:ev');
  }

  const bad = lines.filter((line) => line.startsWith('❌')).length;
  const warn = lines.filter((line) => line.startsWith('⚠️')).length;
  const headline = bad > 0
    ? `❌ สาย AI ยังไม่ครบ — เจอ ${bad} ปัญหา${warn ? ` + ${warn} คำเตือน` : ''}`
    : warn > 0
      ? `⚠️  สาย AI ใช้ได้ (มี ${warn} คำเตือน)`
      : '✅ Chat route ตรวจแล้ว: Gemini server key (ถ้ามี) → Local-0.1 fallback';
  return { ok: bad === 0, headline, lines, help };
}

// ---------- การทำงานจริง ----------

/** อ่าน flag จาก argv — npm ส่ง "--" มาคั่น จึงต้องกรองทิ้ง */
export function parseArgs(argv = []) {
  const args = (Array.isArray(argv) ? argv : []).filter((a) => typeof a === 'string' && a !== '--');
  let url = DEFAULT_URL;
  let asJson = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--json') asJson = true;
    else if (a.startsWith('--url=')) url = a.slice(6);
    else if (a === '--url' && args[i + 1]) url = args[++i];
  }
  return { url: String(url || DEFAULT_URL).replace(/\/+$/, ''), asJson };
}

async function getJson(url) {
  const res = await fetch(url, { headers: { accept: 'application/json', 'cache-control': 'no-cache' } });
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = null;
  }
  return { status: res.status, data, text };
}

async function main() {
  const { url, asJson } = parseArgs(process.argv.slice(2));
  process.stdout.write(`\n🩺 ตรวจสาย AI ของ ${url}\n`);

  let health;
  try {
    const res = await getJson(`${url}/api/health`);
    process.stdout.write(`   GET /api/health → HTTP ${res.status}\n`);
    if (!res.data) {
      process.stdout.write(`   ❌ คำตอบไม่ใช่ JSON: ${clip(res.text, 160)}\n\n`);
      process.exit(1);
    }
    health = res.data;
  } catch (err) {
    process.stdout.write(`\n❌ ยิงไปที่ ${url} ไม่สำเร็จ: ${err?.message || err}\n`);
    process.stdout.write('   • ถ้าเป็น http://localhost:3000 → รัน npm run dev ก่อน\n');
    process.stdout.write('   • ถ้าเป็น production → เช็กเน็ตเครื่องนี้ และดูว่า deploy ล่าสุดสำเร็จไหม\n\n');
    process.exit(1);
  }

  if (asJson) process.stdout.write(`${JSON.stringify(health, null, 2)}\n`);

  const verdict = explainHealth(health);
  process.stdout.write(`\n   ${verdict.headline}\n`);
  for (const line of verdict.lines) process.stdout.write(`   ${line}\n`);

  // Public-provider probes are diagnostics only; they never produce chat answers.
  try {
    const pub = await getJson(`${url}/api/public-ai/status`);
    if (pub.data) {
      const providers = Array.isArray(pub.data.providers) ? pub.data.providers : [];
      const ready = providers.filter((p) => p.reachable).map((p) => p.id || p.name);
      process.stdout.write(
        providers.length > 0
          ? `   ℹ️  Public AI endpoint probes (diagnostic only; not used by chat): ${ready.length > 0 ? `reachable ${ready.join(', ')}` : 'none reachable'} (จาก ${providers.length} ตัว)\n`
          : `   ℹ️  /api/public-ai/status ตอบมาแต่ไม่มีตาราง providers\n`,
      );
    }
  } catch {
    process.stdout.write('   ⚠️  ตรวจ /api/public-ai/status ไม่ได้ (ข้าม — ไม่กระทบผลข้างบน)\n');
  }

  if (verdict.help.length > 0) {
    process.stdout.write('\n   💡 วิธีแก้:\n');
    for (const h of verdict.help) process.stdout.write(`      • ${h}\n`);
  }
  process.stdout.write('\n');
  process.exit(verdict.ok ? 0 : 1);
}

const invokedDirectly = process.argv[1] && /live-ai-check\.mjs$/.test(process.argv[1]);
if (invokedDirectly) {
  main().catch((err) => {
    process.stdout.write(`\n❌ สคริปต์ตรวจพังระหว่างรัน: ${err?.message || err}\n\n`);
    process.exit(1);
  });
}
