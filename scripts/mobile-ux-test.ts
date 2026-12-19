/**
 * ชุดทดสอบ "ต้นแบบ UI/UX มือถือ" ของร้าน — รันออฟไลน์ 100% ไม่ต้องมีเน็ต/คีย์/DOM
 *
 * ทำไมต้องมี: ลูกพี่แจ้งว่าฟีเจอร์เยอะแต่จอเล็ก เวลา**มือเปียก/เลอะน้ำมัน** ปุ่มมันเบียดกัน กดพลาด
 * และหาปุ่มยาก — จึงตกลงแนวทางกันว่า "ใช้ทีละอย่างเท่าที่จำเป็น" เริ่มจากการ์ดแชทมาสคอต:
 * เวลา AI จะลงมือทำอะไรต่อ ต้องมีปุ่ม **ยืนยัน / ยกเลิก** ให้กดอนุมัติก่อน โดยปุ่มจริงไป
 * **กินช่องคำถามด่วนเท่าจำนวนปุ่มที่มีจริงตอนนั้น** คำถามด่วนที่เหลือคงไว้เหมือนเดิม
 * และ**พอกดปุ่มแล้ว แถวต้องคืนสถานะเป็นคำถามด่วนชุดเดิม**
 *
 * ครอบคลุม:
 *  A. กฎแถวคำถามด่วน (src/lib/approvalQuickRow.ts) — ตรรกะจริง ยิงฟังก์ชันจริง
 *  B. จำนวนปุ่มต้องมาจากงานจริง ณ ตอนนั้น (2 ปุ่มทั่วไป / 3 ปุ่มงานบิล-ปิดงาน)
 *  C. กดแล้วคืนสถานะ + กันกดซ้ำ/กด id มั่ว (ห้ามดำเนินการซ้ำสองรอบ)
 *  D. การต่อสายจริงใน MascotBubble / MascotChatPanel / App.tsx (ตรวจโค้ดจริงในไฟล์)
 *  E. เกณฑ์ทัชมือถือ: ปุ่มอนุมัติสูง ≥48px เว้นระยะห่าง ไม่พึ่งสีอย่างเดียว มีป้ายกำกับ
 *  G. ฟอนต์ไทย/อังกฤษ: ต้องโฮสต์เอง (ไม่พึ่ง CDN) และทุกสแตก mono/display ต้องมีฟอนต์ที่มี glyph ไทย
 *     — บั๊กจริงที่เจอ: CSS อ้าง 'Geist Mono' ที่ไม่เคยโหลด → ตก monospace ระบบ → ภาษาไทยในผังอะไหล่แท้เพี้ยน
 *  H. สั่นยืนยันจังหวะกด (haptics) สำหรับมือเปียก/ใส่ถุงมือ
 *
 * รัน: npm run test:ux
 */
import fs from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PartImageField } from '../src/components/parts/PartImageField';
import { PartImageViewer } from '../src/components/parts/PartImageViewer';
import { InventoryTrackerModal } from '../src/components/InventoryTrackerModal';
import { GarageActionCard } from '../src/components/chat/GarageActionCard';
import { SyncNotification } from '../src/components/SyncNotification';
import { classifyInventoryCategory } from '../src/lib/inventoryTaxonomy';
import { matchesInventoryModel, normalizeCompatibleModels } from '../src/lib/inventoryFitment';
import {
  INVENTORY_STORAGE_BUDGET_CHARS,
  PART_IMAGE_MAX_BASE64_CHARS,
  PART_IMAGE_MAX_DIM,
  compressPartImage,
  estimateInventoryImageChars,
  inventoryStorageReport,
  partImageDataUrl,
  stripImagesForSync,
} from '../src/lib/partImages';
import type { InventoryItem } from '../src/types';
import { generateRepairSummary } from '../src/services/repairSummaryService';
import { DEFAULT_INVENTORY_BOT_SETTINGS, type InventoryDemandReport } from '../src/services/inventoryPlanning';
import { CustomerInvoiceSlip } from '../src/components/CustomerInvoiceSlip';
import {
  DEFAULT_PAYMENT_URL,
  normalizePaymentUrl,
  loadPaymentSettings,
  savePaymentSettings,
  paymentShortLabel,
  paymentQrSvg,
} from '../src/lib/paymentLink';
import {
  SHOP_CODES,
  SHOP_GOLDEN_RULES,
  SHOP_PINNED_TERMS,
  SHOP_SLANG,
  SHOP_TERMS,
  SHOP_TERMS_COUNT,
  normalizeShopWord,
  shopTermById,
} from '../src/data/shopDictionary';
import {
  BINARY_BITS,
  auditShopBinary,
  binaryGrouped,
  binaryTag,
  binaryToTerm,
  parseBinaryTags,
} from '../src/lib/shopBinary';
import { ENGINE_CODE_LABEL, buildPick, goldenRules, resolveShopSpeak } from '../src/lib/shopSpeak';
import { ShopDictionaryPanel } from '../src/components/chat/ShopDictionaryPanel';
import {
  loadChatOrderSettings,
  saveChatOrderSettings,
  orderMessages,
} from '../src/lib/chatOrder';
import {
  GOV_SALARY_TABLE,
  GOV_SALARY_BASE,
  loadLaborIndexSettings,
  saveLaborIndexSettings,
  currentGovSalaryRow,
  laborIndexFactor,
  indexedLaborPrice,
  validateOverrideSalary,
} from '../src/lib/laborIndex';
import {
  thaiIdCheckDigit,
  normalizePromptPayInput,
  buildThaiQrPayload,
  crc16ccitt,
  resolvePaymentQr,
} from '../src/lib/promptPayQr';
import {
  approvalPromptForAction,
  buildQuickRow,
  pressQuickRowApproval,
  quickRowState,
  splitQuickRow,
  APPROVAL_CANCEL_ID,
  APPROVAL_CONFIRM_ID,
  APPROVAL_CONFIRM_INVOICE_ID,
  MAX_QUICK_ITEMS,
} from '../src/lib/approvalQuickRow';
import type { GarageAction } from '../src/types/chat';

const EMPTY_INVENTORY_DEMAND_REPORT: InventoryDemandReport = {
  asOf: '2026-11-12T00:00:00.000Z',
  salesWindowDays: 30,
  targetCoverageDays: 14,
  invoicesReviewed: 0,
  invoicesWithRecordedDeductions: 0,
  matchedDeductionLines: 0,
  unmatchedDeductionLines: 0,
  soldUnits: 0,
  salesDataAvailable: false,
  lowStockCount: 0,
  items: [],
  recommendations: [],
  topSelling: [],
  categoryDemand: [],
};

let pass = 0;
const failures: string[] = [];
function check(name: string, cond: boolean, detail = '') {
  if (cond) pass++;
  else failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
}

const Q3 = ['เช็คสต็อกโซ่', 'ออกบิลลูกค้าคนนี้', 'ดูผังอะไหล่แท้ Wave 110i'];

// Voice-call microphone must be opt-in and activated by a direct user gesture.
{
  const voice = fs.readFileSync('src/components/VoiceCallModal.tsx', 'utf8');
  const speech = fs.readFileSync('src/services/speechService.ts', 'utf8');
  const native = fs.readFileSync('app/src/main/java/com/example/motorboy/MainActivity.kt', 'utf8');
  const onCreate = native.slice(native.indexOf('override fun onCreate('), native.indexOf('private fun applySystemBarInsets'));
  check('VOICE1 เปิดสายมาเริ่มแบบปิดไมค์ และต้องแตะปุ่มเพื่อเปิดเอง',
    voice.includes('const [isMuted, setIsMuted] = useState(true)')
    && voice.includes('onClick={handleToggleMic}')
    && voice.includes('isMutedRef.current = false;')
    && voice.includes('resumeListening();'));
  check('VOICE2 ปุ่มเปิดไมค์ถูกปิดระหว่าง AI กำลังตอบ และแสดงคำแนะนำให้รอ',
    voice.includes('const handleToggleMic = () =>')
    && voice.includes('รอให้ AI ตอบจบก่อน แล้วแตะเปิดไมค์อีกครั้ง')
    && voice.includes('isMuted && (isAiSpeaking || isAiProcessing)'));
  check('VOICE3 SpeechRecognition กัน start ซ้อน และล็อกไมค์ไว้ระหว่าง PTT ถอดเสียงรอบสุดท้าย',
    speech.includes('private isStartPending: boolean = false;')
    && speech.includes('private isStopPending: boolean = false;')
    && speech.includes('if (this.isListening || this.isStartPending || this.isStopPending)'));
  check('VOICE4 Android ไม่ขอสิทธิ์ไมค์/กล้องตั้งแต่ onCreate',
    onCreate.length > 0 && !onCreate.includes('requestPermissions('));
  check('VOICE5 WebView media capture ได้ Android RECORD_AUDIO ผ่าน coordinator กลาง ไม่รวม CAMERA ใน prompt ไมค์',
    native.includes('requestMicrophonePermission { microphoneGranted ->')
    && native.includes('requestPermissions(arrayOf(permission), REQ_MIC_PERMISSION)')
    && native.includes('PermissionRequest.RESOURCE_AUDIO_CAPTURE')
    && !native.includes('requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO, Manifest.permission.CAMERA)'));
  check('VOICE6 WebView ตรวจ trusted origin และ grant เฉพาะ AUDIO/VIDEO ที่ร้องขอ',
    native.includes('isTrustedWebPermissionOrigin(request.origin)')
    && native.includes('requested.any { androidPermissionForWebResource(it) == null }')
    && native.includes('request.grant(granted.toTypedArray())')
    && !native.includes('request.grant(request.resources)'));
  check('VOICE7 UI ไม่โฆษณาว่าเป็น WebRTC/Realtime duplex เมื่อใช้ browser speech',
    voice.includes('Browser Speech + AI Chat') && !voice.includes('Turbo Live Voice'));
  check('VOICE8 การแจ้งเหตุผล startListening() ไม่ถูกข้อความ generic เขียนทับจนปิดไมค์ผิดสาเหตุ',
    voice.includes('let startErrorMessage: string | null = null;')
    && voice.includes('setMicError(startErrorMessage ||')
    && speech.indexOf('this.isStartPending = true;') < speech.indexOf('this.stopSpeaking();'));
  const androidShim = fs.readFileSync('src/lib/androidShell.ts', 'utf8');
  const cloudSpeech = fs.readFileSync('src/services/cloudSpeechRecognition.ts', 'utf8');
  check('VOICE9 Android live speech ใช้ MediaRecorder + shared Whisper speech-to-text route โดยไม่ส่ง provider override หรือเรียก native SpeechRecognizer',
    androidShim.includes('w.SpeechRecognition = CloudSpeechRecognition')
    && cloudSpeech.includes('transcribeVoiceNote(blob, mimeType)')
    && !/transcribeVoiceNote\(blob, mimeType,\s*['"]/.test(cloudSpeech)
    && !androidShim.includes('s.startSpeech('));
  check('VOICE10 ปล่อยกด PTT แล้ว flush คลิปสุดท้ายรอผลถอดเสียงแทน abort ทิ้ง',
    fs.readFileSync('src/components/HandsFreeDashboardModal.tsx', 'utf8').includes("stopListening('hands-free', { flush: true })")
    && fs.readFileSync('src/components/chat/WalkieTalkieButton.tsx', 'utf8').includes("stopListening('walkie-talkie', { flush: true })")
    && speech.includes('stopWaiters') && speech.includes('resolveStopWaiters()'));
}

function makeAction(over: Partial<GarageAction> = {}): GarageAction {
  return {
    id: 'act-1',
    type: 'update_stock',
    title: 'ตัดสต็อก: ผ้าเบรกหน้า (-2)',
    status: 'pending_confirmation',
    data: {},
    timestamp: '09:41',
    ...over,
  } as GarageAction;
}

// =====================================================================
// A. กฎแถวคำถามด่วน
// =====================================================================
{
  // กฎ 1: ไม่มีเรื่องรออนุมัติ → คำถามด่วนชุดเดิมเป๊ะ
  const row = buildQuickRow(Q3, null);
  check('A1 ไม่มีอนุมัติ: ได้คำถามด่วนครบ 3 ข้อ', row.length === 3 && row.every((r) => r.kind === 'question'));
  check('A1 ไม่มีอนุมัติ: เนื้อความ+ลำดับเดิมเป๊ะ', JSON.stringify(row.map((r) => r.label)) === JSON.stringify(Q3));
  check('A1 ไม่มีอนุมัติ: approval = undefined ก็ต้องเหมือน null', JSON.stringify(buildQuickRow(Q3, undefined).map((r) => r.label)) === JSON.stringify(Q3));
  check('A2 เพดานแถวกล่องมาสคอต = 3 (จอแคบไม่ยัดเกิน)', MAX_QUICK_ITEMS === 3 && buildQuickRow([...Q3, 'ข้อ 4', 'ข้อ 5'], null).length === 3);
}
{
  // กฎ 2: ปุ่มจริง N ปุ่มกิน N ช่องแรก — ที่เหลือคงเดิม
  const two = approvalPromptForAction(makeAction())!;
  const row = buildQuickRow(Q3, two);
  const { approvals, questions } = splitQuickRow(row);
  check('B1 2 ปุ่ม: กิน 2 ช่องแรก', row.length === 3 && row[0].kind === 'approval' && row[1].kind === 'approval');
  check('B1 2 ปุ่ม: ลำดับ ยืนยัน ก่อน ยกเลิก', approvals[0].buttonId === APPROVAL_CONFIRM_ID && approvals[1].buttonId === APPROVAL_CANCEL_ID);
  check('B2 2 ปุ่ม: คำถามด่วนที่เหลือคงข้อเดิม (ข้อ 3) ไม่สลับไม่แต่งใหม่', questions.length === 1 && questions[0].label === Q3[2]);

  const one = { id: 'a', title: 't', buttons: [{ id: 'confirm', label: 'ยืนยัน', tone: 'confirm' as const }] };
  const row1 = buildQuickRow(Q3, one);
  check('B3 1 ปุ่ม: กินช่องเดียว คำถามที่เหลือคงไว้ 2 ข้อ', row1.length === 3 && row1[0].kind === 'approval' && row1[1].label === Q3[1] && row1[2].label === Q3[2]);

  const inv = approvalPromptForAction(makeAction({ type: 'create_invoice', title: 'ออกบิลคิดเงิน: คุณ สมชาย' }))!;
  check('B4 งานบิล: ได้ 3 ปุ่มจริง', inv.buttons.length === 3);
  const Q5 = [...Q3, 'นัดลูกค้าพรุ่งนี้', 'สแกนสต็อกใกล้หมด'];
  const row3 = buildQuickRow(Q5, inv, 5);
  const sp3 = splitQuickRow(row3);
  check('B4 3 ปุ่ม + คำถาม 5 ข้อ: กิน 3 ช่องแรก คำถามที่เหลือคงข้อ 4-5 ตามเดิม', sp3.approvals.length === 3 && JSON.stringify(sp3.questions.map((q) => q.label)) === JSON.stringify(Q5.slice(3)));
  const row3cap = buildQuickRow(Q3, inv);
  check('B5 3 ปุ่ม + เพดาน 3: แสดงปุ่มครบ ไม่เหลือคำถาม (ไม่ยัดจนเบียด)', row3cap.length === 3 && row3cap.every((r) => r.kind === 'approval'));
}
{
  // กฎ 3: คำถามน้อยกว่าปุ่ม → แสดงเฉพาะปุ่ม ห้ามแต่งคำถามด่วนปลอม
  const two = approvalPromptForAction(makeAction())!;
  const row = buildQuickRow(['ข้อเดียว'], two);
  check('C1 คำถาม 1 + ปุ่ม 2: ได้ 2 ปุ่ม ไม่มีการแต่งคำถามเพิ่ม', row.length === 2 && row.every((r) => r.kind === 'approval'));
  const rowEmpty = buildQuickRow([], two);
  check('C2 ไม่มีคำถามเลย: ได้เฉพาะ 2 ปุ่ม', rowEmpty.length === 2 && rowEmpty.every((r) => r.kind === 'approval'));
  const rowNull = buildQuickRow(null, two);
  check('C3 questions = null: ไม่พัง ได้เฉพาะปุ่ม', rowNull.length === 2);
  const rowJunk = buildQuickRow(['', '   ', 'ของจริง'] as string[], null);
  check('C4 คำถามว่าง/ช่องว่างล้วนถูกกรองออก (ไม่เกิดชิปว่างให้กดพลาด)', rowJunk.length === 1 && rowJunk[0].label === 'ของจริง');
  const rowTight = buildQuickRow(Q3, two, 1);
  check('C5 เพดานแคบกว่าจำนวนปุ่ม: ห้ามทิ้งปุ่มอนุมัติเด็ดขาด', rowTight.length === 2 && rowTight.every((r) => r.kind === 'approval'));
  const keys = buildQuickRow(['ซ้ำ', 'ซ้ำ'], null).map((r) => r.key);
  check('C6 คำถามซ้ำกันต้องไม่ชน key (React ไม่เตือน/ไม่เรนเดอร์พลาด)', new Set(keys).size === keys.length);
}

// =====================================================================
// B. จำนวนปุ่มมาจากชนิดงานจริง ณ ตอนนั้น
// =====================================================================
{
  const general = approvalPromptForAction(makeAction({ type: 'update_stock' }));
  check('D1 งานทั่วไป: 2 ปุ่ม (ยืนยัน/ยกเลิก)', general!.buttons.length === 2 && general!.buttons.map((b) => b.id).join(',') === `${APPROVAL_CONFIRM_ID},${APPROVAL_CANCEL_ID}`);
  check('D1 ป้ายปุ่มเป็นไทยสั้น ๆ อ่านออกตอนรีบ', general!.buttons[0].label === 'ยืนยัน' && general!.buttons[1].label === 'ยกเลิก');
  check('D2 tone: ยืนยัน=confirm ยกเลิก=cancel (ฝั่ง UI ผูกสี/ไอคอนตามนี้)', general!.buttons[0].tone === 'confirm' && general!.buttons[1].tone === 'cancel');

  const invoice = approvalPromptForAction(makeAction({ type: 'create_invoice', title: 'ออกบิล: คุณ สมชาย' }));
  check('D3 งานออกบิล: 3 ปุ่ม มี "ยืนยัน + เปิดบิล"', invoice!.buttons.length === 3 && invoice!.buttons[1].id === APPROVAL_CONFIRM_INVOICE_ID && invoice!.buttons[1].tone === 'confirm_invoice');
  check('D3 ปุ่มยกเลิกยังอยู่ท้ายสุดเสมอ (กันกดผิด)', invoice!.buttons[2].id === APPROVAL_CANCEL_ID);

  const jobDone = approvalPromptForAction(makeAction({ type: 'update_job_status', data: { status: 'completed' } }));
  check('D4 ปิดงานซ่อม (completed): 3 ปุ่ม เพราะออกบิลต่อได้', jobDone!.buttons.length === 3);
  const jobOther = approvalPromptForAction(makeAction({ type: 'update_job_status', data: { status: 'repairing' } }));
  check('D5 เปลี่ยนสถานะงานอื่น: 2 ปุ่ม (ไม่มีปุ่มบิลมาให้งง)', jobOther!.buttons.length === 2);

  const noInv = approvalPromptForAction(makeAction({ type: 'create_invoice' }), { supportsInvoice: false });
  check('D6 ร้านไม่รองรับสายบิล: เหลือ 2 ปุ่ม ไม่โชว์ปุ่มที่กดแล้วไม่เกิดอะไร', noInv!.buttons.length === 2);

  check('E1 action ที่ตัดสินไปแล้ว (executed) → ไม่มีปุ่มค้าง', approvalPromptForAction(makeAction({ status: 'executed' })) === null);
  check('E2 action ที่ยกเลิกแล้ว → ไม่มีปุ่มค้าง', approvalPromptForAction(makeAction({ status: 'cancelled' })) === null);
  check('E3 ไม่มี action → null (ไม่เดาว่าต้องอนุมัติ)', approvalPromptForAction(null) === null && approvalPromptForAction(undefined) === null);
  const longTitle = approvalPromptForAction(makeAction({ title: 'ย'.repeat(300) }));
  check('E4 หัวข้อยาวถูกตัด 140 ตัว (ไม่ดันปุ่มตกจอ)', longTitle!.title.length === 140);
  check('E5 หัวข้อมาจาก action.title จริง', approvalPromptForAction(makeAction({ title: 'เปิดเคสรับรถ: Honda Wave 110i' }))!.title === 'เปิดเคสรับรถ: Honda Wave 110i');
}

// =====================================================================
// C. กดปุ่มแล้วคืนสถานะคำถามด่วนเหมือนเดิม
// =====================================================================
{
  const prompt = approvalPromptForAction(makeAction())!;
  const before = quickRowState(Q3, prompt);
  const confirmed = pressQuickRowApproval(before, APPROVAL_CONFIRM_ID);
  check('F1 กดยืนยัน: ได้ปุ่มที่กดกลับมาให้ App รู้ว่าจะทำอะไร', confirmed.pressed?.id === APPROVAL_CONFIRM_ID && confirmed.pressed?.tone === 'confirm');
  check('F2 กดยืนยัน: เรื่องรออนุมัติจบ (แถวคืนเป็นคำถามด่วน)', confirmed.state.approval === null);
  check('F3 กดยืนยัน: คำถามด่วนชุดเดิมกลับคืนครบทุกข้อเหมือนก่อนกด', JSON.stringify(confirmed.state.questions) === JSON.stringify(Q3));
  check('F4 กดยืนยัน: แถวที่เรนเดอร์ต่อ = คำถามด่วนล้วน', buildQuickRow(confirmed.state.questions, confirmed.state.approval).every((r) => r.kind === 'question'));

  const cancelled = pressQuickRowApproval(before, APPROVAL_CANCEL_ID);
  check('F5 กดยกเลิก: คืนสถานะเหมือนกัน (คำถามด่วนกลับมาครบ)', cancelled.pressed?.id === APPROVAL_CANCEL_ID && cancelled.state.approval === null && JSON.stringify(cancelled.state.questions) === JSON.stringify(Q3));

  const invoicePrompt = approvalPromptForAction(makeAction({ type: 'create_invoice' }))!;
  const inv = pressQuickRowApproval(quickRowState(Q3, invoicePrompt), APPROVAL_CONFIRM_INVOICE_ID);
  check('F6 กด "ยืนยัน + เปิดบิล": รู้ว่าเป็นปุ่มบิล และคืนคำถามด่วน', inv.pressed?.tone === 'confirm_invoice' && inv.state.approval === null && inv.state.questions.length === 3);

  const junk = pressQuickRowApproval(before, 'ปุ่มที่ไม่มีอยู่จริง');
  check('G1 กด id มั่ว: ไม่เกิดอะไรขึ้น (ไม่ทำเหมือนกดสำเร็จ)', junk.pressed === null && junk.state.approval === prompt && junk.state.questions === before.questions);
  const again = pressQuickRowApproval(confirmed.state, APPROVAL_CONFIRM_ID);
  check('G2 กดซ้ำครั้งที่สองหลังตัดสินแล้ว: ไม่ดำเนินการซ้ำ (กันมือเปียกกดเบิ้ล)', again.pressed === null && again.state.approval === null);
  const noApproval = pressQuickRowApproval(quickRowState(Q3, null), APPROVAL_CONFIRM_ID);
  check('G3 ไม่มีเรื่องรออนุมัติ: กดแล้วนิ่ง ไม่มั่วสถานะ', noApproval.pressed === null && noApproval.state.approval === null);
  const mutated = quickRowState(Q3, prompt);
  mutated.questions.push('แอบเติม');
  const afterPress = pressQuickRowApproval(quickRowState(Q3, prompt), APPROVAL_CONFIRM_ID);
  check('G4 state ไม่แชร์ array กับชุดคำถามต้นทาง (แก้ที่หนึ่งไม่พังอีกที่)', afterPress.state.questions.length === 3 && mutated.questions.length === 4);
}

// =====================================================================
// D. การต่อสายจริงในคอมโพเนนต์ + App
// =====================================================================
const bubble = fs.readFileSync('src/components/mascot/MascotBubble.tsx', 'utf8');
const panel = fs.readFileSync('src/components/mascot/MascotChatPanel.tsx', 'utf8');
const app = fs.readFileSync('src/App.tsx', 'utf8');
const types = fs.readFileSync('src/components/mascot/mascot.types.ts', 'utf8');

check('H1 กล่องข้อความมาสคอตรับ prop approval + onApprovalPress (ประกาศใน types)', types.includes('approval?: ApprovalPrompt | null;') && types.includes('onApprovalPress?: (buttonId: string) => void;'));
check('H2 กล่องข้อความสร้างแถวด้วย buildQuickRow (ไม่เขียนกฎซ้ำเองในที่อื่น)', bubble.includes('buildQuickRow(suggestions, approval)') && bubble.includes('splitQuickRow(quickRow)'));
check('H3 กล่องข้อความเรนเดอร์คำถามที่เหลือจากแถวเดียวกัน (ปุ่มกินช่อง ไม่ใช่บล็อกแยก)', bubble.includes('{questions.map((q) => (') && bubble.includes('onPickSuggestion?.(q.label)'));
check('H4 กล่องข้อความบอกตรง ๆ ว่ารออนุมัติเรื่องอะไร (เอา title จริงมาโชว์)', bubble.includes('รออนุมัติ:') && bubble.includes('{approval.title}'));
check('H5 กล่องข้อความกดปุ่มแล้วส่ง id กลับไป App (ไม่ตัดสินใจเองใน UI)', bubble.includes('onApprovalPress?.(b.buttonId)'));
check('H6 ตอนรออนุมัติ ซ่อนปุ่มสุ่มทางลัด — กันแถวขยับหนีตอนกำลังจะกด', bubble.includes('onRefreshSuggestions && !hasApproval'));
check('H7 แถวโชว์ได้แม้ไม่มีคำถามด่วน (มีแค่อนุมัติก็ต้องกดได้)', bubble.includes('{quickRow.length > 0 && !isBusy && ('));

check('I1 แชทเต็มใช้กฎแถวชุดเดียวกับกล่องข้อความ (แนวทางเดียวกันทั้งแอป)', panel.includes("import { buildQuickRow, splitQuickRow, type ApprovalPrompt } from '../../lib/approvalQuickRow'") && panel.includes('buildQuickRow(suggestions, approval'));
check('I2 แชทเต็ม: ปุ่มอนุมัติกินช่องแรก คำถามที่เหลือคงไว้', panel.includes('{approvals.map((b) =>') && panel.includes('{questions.map((q) => ('));
check('I3 แชทเต็ม: กดปุ่มส่ง id กลับ App ชุดเดียวกัน', panel.includes('onApprovalPress?.(b.buttonId)'));
check('I4 แชทเต็ม: ตอนรออนุมัติซ่อนปุ่มสุ่มทางลัด', panel.includes('{!hasApproval && ('));

check('J1 App: เอาเฉพาะคำตอบของหน้านี้ที่ status = pending_confirmation (ไม่อนุมัติแทน ไม่ค้างเรื่องเก่า)', app.includes("return action && action.status === 'pending_confirmation' ? action : null;") && app.includes('mascotShowsReply ? lastAssistantMsg?.action : undefined'));
check('J2 App: จำนวนปุ่มมาจาก approvalPromptForAction (ไม่ hardcode 2 ปุ่ม)', app.includes('approvalPromptForAction(pendingApprovalAction)'));
check('J3 App: กดยกเลิก = เปลี่ยนสถานะเป็น cancelled เท่านั้น ไม่แตะข้อมูลร้าน', app.includes("markActionStatus(action.id, 'cancelled')") && app.includes('ยังไม่แตะข้อมูลร้าน'));
check('J4 App: กดยืนยัน = executeGarageAction แล้วค่อยทำเครื่องหมายว่า executed', app.includes('void executeGarageAction(action);') && app.includes("markActionStatus(action.id, 'executed')"));
check('J5 App: กด "ยืนยัน + เปิดบิล" = เดินสายบิลเดิมของร้าน (ไม่ทำทางลัดใหม่)', app.includes('void handleConfirmAndInvoice(action);'));
check('J6 App: ไม่มีเรื่องรออนุมัติ → กดอะไรก็ไม่เกิด (กันกดค้าง/กดซ้ำ)', app.includes('if (!action) return; // กันกดซ้ำ/กดค้างหลังตัดสินไปแล้ว'));
check('J7 App: ส่ง approval เข้าทั้งกล่องข้อความและแชทเต็ม', (app.match(/approval=\{mascotApproval\}/g) || []).length === 2 && (app.match(/onApprovalPress=\{handleApprovalPress\}/g) || []).length === 2);
check('J8 App: กดปุ่มแล้วบอกผลด้วย toast (นิ้วเปียกกดก็รู้ว่าโดน)', (app.match(/showToast\(/g) || []).length >= 2 && app.includes("showToast('✅ ดำเนินการเรียบร้อยแล้วครับลูกพี่!', 'success')"));
check('J9 App: หลังยืนยันการแก้คลัง ใช้ PIN เดิมตรวจและซิงค์ทันที; ไม่มี PIN เปิดการ์ด Cloud Sync; ออฟไลน์เก็บรอลองซ้ำ',
  app.includes('const syncInventoryMutation = useCallback(async (updatedItems: InventoryItem[]) =>')
  && app.includes('syncManager.verifyShopInventoryPin(ownerPin)')
  && app.includes('await handleSyncAll(undefined, updatedItems)')
  && app.includes("setIsSyncModalOpen(true);")
  && app.includes('void syncInventoryMutation(result.nextItems)')
  && app.includes('inventoryNeedsCloudSyncRef.current && syncManager.getShopInventoryPin()'));

// =====================================================================
// E. เกณฑ์ทัชมือถือ (มือเปียก/เลอะน้ำมัน)
// =====================================================================
for (const [name, code] of [['กล่องข้อความมาสคอต', bubble], ['แชทเต็ม', panel]] as const) {
  const bigButtons = (code.match(/min-h-\[48px\]/g) || []).length;
  check(`K1 ${name}: ปุ่มอนุมัติสูง ≥48px (นิ้วเปียกกดไม่พลาด)`, bigButtons >= 1, `เจอ ${bigButtons}`);
  check(`K2 ${name}: ปุ่มเว้นระยะห่างกัน (gap-2) ไม่เบียดติดกัน`, code.includes('gap-2'));
  check(`K3 ${name}: ไม่พึ่งสีอย่างเดียว — มีไอคอน + ข้อความกำกับทุกปุ่ม`, code.includes('<Icon className="w-4 h-4 shrink-0" aria-hidden />') && code.includes('<span className="truncate">{b.label}</span>'));
  check(`K4 ${name}: ยืนยัน=เขียว ยกเลิก=แดง บิล=เหลือง (แยกออกจากกันชัด)`, code.includes('bg-emerald-600/90') && code.includes('bg-rose-600/90') && code.includes('bg-amber-500/90'));
  check(`K5 ${name}: ปุ่มมี aria-label อ่านออกด้วยตัวอ่านจอ`, code.includes('aria-label={b.label}'));
}
check('K6 กล่องข้อความ: ปุ่มยืนยัน/ยกเลิกจัดเป็นกริด 2 คอลัมน์บนจอแคบ (ไม่กินที่แนวตั้ง)', bubble.includes("const approvalCols = approvals.length >= 3 ? 2 : approvals.length;") && bubble.includes('gridTemplateColumns: `repeat(${approvalCols}, minmax(0, 1fr))`'));
check('K7 กล่องข้อความ: 3 ปุ่ม → ปุ่มยกเลิกเต็มแถว (กันกดผิดตอนรีบ)', bubble.includes("const wide = approvals.length >= 3 && b.tone === 'cancel';") && bubble.includes("col-span-full"));
check('K8 กล่องข้อความ: ปุ่มกดแล้วมีฟีดแบ็กสัมผัส (active:scale) ไม่ต้องเดาว่าโดนไหม', bubble.includes('active:scale-[0.98]') && panel.includes('active:scale-[0.98]'));
check('K9 แชทเต็ม: ตอนรออนุมัติ คำถามด่วนที่เหลือก็ขยายเป็น ≥44px ด้วย (แถวเดียวกันต้องกดง่ายเท่ากัน)', panel.includes("min-h-[44px] py-2"));
check('K10 กลุ่มปุ่มมี role=group + ป้ายบอกหน้าที่ (ผู้ช่วยอ่านจอรู้ว่าเป็นชุดอนุมัติ)', bubble.includes('role="group"') && bubble.includes('ยืนยันหรือยกเลิกการดำเนินการที่ AI เสนอ'));
const oemUi = fs.readFileSync('src/components/PartsVisualLibrary.tsx', 'utf8');
const mascotPageMenuUi = fs.readFileSync('src/components/mascot/mascot.pageMenu.ts', 'utf8');
check('K11 OEM tablet/mobile: คำอธิบายและป้ายรองซ่อนจนกว่าพื้นที่ header จะพอ', oemUi.includes('hidden md:block text-xs text-slate-400') && oemUi.includes('hidden md:flex items-center gap-2'));
check('K12 OEM มือถือ: Push/Pull และบันทึกภาพย้ายเข้าแผงเครื่องมือพับเก็บ', oemUi.includes('showMobileTools &&') && oemUi.includes('id="oem-mobile-tools"') && oemUi.includes('setShowMobileTools((value) => !value)'));
check('K13 OEM มือถือ: แถบแท็บไม่ wrap และเลื่อนแนวนอนได้', oemUi.includes('flex-nowrap overflow-x-auto') && oemUi.includes('aria-pressed={tab ==='));
check('K14 RCMB: มีปุ่มเมนูหน้านี้แยกจากปุ่มถามปกติ และส่งบริบทหน้าที่กำลังโฟกัส', types.includes('onOpenPageMenu?: () => void;') && bubble.includes('เมนูหน้านี้') && app.includes('onOpenPageMenu={() =>') && app.includes('หน้าปัจจุบัน: ${mascotScreen.title}'));
check('K15 RCMB: เมนูอ่านเฉพาะปุ่ม/ช่องกรอกที่มองเห็นจริง ณ เวลากด', mascotPageMenuUi.includes('getBoundingClientRect()') && mascotPageMenuUi.includes('getComputedStyle') && app.includes('focusedLabel') && app.includes('uniqueControls.join') && app.includes('ห้ามเดาฟังก์ชันที่ไม่มีในรายการ'));

// =====================================================================
// F. ขอบเขตที่ห้ามแตะ (ตามคำสั่งลูกพี่)
// =====================================================================
const overlay = fs.readFileSync('src/components/mascot/MascotOverlay.tsx', 'utf8');
const mascotActivity = fs.readFileSync('src/components/mascot/mascot.activity.ts', 'utf8');
check('L1 มาสคอต: ยังส่ง props เดิมเข้ากล่องข้อความครบ (เพิ่มเฉพาะ approval)', overlay.includes('<MascotBubble\n            {...bubble}') || overlay.includes('{...bubble}'));
check('L2 มาสคอต: runtime activity map ใช้ท่า RCMB working/error ที่ตรงกับสถานะ', overlay.includes('activityPresentation.pose') && mascotActivity.includes("working: { label: 'กำลังประมวลผล', pose: 'working'") && mascotActivity.includes("error: { label: 'เกิดข้อผิดพลาด', pose: 'error'"));
const card = fs.readFileSync('src/components/chat/GarageActionCard.tsx', 'utf8');
check('L3 การ์ดอนุมัติในแชทเดิมยังอยู่ (ปุ่มแถวคำถามด่วนคือทางลัดเพิ่ม ไม่ใช่ของแทน)', card.includes("onConfirm?.(action)") && card.includes("onCancel?.(action.id)"));
check('L4 การ์ดเดิมกับแถวใหม่ใช้กฎปุ่มบิลชุดเดียวกัน (3 ปุ่มเมื่อออกบิล/ปิดงาน)', card.includes("const isInvoiceAction = type === 'create_invoice';") && card.includes("const isCompletedJob = type === 'update_job_status'"));


// =====================================================================
// G. ฟอนต์ไทย/อังกฤษ — ต้องโฮสต์เอง และทุก stack ต้องมีฟอนต์ที่มี glyph ไทย
//    (บั๊กจริงที่เจอ: CSS อ้าง 'Geist Mono' ซึ่งไม่เคยโหลด → ตก monospace ระบบ →
//     ภาษาไทยในผังอะไหล่แท้/ป้าย AI เพี้ยน และจัดคอลัมน์ไม่ตรง จึงล็อกไว้ที่นี่)
// =====================================================================
const indexHtml = fs.readFileSync('index.html', 'utf8');
const mainTsx = fs.readFileSync('src/main.tsx', 'utf8');
const headers = fs.readFileSync('public/_headers', 'utf8');
const sw = fs.readFileSync('public/sw.js', 'utf8');
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));

check('M1 index.html ไม่ดึงฟอนต์จาก CDN แล้ว (WebView/ออฟไลน์โหลดไม่ได้ = ฟอนต์พังทั้งแอป)', !indexHtml.includes('fonts.googleapis.com') && !indexHtml.includes('fonts.gstatic.com'));
check('M2 ฟอนต์ไทย + ละติน + โมโน + ดิสเพลย์ โฮสต์เองผ่าน @fontsource ใน main.tsx', [
  '@fontsource-variable/noto-sans-thai', '@fontsource-variable/inter', '@fontsource-variable/jetbrains-mono',
  '@fontsource/kanit', '@fontsource/rajdhani',
].every((p) => mainTsx.includes(p)));
check('M3 แพ็กเกจฟอนต์อยู่ใน dependencies จริง (ไม่ใช่แค่อ้างในโค้ด)', [
  '@fontsource-variable/noto-sans-thai', '@fontsource-variable/inter', '@fontsource-variable/jetbrains-mono',
  '@fontsource/kanit', '@fontsource/rajdhani', '@fontsource-variable/orbitron',
].every((p) => (pkg.dependencies && pkg.dependencies[p]) || (pkg.devDependencies && pkg.devDependencies[p])));
check('M4 ไฟล์ฟอนต์ subset ภาษาไทยมีอยู่จริงในแพ็กเกจ (ไม่ใช่มีแต่ละติน)', fs.existsSync('node_modules/@fontsource-variable/noto-sans-thai/files') && fs.readdirSync('node_modules/@fontsource/kanit/files').some((f) => f.startsWith('kanit-thai-')));
check('M5 CSP อนุญาตฟอนต์จาก same-origin + data: เท่านั้น (ไม่มีโฮสต์ฟอนต์บุคคลที่สาม)', headers.includes("font-src 'self' data:") && !headers.includes('fonts.gstatic.com') && !headers.includes('fonts.googleapis.com'));
check('M6 service worker แคช /assets/ แบบ cache-first → ฟอนต์ใช้ออฟไลน์ได้ (ชื่อไฟล์มี hash จึงไม่เก่าค้าง)', sw.includes("'/assets/'") && /cache-first|IMMUTABLE_PREFIXES/.test(sw));

// ชื่อครอบครัวฟอนต์ที่ @fontsource ลงทะเบียนจริง (variable ลงท้าย " Variable" — เขียนผิดคือฟอนต์ไม่จับคู่)
const LOADED_FAMILIES = new Set(['Inter Variable', 'JetBrains Mono Variable', 'Noto Sans Thai Variable', 'Orbitron Variable', 'Kanit', 'Rajdhani']);
// ฟอนต์ระบบ/ชื่อ generic ที่ยอมรับได้ (มีในเครื่องหรือเป็น keyword ของ CSS)
const SYSTEM_FAMILIES = new Set([
  'sans-serif', 'serif', 'monospace', 'system-ui', 'ui-monospace', 'ui-sans-serif', 'cursive', 'fantasy', 'emoji', 'math',
  '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'Helvetica Neue', 'Helvetica', 'Arial',
  'SFMono-Regular', 'Menlo', 'Monaco', 'Consolas', 'Liberation Mono', 'Courier New', 'Droid Sans Mono',
  'Apple Color Emoji', 'Segoe UI Emoji', 'Segoe UI Symbol', 'Noto Color Emoji', 'Noto Sans',
]);
const THAI_CAPABLE = ['Noto Sans Thai Variable', 'Kanit'];

// ตัดคอมเมนต์ CSS ออกก่อน (คำอธิบายในคอมเมนต์ไม่ใช่สแตกฟอนต์จริง)
const stripCssComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const cssFiles = ['src/index.css', 'src/neo.css', 'src/components/chat/aiSourceBadge.css'];
// อ่านค่าตัวแปรกลางจาก @theme เพื่อกระจาย var(--font-x) ออกเป็นรายชื่อฟอนต์จริงตอนตรวจ
const themeVars: Record<string, string> = {};
for (const m of stripCssComments(fs.readFileSync('src/index.css', 'utf8')).matchAll(/(--font-[a-z]+):\s*([^;}]+);/g)) {
  themeVars[m[1]] = m[2].trim();
}
const stacks: Array<{ file: string; raw: string; families: string[] }> = [];
for (const file of cssFiles) {
  const css = stripCssComments(fs.readFileSync(file, 'utf8'));
  for (const m of css.matchAll(/font-family:\s*([^;}]+)/g)) {
    // กระจาย var(--font-x) / var(--font-x, fallback) → รายชื่อฟอนต์จริงที่เบราว์เซอร์จะใช้
    const resolved = m[1].replace(/var\(\s*(--font-[a-z]+)\s*(?:,\s*([^)]*))?\)/g, (_all, name: string, fb: string) => themeVars[name] || fb || '');
    const families = resolved.split(',').map((f) => f.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
    stacks.push({ file, raw: resolved.trim(), families });
  }
}
check('M7 เจอสแตกฟอนต์ใน CSS ของโปรเจกต์ (ถ้าไม่เจอ = ตัวเทสต์เองพัง ต้องแก้)', stacks.length >= 8, `เจอ ${stacks.length}`);

const phantoms = stacks.flatMap((s) => s.families.filter((f) => !LOADED_FAMILIES.has(f) && !SYSTEM_FAMILIES.has(f)));
check('M8 ห้ามอ้างชื่อฟอนต์ที่ไม่เคยโหลด (บั๊กเดิม: Geist Mono / Prompt / Sarabun → ตกฟอนต์ระบบแล้วเลย์เอาต์เพี้ยน)', phantoms.length === 0, phantoms.join(', '));
check('M9 ไม่มีชื่อฟอนต์ผี (Geist Mono) ในโค้ดจริงของ CSS', !stripCssComments(fs.readFileSync('src/index.css', 'utf8')).includes('Geist Mono') && !stripCssComments(fs.readFileSync('src/neo.css', 'utf8')).includes('Geist Mono'));
check('M10 ชื่อฟอนต์ variable ต้องเขียนตรงตามที่ลงทะเบียน (มี " Variable") ไม่งั้นไม่จับคู่', fs.readFileSync('src/index.css', 'utf8').includes("'Inter Variable'") && fs.readFileSync('src/index.css', 'utf8').includes("'JetBrains Mono Variable'") && fs.readFileSync('src/index.css', 'utf8').includes("'Noto Sans Thai Variable'"));

const monoStacks = stacks.filter((s) => /mono/i.test(s.raw) || s.families.includes('JetBrains Mono Variable') || s.families.includes('ui-monospace'));
check('M11 เจอสแตกโมโนใน CSS (ที่ใช้กับรหัสอะไหล่/ราคา/หมายเลขในผัง)', monoStacks.length >= 3, `เจอ ${monoStacks.length}`);
check('M12 ทุกสแตกโมโนต้องมีฟอนต์ไทยต่อท้าย — ฟอนต์ mono ไม่มี glyph ไทย ถ้าไม่ใส่ ไทยจะตกฟอนต์ระบบคนละตัวแล้วคอลัมน์เพี้ยน', monoStacks.every((s) => THAI_CAPABLE.some((t) => s.families.includes(t))), monoStacks.filter((s) => !THAI_CAPABLE.some((t) => s.families.includes(t))).map((s) => s.file).join(', '));
check('M13 สแตก display/หัวข้อก็มีฟอนต์ไทย (Rajdhani/Orbitron ไม่มี glyph ไทย)', stacks.filter((s) => s.families.includes('Rajdhani') || s.families.includes('Orbitron Variable')).every((s) => THAI_CAPABLE.some((t) => s.families.includes(t))));
check('M14 ประกาศชุดฟอนต์กลางที่เดียวใน @theme (Tailwind font-sans/font-mono/font-display ใช้ตัวเดียวกันกับ CSS)', /@theme\s*\{[^}]*--font-sans:[^}]*--font-mono:[^}]*--font-display:/s.test(fs.readFileSync('src/index.css', 'utf8')));
check('M15 ป้าย "ใครกำลังตอบ" (มีภาษาไทย) ใช้ชุดฟอนต์กลาง ไม่ใช่ monospace ล้วน', fs.readFileSync('src/components/chat/aiSourceBadge.css', 'utf8').includes('var(--font-mono'));
check('M16 สลิป/ใบเสร็จที่ลูกค้าอ่านใช้ฟอนต์ที่โหลดจริง (เดิมอ้าง Prompt/Sarabun ที่ไม่มีในโปรเจกต์)', fs.readFileSync('src/components/CustomerInvoiceSlip.tsx', 'utf8').includes('var(--font-sans'));

// =====================================================================
// H. สั่นยืนยันจังหวะกด (มือเปียก/ใส่ถุงมือ มองจอไม่ถนัด ต้องรู้ว่ากดโดน)
// =====================================================================
const haptics = fs.readFileSync('src/lib/haptics.ts', 'utf8');
check('N1 มีตัวช่วยสั่นยืนยัน และล้มเหลวเงียบ ๆ ได้ (ห้ามทำให้การยืนยัน/ยกเลิกล้มเหลว)', haptics.includes('export function haptic(') && haptics.includes('try {') && haptics.includes('catch'));
check('N2 เช็คว่าเครื่องรองรับก่อนเรียก navigator.vibrate', haptics.includes('typeof navigator.vibrate === ' + "'function'"));
check('N3 ยืนยันกับยกเลิกสั่นคนละจังหวะ (แยกออกโดยไม่ต้องมองจอ)', haptics.includes('HAPTIC_CONFIRM_MS') && haptics.includes('HAPTIC_CANCEL_MS') && app.includes('haptic(HAPTIC_CONFIRM_MS)') && app.includes('haptic(HAPTIC_CANCEL_MS)'));
check('N4 แอป Android ประกาศสิทธิ์ VIBRATE ไว้แล้ว (WebView ใช้สิทธิ์นี้ตอนเรียก navigator.vibrate)', fs.readFileSync('app/src/main/AndroidManifest.xml', 'utf8').includes('android.permission.VIBRATE'));

// ---------- O. ป้ายเคส + แถบล่าง "หนึ่งการกระทำ = ปุ่มเดียวต่อจอ" (มติลูกพี่ 2026-11-30 รอบ 2) ----------
// ลูกพี่ส่งสกรีนช็อตมาร์ค ✓/✗/✗ มาตรง ๆ:
//   ✓ ปุ่มประ "ยังไม่มีเคส — กดเปิดเคสแล้วเลือกรุ่นรถ" ในป้าย = ถูกแล้ว เก็บไว้เป็นตัวเดียว
//   ✗ ปุ่มม่วง "เปิดเคส · เลือกรุ่นรถ" ที่โผล่ซ้อนใต้ปุ่มประตอนไม่มีเคส =ซ้ำกันต้องถอด
//   ✗ แท็บ "เปิดเคส" กลางแถบล่าง = ซ้ำกับป้าย ต้องถอด
// และสั่งต่อ: "ตรวจ UI จุดซ้ำซ่อน กรณีคล้ายแบบนี้ ทุก ๆ หน้าต่าง การ์ด ฟีเจอร์"
// ผลการตรวจทั้งจอจึงได้กติกาใหม่: การกระทำหนึ่งอย่างต้องมีปุ่มเดียวที่เห็นอยู่บนจอเดียวกัน
//   เปิดเคส/เปิดบิล/มือเลอะ = ป้ายเคส · สลับจอ/คลัง/โทร/เมนู = แถบล่างแถวเดียว · สแกน = หัวจอ · อย่างอื่น = ในเมนู
{
  const layout = fs.readFileSync('src/layouts/GarageLayout.tsx', 'utf8');
  const dash = fs.readFileSync('src/components/Dashboard.tsx', 'utf8');
  const sales = fs.readFileSync('src/components/SalesDashboard.tsx', 'utf8');
  const appO = fs.readFileSync('src/App.tsx', 'utf8');
  const nc = fs.readFileSync('src/components/NewCaseModal.tsx', 'utf8');
  const bannerStart = layout.indexOf('Active Case Banner');
  const banner = layout.slice(bannerStart, layout.indexOf('{children}', bannerStart));
  // อย่าตัดจาก '<nav' ตัวแรก — นั่นคือ <nav> ของลิ้นชักเมนู ต้องเอาตัวที่มี aria-label แถบล่างมือถือ
  const navMarker = layout.indexOf('aria-label="เมนูหลักบนมือถือ"');
  const navStart = layout.lastIndexOf('<nav', navMarker);
  const nav = layout.slice(navStart, layout.indexOf('</nav>', navStart));
  const header = layout.slice(layout.indexOf('<header'), layout.indexOf('</header>'));
  const countIn = (src: string, needle: string) => src.split(needle).length - 1;

  check('O1 ป้ายเคสมีปุ่มเปิดเคส "ปุ่มเดียวต่อสถานะ": ไม่มีเคส = ปุ่มประเต็มแถว · มีเคส = ปุ่มม่วง (ไม่โผล่พร้อมกันสองปุ่ม)',
    countIn(banner, 'onClick={onNewCase}') === 2
    && banner.includes('<span>เปิดเคส · เลือกรุ่นรถ</span>')
    && banner.includes('ยังไม่มีเคส — กดเปิดเคสแล้วเลือกรุ่นรถ')
    && /\{\(activeJob\?\.id \|\| activeJob\?\.bikeModel\) \? \(/.test(banner));
  check('O2 ปุ่มเปิดเคสทั้งสองสถานะสูง ≥48dp (มือเปียก/เลอะน้ำมัน)',
    (banner.match(/min-h-\[48px\]/g) || []).length === 2);
  check('O3 ปุ่มเปิดบิลเหลือ "ปุ่มเดียว" ทั้งป้าย = แถบสรุปงาน (ชื่อรุ่นเป็นข้อมูลไม่ใช่ปุ่ม · ไม่มีปุ่มเปิดบิลเคสนี้ซ้อน)',
    countIn(banner, 'onClick={onOpenInvoice}') === 1
    && !banner.includes('เปิดบิลเคสนี้')
    && banner.includes('<span className="font-bold text-white">{activeJob?.bikeModel || activeCase}</span>'));
  check('O4 แถบสรุปงาน = ปุ่มเปิดบิลที่มีคำใบ้ชัด "ดูบิล ›" และโชว์ตัวเลขจริงจาก activeJob',
    banner.includes('ดูบิล <ChevronRight') && banner.includes("activeJob?.partsUsed?.length || 0")
    && banner.includes("(Number(activeJob?.totalPartsCost) || 0) + (Number(activeJob?.totalLaborCost) || 0)")
    && banner.includes("total.toLocaleString('th-TH')"));
  check('O5 มีเคสแต่บิลยังว่างก็ยังมีทางเข้าบิล (ไม่ปล่อยจอไม่มีปุ่มบิล) — เปลี่ยนข้อความเป็นชวนเพิ่มอะไหล่/ค่าแรง',
    banner.includes('บิลของเคสนี้ยังว่าง — แตะเพื่อเพิ่มอะไหล่/ค่าแรง'));
  check('O6 ไม่มีเคส → ปุ่มเชิญเต็มความกว้างแถวปุ่ม (ตัวที่ลูกพี่มาร์ค ✓) สูง ≥48dp',
    /min-h-\[48px\] flex-1 justify-center[\s\S]{0,400}?ยังไม่มีเคส — กดเปิดเคสแล้วเลือกรุ่นรถ/.test(banner));
  check('O7 ป้ายสถานะงานเดิมไม่หาย (4 สถานะ + ชื่อลูกค้า + ทะเบียน) และปุ่มมือเลอะยังอยู่ปุ่มเดียว ≥44dp',
    ['ซ่อมเสร็จ', 'รออะไหล่', 'รอตรวจเช็ค', 'กำลังซ่อม'].every((t) => banner.includes(t))
    && banner.includes('activeJob?.customerName') && banner.includes('activeJob?.licensePlate')
    && countIn(banner, 'onClick={onOpenHandsFree}') === 1
    && /min-h-\[44px\] w-11 sm:w-auto[\s\S]{0,300}?title="โหมดมือเลอะ/.test(banner));
  check('O8 ป้ายอยู่เหนือเนื้อหาทุกจอเหมือนเดิม (เห็นตลอด ไม่ใช่ของซ่อนในเมนู)',
    layout.indexOf('Active Case Banner') < layout.indexOf('{children}')
    && layout.indexOf('Active Case Banner') > layout.indexOf('</header>'));
  check('O9 แดชบอร์ดไม่ซ้ำ: ไม่มีปุ่มเปิดเคส และถอดปุ่ม "สแกนอะไหล่ด่วน" ออกแล้ว (หัวจอเป็นบ้านเดียวของปุ่มสแกน)',
    !dash.includes('onNewCase') && !dash.includes('<span>สแกนอะไหล่ด่วน</span>')
    && dash.includes('ย้ายไปอยู่ป้าย'));
  check('O10 การ์ดกราฟยอดขายไม่แอบซ้ำปุ่มเปิดบิล (เดิมมี CTA "ออกบิลใบแรก" ซ้อนกับป้ายเคสตอนยังไม่มีบิล)',
    !sales.includes('onClick={onOpenInvoice}'));
  check('O11แถบล่างเหลือ "แถวเดียว" 5 ช่อง และไม่มีแท็บเปิดเคสซ้ำป้าย: ผู้ช่วย AI · หน้าร้าน · โทร AI · คลังอะไหล่ · เมนู',
    (nav.match(/<MobileTab/g) || []).length === 5
    && !nav.includes('label="เปิดเคส"')
    && ['ผู้ช่วย AI', 'หน้าร้าน', 'โทร AI', 'คลังอะไหล่', 'เมนู'].every((t) => nav.includes(`label="${t}"`)));
  check('O12 ปุ่มกลมกลางแถบล่าง = โทร AI (ไม่ซ้ำใครบนมือถือ เพราะปุ่มโทรหัวจอโชว์เฉพาะจอใหญ่)',
    /label="โทร AI" onClick=\{onOpenVoiceCall\} primary/.test(nav)
    && countIn(nav, 'primary') === 1);
  check('O13 แถบลล่างไฮไลต์แท็บที่อยู่จริง (กันช่างกดแล้วไม่รู้ตัวเองอยู่หน้าไหน) ผ่าน activeTab/onNavigate ตัวเดียวกับ App',
    nav.includes('active={activeTab === ') && /onNavigate=\{handleMobileNavigation\}/.test(appO)
    && /activeTab=\{[\s\S]{0,220}?onNavigate=\{handleMobileNavigation\}/.test(appO));
  check('O14 หัวจอไม่ซ้ำกับแถบล่าง: แฮมเบอร์เกอร์และปุ่มโทรหัวจอโชว์เฉพาะ lg (มือถือใช้แถบล่างอย่างเดียว)',
    header.includes('hidden lg:flex p-2 -ml-2') && header.includes('hidden lg:flex items-center gap-1.5 px-3 py-1.5'));
  check('O15 ปุ่มสแกนยังอยู่หัวจอทุกจอ (บ้านเดียว) และแดชบอร์ดเรียกตัวตรวจสภาพได้จากเมนูเท่านั้น',
    header.includes('onClick={() => onOpenPartInspector?.()}') && dash.includes('onOpenPartInspector'));
  check('O16 MobileBottomNav (แถวล่างแถวที่ 2) ถูกลบจริงทั้งไฟล์และ import — ไม่งั้นกลับมาซ้อนเป็น 10 ปุ่มจอเดียวอีก',
    !fs.existsSync('src/components/MobileBottomNav.tsx')
    && !appO.includes('components/MobileBottomNav') && !appO.includes('<MobileBottomNav'));
  check('O17 ทางเข้าเปิดเคสยังครบสาย: App ส่ง onNewCase ให้ GarageLayout และกดแล้วได้เลือกรุ่นรถจริง',
    /onNewCase=\{handleNewCase\}/.test(appO)
    && nc.includes('เลือกรุ่นรถที่กำลังตรวจเช็ค') && nc.includes('COMMON_BIKE_MODELS.map((model)'));
  check('O18 ปุ่มในป้ายเป็น type="button" ทุกปุ่มและแถบสรุปยัง truncate บนจอแคบ',
    (banner.match(/type="button"/g) || []).length >= 4
    && banner.includes('max-w-[120px] sm:max-w-[220px]') && banner.includes('truncate'));
}

// ---------- P. กติกา "หนึ่งการกระทำ = ปุ่มเดียวต่อจอ" ระดับทั้งโปรเจกต์ ----------
// กันของแถมในอนาคต: ใครเพิ่มปุ่มซ้ำการกระทำเดิมโผล่บนจอเดียวกัน เทสต์ชุดนี้ต้องจับได้
{
  const allTsx: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = dir + '/' + e.name;
      if (e.isDirectory()) walk(full);
      else if (e.name.endsWith('.tsx')) allTsx.push(full);
    }
  };
  walk('src');
  const fixedNavs = allTsx.filter((f) => fs.readFileSync(f, 'utf8').includes('fixed bottom-0'));
  check('P1 ทั้งแอปมีแถบล่างแบบ fixed เหลือแถวเดียว (เดิม GarageLayout + MobileBottomNav ซ้อนกัน)',
    fixedNavs.length === 1 && fixedNavs[0].endsWith('src/layouts/GarageLayout.tsx'));
  const layoutP = fs.readFileSync('src/layouts/GarageLayout.tsx', 'utf8');
  const markerP = layoutP.indexOf('aria-label="เมนูหลักบนมือถือ"');
  const navP = layoutP.slice(layoutP.lastIndexOf('<nav', markerP), layoutP.indexOf('</nav>', markerP));
  check('P2 การกระทำของป้ายเคสไม่โผล่ซ้ำในแถบล่าง (เปิดเคส/เปิดบิล/มือเลอะ = ป้ายเท่านั้น)',
    !navP.includes('onNewCase') && !navP.includes('onOpenInvoice') && !navP.includes('onOpenHandsFree'));
  check('P3 กติกาถูกจดเป็นลายลักษณ์อักษรกันคนถัดไปเพิ่มปุ่มซ้ำโดยไม่รู้',
    fs.readFileSync('docs/MOBILE_UX_GUIDELINE.md', 'utf8').includes('หนึ่งการกระทำ = ปุ่มเดียวต่อจอ'));
}

// ===== Q. ภาพอะไหล่ในคลัง (มติลูกพี่ 2026-12-02: ใส่ภาพในเมนูแก้ไข + ปุ่มดูภาพ + การ์ดแสดงภาพ) =====
// หลัก: ภาพต้องย่อเองก่อนเก็บ (localStorage มีเพดาน) · ล้มเหลวต้องบอกตรง ๆ · ปุ่ม ≥48px · ภาพไม่ซิงค์ขึ้นคลาวด์
{
  const IMG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAg';
  const mkItem = (over: Partial<InventoryItem> = {}): InventoryItem => ({
    id: 'inv-1',
    name: 'ผ้าเบรกหน้า Wave 110i',
    partNo: '06455-KVB-901',
    category: 'เบรก',
    stock: 3,
    minThreshold: 2,
    costPrice: 120,
    sellPrice: 200,
    location: 'ชั้น A2',
    ...over,
  });

  // --- Q1 ตรรกะบริสุทธิ์: แปลงค่าที่เก็บไว้เป็น data URL ที่ใช้ได้จริง ---
  check('Q1 ภาพที่เก็บเป็น base64 เปลือยก็แปลงเป็น data URL ได้ · ไม่มีภาพคืนค่าว่าง (ไม่ขึ้น img src พร่อง)',
    partImageDataUrl('/9j/4AAQSkZJRg==') === 'data:image/jpeg;base64,/9j/4AAQSkZJRg=='
    && partImageDataUrl(IMG) === IMG && partImageDataUrl('') === '' && partImageDataUrl(undefined) === ''
    && partImageDataUrl('http://example.com/x.jpg') === '');

  // --- Q2 งบพื้นที่: เกินงบต้องเตือนเป็นคำที่ช่างทำอะไรต่อได้ ---
  check('Q2 นับพื้นที่ภาพจริง + เกินงบต้องเตือนตรง ๆ ว่าต้องลบภาพ (ห้ามปล่อยให้บันทึกพลาดเงียบ)', (() => {
    const items = [mkItem({ imageDataUrl: IMG }), mkItem({ id: 'inv-2', imageDataUrl: '' })];
    const ok = inventoryStorageReport(items);
    const tight = inventoryStorageReport(items, 10);
    return ok.withImage === 1 && ok.items === 2 && ok.overBudget === false && ok.warning === ''
      && estimateInventoryImageChars(items) === IMG.length
      && tight.overBudget === true && tight.warning.includes('ลบภาพบางรายการ') && tight.warning.includes('MB');
  })());
  check('Q3 เพดานที่ตั้งไว้สมเหตุสมผล: ย่อเหลือไม่เกิน 640px · ~150KB/รูป · งบรวม 4MB (ใต้เพดานจริง ~5MB)',
    PART_IMAGE_MAX_DIM === 640 && PART_IMAGE_MAX_BASE64_CHARS === 200_000
    && Math.round((PART_IMAGE_MAX_BASE64_CHARS * 0.75) / 1024) >= 140
    && INVENTORY_STORAGE_BUDGET_CHARS === 4_000_000);

  // --- Q4 แยกภาพออกก่อนขึ้นคลาวด์/เข้า snapshot โดยไม่ทำข้อมูลอื่นหาย ---
  check('Q4 stripImagesForSync ตัดเฉพาะภาพ (ฟิลด์อื่นครบ) นับจำนวนที่ถูกตัด และไม่แก้ array ต้นฉบับ', (() => {
    const src = [mkItem({ imageDataUrl: IMG }), mkItem({ id: 'inv-2' })];
    const { items, stripped } = stripImagesForSync(src);
    return stripped === 1 && items.length === 2
      && (items[0] as any).imageDataUrl === undefined && items[0].name === 'ผ้าเบรกหน้า Wave 110i'
      && items[0].partNo === '06455-KVB-901' && items[0].sellPrice === 200
      && src[0].imageDataUrl === IMG;
  })());

  // --- Q5 ย่อรูปไม่สำเร็จต้องบอกเหตุผล (Node ไม่มี createImageBitmap = จำลองเครื่องที่ไม่สนับสนุน) ---
  const noFile = await compressPartImage(null);
  const notImage = await compressPartImage({ type: 'application/pdf' } as unknown as File);
  const unsupported = await compressPartImage({ type: 'image/jpeg', arrayBuffer: async () => new ArrayBuffer(8) } as unknown as File);
  check('Q5 ใส่ภาพไม่สำเร็จทุกทางต้องมีเหตุผลภาษาไทย และห้ามคืน data URL เสียให้เก็บลงคลัง',
    !!noFile.error && noFile.error.includes('ยังไม่ได้เลือกรูป') && !noFile.dataUrl
    && !!notImage.error && notImage.error.includes('ไม่ใช่รูปภาพ') && !notImage.dataUrl
    && !!unsupported.error && unsupported.error.includes('ย่อรูปไม่ได้') && !unsupported.dataUrl);

  // --- Q6/Q7 ฟิลด์ใส่ภาพในเมนูแก้ไข: เรนเดอร์จริงด้วย react-dom/server ---
  const fieldWith = renderToStaticMarkup(
    React.createElement(PartImageField, { value: IMG, itemName: 'ผ้าเบรกหน้า', partNo: '06455-KVB-901', onChange: () => {} })
  );
  const fieldEmpty = renderToStaticMarkup(
    React.createElement(PartImageField, { value: '', itemName: 'โซ่ราวลิ้น', onChange: () => {} })
  );
  check('Q6 ฟิลด์ภาพ (มีภาพแล้ว): แสดงตัวอย่าง + ปุ่มดูภาพ/เปลี่ยนภาพ/ลบภาพ + input รับเฉพาะรูป + ปุ่มสูง ≥48px',
    fieldWith.includes('<img') && fieldWith.includes(IMG.slice(0, 40)) && fieldWith.includes('ดูภาพ')
    && fieldWith.includes('เปลี่ยนภาพ') && fieldWith.includes('ลบภาพ')
    && fieldWith.includes('type="file"') && fieldWith.includes('accept="image/*"')
    && fieldWith.includes('min-h-[48px]') && fieldWith.includes('ไม่ขึ้นคลาวด์'));
  check('Q7 ฟิลด์ภาพ (ยังไม่มีภาพ): ชวนถ่าย/เลือกรูป และไม่โชว์ปุ่มลบภาพลอย ๆ ให้งง',
    fieldEmpty.includes('ถ่ายภาพ / เลือกรูป') && !fieldEmpty.includes('ลบภาพ') && fieldEmpty.includes('<img') === false);

  // --- Q8/Q9 กล่องดูภาพขยาย ---
  const viewerHtml = renderToStaticMarkup(
    React.createElement(PartImageViewer, { image: IMG, title: 'ผ้าเบรกหน้า Wave 110i', subtitle: 'รหัสพาร์ท: 06455-KVB-901', onClose: () => {} })
  );
  const viewerEmpty = renderToStaticMarkup(React.createElement(PartImageViewer, { image: '', onClose: () => {} }));
  check('Q8 กล่องดูภาพ: มีรูปขยาย + ชื่อ/รหัสกำกับ + ปุ่มปิด ≥48px + เป็น dialog ที่อ่านด้วยเครื่องอ่านหน้าจอได้',
    viewerHtml.includes('<img') && viewerHtml.includes('ผ้าเบรกหน้า Wave 110i') && viewerHtml.includes('06455-KVB-901')
    && viewerHtml.includes('role="dialog"') && viewerHtml.includes('aria-modal="true"')
    && viewerHtml.includes('min-h-[48px]') && viewerHtml.includes('ปิด'));
  check('Q9 ไม่มีภาพ = ไม่เรนเดอร์กล่องว่างให้ช่างงง', viewerEmpty === '');

  // --- Q10 การ์ดในหน้าคลังอะไหล่: มีภาพ→ดูภาพ · ไม่มีภาพ→เพิ่มภาพ ---
  const modalHtml = renderToStaticMarkup(
    React.createElement(InventoryTrackerModal, {
      isOpen: true,
      onClose: () => {},
      items: [mkItem({ imageDataUrl: IMG }), mkItem({ id: 'inv-2', name: 'โซ่ราวลิ้น', partNo: 'PN-2', imageDataUrl: '' })],
      onUpdateStock: () => {},
      onUpdateItem: () => {},
      onAddItem: () => {},
      onSyncInventory: () => {},
      onOpenCloudSync: () => {},
      cloudSyncConnected: true,
      isOnline: true,
      lastSyncAt: '2026-11-12T00:00:00.000Z',
      demandReport: EMPTY_INVENTORY_DEMAND_REPORT,
      inventoryBotSettings: DEFAULT_INVENTORY_BOT_SETTINGS,
      inventoryBotLastRunAt: null,
      onUpdateInventoryBotSettings: () => {},
      onRunInventoryBot: () => {},
      onSendToChat: () => {},
      onDeleteItem: () => {},
    })
  );
  const inventorySource = fs.readFileSync('src/components/InventoryTrackerModal.tsx', 'utf8');
  check('Q10b Inventory: ช่องค้นหารองรับรุ่นรถและมีฟอร์มบันทึก fitment',
    modalHtml.includes('หรือรุ่นรถ') && inventorySource.includes('รุ่นรถที่ยืนยันว่าใช้ร่วมกันได้'));
  check('Q10a Inventory: มีตัวกรองกลุ่มอะไหล่และตัวเลขสรุปของใกล้หมด/หมด',
    modalHtml.includes('ของสิ้นเปลือง') && modalHtml.includes('อะไหล่สึกหรอ')
    && modalHtml.includes('ถึงจุดสั่งซื้อ') && modalHtml.includes('สินค้าหมด')
    && modalHtml.includes('กรองประเภทอะไหล่'));
  check('Q10f Inventory bot: advanced controls are tucked away, status is clear, and recommendations are concise',
    modalHtml.includes('วิเคราะห์สต็อก') && modalHtml.includes('วิเคราะห์ตอนนี้')
    && modalHtml.includes('ยอดย้อนหลัง') && modalHtml.includes('เป้าสต็อก')
    && inventorySource.includes('ตรวจตามรอบเมื่อเปิดแอป')
    && modalHtml.includes('การตรวจตามรอบปิดอยู่ · กดเพื่อวิเคราะห์ได้ทันที')
    && modalHtml.includes('ปรับเงื่อนไข')
    && modalHtml.includes('วิธีคำนวณและข้อจำกัด')
    && inventorySource.includes('slice(0, 3).map(renderDemandRecommendation)')
    && inventorySource.includes('slice(3).map(renderDemandRecommendation)')
    && !/<details[^>]*open/.test(modalHtml)
    && modalHtml.includes('ใช้สูตรคำนวณที่ตรวจสอบได้ ไม่ใช้ AI สร้างคำตอบ')
    && modalHtml.includes('ไม่ปรับสต็อกหรือสร้างใบสั่งซื้ออัตโนมัติ')
    && modalHtml.includes('aria-label="วิเคราะห์สต็อกจากยอดตัดจริงตอนนี้"')
    && !modalHtml.includes('ตรวจยอดตัดจริง'));
  const partsLibrarySource = fs.readFileSync('src/components/PartsVisualLibrary.tsx', 'utf8');
  check('Q10c OEM library: RCMB mascot appears in the contextual header and both AI response panels',
    partsLibrarySource.includes('ถาม RCMB') &&
    (partsLibrarySource.match(/alt="RCMB ผู้ช่วย AI"/g) || []).length >= 2 &&
    partsLibrarySource.includes('RCMB_MASCOT_AVATAR'));
  check('Q10d OEM library: mobile dialog uses the full dynamic viewport without outer padding',
    partsLibrarySource.includes('p-0 sm:p-4') &&
    partsLibrarySource.includes('h-[100dvh] max-h-[100dvh] sm:h-auto'));
  check('Q10e Inventory: stock actions have clear labels and advanced controls use 44px touch targets',
    modalHtml.includes('aria-label="วิเคราะห์สต็อกจากยอดตัดจริงตอนนี้"') &&
    inventorySource.includes('min-h-11') &&
    (inventorySource.match(/min-h-11/g) || []).length >= 4);

  check('Q10 การ์ดอะไหล่: ชิ้นที่มีภาพโชว์ภาพ+ปุ่ม "ดูภาพ" · ชิ้นที่ไม่มีภาพมีปุ่ม "เพิ่มภาพ" ในการ์ดเลย',
    modalHtml.includes('<img') && modalHtml.includes('ดูภาพ') && modalHtml.includes('เพิ่มภาพ')
    && modalHtml.includes('ผ้าเบรกหน้า Wave 110i') && modalHtml.includes('โซ่ราวลิ้น'));
  check('Q10f คลังอะไหล่เชื่อม PR Cloud Sync พร้อมสถานะ/เวลาซิงค์ โดยไม่ผูกกับ D1 outbox',
    modalHtml.includes('ซิงค์คลังตอนนี้') && modalHtml.includes('ซิงค์ล่าสุด')
    && modalHtml.includes('ถึงจุดสั่งซื้อ') && modalHtml.includes('สินค้าหมด')
    && modalHtml.includes('กรองประเภทอะไหล่') && modalHtml.includes('ทุนยังไม่ยืนยัน')
    && inventorySource.includes('onSyncInventory') && !inventorySource.includes('inventoryOutbox'));
  check('Q10g คลังบนมือถือ: แถบหัว/ค้นหาคงที่ ส่วนฟอร์ม-บอท-รายการอยู่ในสกรอลล์เดียวและเว้น safe-area ด้านล่าง',
    inventorySource.includes('flex-1 min-h-0 overflow-y-auto overscroll-contain custom-scrollbar')
    && inventorySource.includes('pb-[calc(1rem+env(safe-area-inset-bottom))]')
    && inventorySource.includes('h-[100dvh] max-h-[100dvh] sm:h-auto')
    && modalHtml.includes('overscroll-contain')
    && !inventorySource.includes('flex-1 overflow-y-auto custom-scrollbar p-4 space-y-2.5'));

  const batchInventoryCardHtml = renderToStaticMarkup(React.createElement(GarageActionCard, {
    action: {
      id: 'inventory-batch-preview', type: 'update_stock', title: 'ปรับคลัง 2 รายการ', status: 'pending_confirmation', timestamp: '10:30',
      data: { operations: [
        { partName: '06455-KVB-901', stockMode: 'deduct', quantity: 2, unit: 'ชุด', category: 'มอเตอร์ไซค์ · เบรก', sellPrice: 95, servicePrice: 140 },
        { partName: 'ยางนอกจักรยาน (เส้น)', stockMode: 'add', quantity: 3, unit: 'เส้น', createIfMissing: true, category: 'จักรยาน · ยางนอก', sellPrice: 200 },
      ] },
    },
    inventoryItems: [mkItem({ servicePrice: 145 })],
  }));
  check('Q10h การ์ดปรับคลัง: แสดงทุก operation, สินค้าที่จับคู่/รายการใหม่, ค่าก่อน→หลัง หมวดและราคาก่อนยืนยัน',
    batchInventoryCardHtml.includes('รายการที่จะตรวจและปรับ (2)')
    && batchInventoryCardHtml.includes('06455-KVB-901')
    && batchInventoryCardHtml.includes('3 → 1')
    && batchInventoryCardHtml.includes('มอเตอร์ไซค์ · เบรก')
    && batchInventoryCardHtml.includes('฿200 → ฿95')
    && batchInventoryCardHtml.includes('฿145 → ฿140')
    && batchInventoryCardHtml.includes('สร้างรายการใหม่')
    && batchInventoryCardHtml.includes('ยังไม่เปลี่ยนข้อมูลจนกว่าจะกดยืนยัน'));
  check('Q10i หลังยืนยันผ่านการ์ดเร็ว/แถวมาสคอต: การ์ดตาม action.status, กันยืนยันซ้ำ และคงตัวอย่างก่อน→หลังเดิมไม่คำนวณเพิ่มรอบสอง',
    card.includes("action.status === 'executed'\n    ? 'confirmed'")
    && card.includes('decisionRef.current !== \'pending\'')
    && card.includes('lastPendingInventoryPreviewRef.current = currentInventoryPreview')
    && card.includes("action.status === 'executed' ? lastPendingInventoryPreviewRef.current"));

  // --- Q11-Q13 การต่อสายจริงในไฟล์ (กันคนถอดออกเงียบ ๆ) ---
  const invSrc = fs.readFileSync('src/components/InventoryTrackerModal.tsx', 'utf8');
  check('Q11 ฟิลด์ภาพอยู่ใน "เมนูแก้ไขของแต่ละชิ้น" และในฟอร์มเพิ่มอะไหล่ใหม่ + บันทึกค่าลง item จริง',
    (invSrc.match(/<PartImageField/g) || []).length === 2
    && invSrc.includes('imageDataUrl: editForm.imageDataUrl') && invSrc.includes('imageDataUrl: newImage || undefined')
    && invSrc.includes('<PartImageViewer') && invSrc.includes('inventoryStorageReport(items)')
    && invSrc.includes('storageReport.overBudget') && invSrc.includes('storageReport.warning'));
  const syncSrc = fs.readFileSync('src/lib/syncManager.ts', 'utf8');
  check('Q12 ภาพไม่เข้า snapshot/ไม่ขึ้นคลาวด์ และตอน merge ภาพในเครื่องต้องไม่หาย',
    (syncSrc.match(/withoutPartImages\(/g) || []).length === 1
    && syncSrc.includes('stripImagesForSync(payload.inventoryItems)')
    && syncSrc.includes('mergeCloudInventory(')
    && syncSrc.includes('normalizeCloudInventoryItem(item, now)')
    && fs.readFileSync('src/lib/inventorySync.ts', 'utf8').includes('const localImage = localImageById.get(id)')
    && syncSrc.includes('partEdits: payload.partEdits || {}')
    && !syncSrc.includes('...withoutPartImages(payload)'));
  check('Q13 ฟิลด์ภาพถูกประกาศใน type ของคลังอะไหล่จริง (ไม่ใช่ยัด field นอกแบบ)',
    fs.readFileSync('src/types/index.ts', 'utf8').includes('imageDataUrl?: string;')
    && fs.readFileSync('docs/MOBILE_UX_GUIDELINE.md', 'utf8').includes('ภาพอะไหล่ในคลัง'));
}

// Inventory taxonomy is derived from existing labels and does not change persisted item data.
{
  check('INV-TAX1 น้ำมันเครื่องและกรองเป็นของสิ้นเปลือง',
    classifyInventoryCategory({ name: 'น้ำมันเครื่อง 10W-40', category: 'น้ำมัน' }) === 'consumables'
    && classifyInventoryCategory({ name: 'ไส้กรองอากาศ', category: 'อะไหล่ทั่วไป' }) === 'consumables');
  check('INV-TAX2 โซ่สเตอร์ ผ้าเบรก และยางเป็นอะไหล่สึกหรอ',
    classifyInventoryCategory({ name: 'ชุดโซ่สเตอร์', category: 'ส่งกำลัง' }) === 'wear'
    && classifyInventoryCategory({ name: 'ผ้าเบรกหน้า', category: 'เบรก' }) === 'wear'
    && classifyInventoryCategory({ name: 'ยางใน', category: 'ล้อ' }) === 'wear');
  check('INV-TAX3 ลูกสูบและเพลาข้อเหวี่ยงเป็นชิ้นส่วนหลัก',
    classifyInventoryCategory({ name: 'ลูกสูบ Wave 125', category: 'เครื่องยนต์' }) === 'hard-parts'
    && classifyInventoryCategory({ name: 'เพลาข้อเหวี่ยง', category: 'เครื่องยนต์' }) === 'hard-parts');
  check('INV-TAX4 อะไหล่ที่จำแนกไม่ได้อยู่กลุ่มอื่น ๆ',
    classifyInventoryCategory({ name: 'อะไหล่พิเศษ', category: 'ทั่วไป' }) === 'other');
}

// Vehicle fitment is searched only from technician-confirmed metadata.
{
  const models = normalizeCompatibleModels('Wave 110i, Wave 125i; Click 160');
  check('INV-FIT1 fitment labels are normalized and deduplicated',
    models.length === 3 && normalizeCompatibleModels(['Wave 110i', 'wave 110I']).length === 1);
  check('INV-FIT2 search matches a confirmed compatible model',
    matchesInventoryModel({ compatibleModels: models }, 'wave 125i'));
  check('INV-FIT3 search never infers model fitment from an empty metadata field',
    !matchesInventoryModel({ compatibleModels: [] }, 'Wave 110i'));
  check('INV-FIT4 blank model query keeps all inventory visible',
    matchesInventoryModel({ compatibleModels: [] }, ''));
}

// ─── หมวด R: การ์ดและหัวโมดัลบนจอแคบ — ล็อกจากรีวิวจอจริง (X10Think 2026-11-29) ───
// ปัญหารูปธรรมที่พบบนจอ 360px: หัวโมดัลถูกบีบจนชื่อหัก 3-4 บรรทัด, pill หักกลางคำ,
// แถวแท็บสูงไม่เท่ากัน, chip งานที่ทำกลายเป็นย่อหน้า, สรุปวินิจฉัยซ้ำหัวเรื่อง, มาสคอตลอยทับฟอร์ม
{
  const qim = fs.readFileSync('src/components/QuickInvoiceModal.tsx', 'utf8');
  const pvl = fs.readFileSync('src/components/PartsVisualLibrary.tsx', 'utf8');
  const mo = fs.readFileSync('src/components/mascot/MascotOverlay.tsx', 'utf8');
  const ficheCss = fs.readFileSync('src/index.css', 'utf8');
  const ficheViewer = fs.readFileSync('src/components/parts/DiagramZoomViewer.tsx', 'utf8');

  check('R1 ป้ายสถานะหัวโมดัลบิลต้อง nowrap ทั้งเม็ด + แถวหัวข้อ wrap ได้ (กันpillหักกลางคำเป็น "โซเชีย ล")',
    qim.includes('whitespace-nowrap text-[10px] font-bold px-2 py-0.5 rounded-full border')
    && qim.includes('flex flex-wrap items-center gap-x-2 gap-y-1'));
  check('R2 จอแคบปุ่มสลับแท็บบิลเหลือไอคอน (ป้ายข้อความ hidden sm:inline ทั้งสองแท็บ)',
    qim.includes('<span className="hidden sm:inline">รายการบิล</span>')
    && qim.includes('<span className="hidden sm:inline">ตัวอย่างภาพสลิป</span>'));
  check('R3 chip งานที่ทำต้อง clamp 60 ตัวอักษรตอนแสดง + เก็บข้อความเต็มใน title (กันแชทดิบกลายเป็น pill ยักษ์)',
    qim.includes('w.length > 60 ? `${w.slice(0, 60).trimEnd()}…` : w') && qim.includes('title={w}'));
  check('R4 หัวคลังผัง: ปุ่ม Push/Pull ไม่กินพื้นที่มือถือและยังมี aria-label; เครื่องมือเปิดจากแผงพับเก็บ',
    pvl.includes('hidden md:inline-flex') &&
    pvl.includes('aria-label="Push ข้อมูลขึ้น Cloud"')
    && pvl.includes('aria-label="Pull ข้อมูลจาก Cloud"')
    && pvl.includes('id="oem-mobile-tools"')
    && pvl.includes('aria-controls="oem-mobile-tools"'));
  check('R5 แถวแท็บคลังผังมีป้ายสั้นครบ 3 แท็บและเลื่อนได้บนจอแคบ',
    pvl.includes('<span>ผัง OEM</span>')
    && pvl.includes('<span>บันทึกภาพ</span>')
    && pvl.includes('<span>ราคา BigGo</span>')
    && pvl.includes('flex-nowrap overflow-x-auto'));

  // R6: สรุปวินิจฉัยจากแชท — ห้ามซ้ำหัวเรื่อง และห้ามขึ้นต้นด้วยเลขข้อหลุดบริบท
  const jobLite = { bikeModel: 'EV 350W', status: 'repairing', customerName: 'คุณหนิง', partsUsed: [], laborItems: [] };
  const dupSum = generateRepairSummary(jobLite as never, [
    { role: 'assistant', content: 'สรุปงาน\n2. สาเหตุที่น่าจะเป็นและความเร่งด่วน: คอยล์ไหม้จากไฟเกิน (ความเร่งด่วน: สูงมาก)\n2. สาเหตุที่น่าจะเป็นและความเร่งด่วน: คอยล์ไหม้จากไฟเกินซ้ำ' },
  ] as never);
  const twoSum = generateRepairSummary(jobLite as never, [
    { role: 'assistant', content: 'วินิจฉัย: จุดช็อตสายเฟส\n3) สาเหตุที่เป็นไปได้: ฮอลล์เซนเซอร์เสื่อม' },
  ] as never);
  check('R6 คำวินิจฉัยจากแชท: ตัดเลขข้อหน้าบรรทัด + ห้ามซ้ำหัวเรื่องเดิม แต่ยังมีข้อมูลต่างประเด็นครบ',
    !/^\d+[.)]/.test(dupSum.diagnosis)
    && (dupSum.diagnosis.match(/สาเหตุที่น่าจะเป็นและความเร่งด่วน/g) || []).length === 1
    && !dupSum.diagnosis.includes(' / ')
    && twoSum.diagnosis.startsWith('วินิจฉัย:')
    && twoSum.diagnosis.includes(' / ')
    && twoSum.diagnosis.includes('ฮอลล์เซนเซอร์เสื่อม'));

  check('R7 มาสคอตต้องซ่อนตัวเองขณะโมดัลเต็มจอ/lightbox เปิด (กันตัวลอยทับฟอร์มบน WebView เก่า)',
    mo.includes('VEIL_SELECTOR') && mo.includes('if (veiled) return null;')
    && mo.includes('div.fixed.inset-0:not([data-mascot-may-show="true"])') && mo.includes('MutationObserver'));
  check('R8 เปิดแผง Cloud/กล้องบนมือถือแล้วซ่อนมาสคอตที่เคยบังปุ่ม (ปิดแผงแล้วกลับมาได้)',
    pvl.includes("data-mascot-may-show={showMobileTools ? 'false' : 'true'}")
    && pvl.includes('id="oem-mobile-tools"'));
  check('R9 เปิดผังจากรายการที่เลื่อนอยู่แล้วต้องเริ่มหน้า viewer จากด้านบน ไม่ค้าง offset เดิม',
    pvl.includes('scroller.scrollTop = 0;') && pvl.includes('scroller.scrollLeft = 0;')
    && pvl.includes('useLayoutEffect(() => {'));
  check('R10 ผัง OEM บนมือถือถูกจำกัดให้เต็มความกว้างคอลัมน์และตัด overflow แนวนอน',
    pvl.includes('fiche-tab-scroll flex-1 w-full min-w-0 max-w-full')
    && ficheCss.includes('.fiche-tab-scroll') && ficheCss.includes('.fiche-viewer-panel > * { width: 100%'));
  check('R11 ตัวดูผังต้อง mount รูปก่อนมี fit เพื่ออ่าน natural dimensions และแสดง retry เมื่อโหลดล้มเหลว',
    ficheViewer.includes('Always mount the image') && ficheViewer.includes('onError={() =>')
    && ficheViewer.includes('ลองโหลดภาพอีกครั้ง'));
}

// ─── หมวด S: ช่องทางรับเงิน TrueMoney (QR ประทับบนสลิป + ปุ่มพับได้ + ตั้งค่าลิงก์) ───
{
  const TM = DEFAULT_PAYMENT_URL;
  check('S1 ค่าเริ่มต้นร้าน = ลิงก์ TrueMoney ของลูกพี่ + เปิดประทับ QR บนสลิป (อ่านได้ในเครื่องที่ไม่มี localStorage)',
    loadPaymentSettings().url === TM && loadPaymentSettings().showOnSlip === true);

  const bare = normalizePaymentUrl('profile.truemoney.com/QP1RQYTO');
  const empty = normalizePaymentUrl('   ');
  const junk = normalizePaymentUrl('ไม่ใช่ลิงก์::งง');
  check('S2 ตรวจลิงก์: เติม https ให้เอง / ว่างหรือเพี้ยนต้องปฏิเสธพร้อมเหตุผลภาษาไทย (ห้ามล้มเหลวเงียบ)',
    bare.ok === true && bare.url === TM
    && empty.ok === false && empty.reason.includes('ลิงก์ยังว่างอยู่')
    && junk.ok === false && junk.reason.length > 0);

  check('S3 ป้ายสั้นใต้ QR ตัด https:// และ slash ท้าย ให้จอเล็กอ่านง่าย',
    paymentShortLabel(TM) === 'profile.truemoney.com/QP1RQYTO'
    && paymentShortLabel('https://www.example.com/') === 'example.com');

  const svg = paymentQrSvg(TM, 96);
  const tiny = paymentQrSvg(TM, 10);
  check('S4 QR สร้างออฟไลน์เป็น SVG พื้นขาวโมดูลดำ + quiet zone 4 โมดูล + ห้ามเล็กกว่า 48px',
    svg.startsWith('<svg') && svg.includes('fill="#ffffff"') && svg.includes('fill="#111111"')
    && svg.includes('shape-rendering="crispEdges"')
    && /viewBox="0 0 37 37"/.test(svg)
    && tiny.includes('width="48"'));

  const slipHtml = renderToStaticMarkup(React.createElement(CustomerInvoiceSlip, {
    customerName: 'คุณหนิง', bikeModel: 'EV 350W', items: [], totalPrice: 900, balanceDue: 900, paymentUrl: TM,
  }));
  const slipNoPay = renderToStaticMarkup(React.createElement(CustomerInvoiceSlip, {
    customerName: 'คุณหนิง', bikeModel: 'EV 350W', items: [], totalPrice: 900,
  }));
  check('S5 สลิปมี paymentUrl → ตราประทับ QR + ยอดคงเหลือ / ไม่มี → ไม่_render_แถวจ่ายเงิน',
    slipHtml.includes('สแกนจ่ายผ่าน TrueMoney Wallet')
    && slipHtml.includes('profile.truemoney.com/QP1RQYTO')
    && slipHtml.includes('<svg')
    && slipHtml.includes('ยอดคงเหลือ')
    && !slipNoPay.includes('สแกนจ่ายผ่าน TrueMoney Wallet'));

  // localStorage จำลองใน node — เทสต์เซฟ/โหลด/พื้นที่เต็ม
  const store = new Map<string, string>();
  let boom = false;
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => { if (boom) throw new Error('QuotaExceeded'); store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
  };
  const saved = savePaymentSettings({ url: 'profile.truemoney.com/ABC123', showOnSlip: false });
  const reloaded = loadPaymentSettings();
  boom = true;
  const quota = savePaymentSettings({ url: TM, showOnSlip: true });
  boom = false;
  check('S6 เซฟ/โหลดวนกลับได้ + ลิงก์เปลือยถูกแต่งเป็น https + พื้นที่เต็มต้องบอกเหตุผลภาษาไทย',
    saved.ok === true
    && reloaded.url === 'https://profile.truemoney.com/ABC123' && reloaded.showOnSlip === false
    && quota.ok === false && quota.reason.includes('พื้นที่เก็บข้อมูล'));

  const qim = fs.readFileSync('src/components/QuickInvoiceModal.tsx', 'utf8');
  check('S7 โมดัลบิล: ปุ่มพับได้ TrueMoney + สวิตช์ QR บนสลิป + แผง QR/คัดลอก/เปิดลิงก์ (ปุ่มใหม่สูง ≥48px) + ส่ง paymentUrl เข้าสลิปทั้ง 2 จุด',
    qim.includes('รับเงิน TrueMoney') && qim.includes('QR บนสลิป')
    && qim.includes('คัดลอกลิงก์') && qim.includes('เปิดหน้ารับเงิน')
    && (qim.match(/paymentUrl=\{paymentSettings\.showOnSlip \? paymentSettings\.url : undefined\}/g) || []).length === 2
    && (qim.match(/min-h-\[48px\]/g) || []).length >= 4);

  const set = fs.readFileSync('src/components/SettingsModal.tsx', 'utf8');
  check('S8 หน้าตั้งค่า → ร้านและระบบ: การ์ดช่องทางรับเงิน แก้ลิงก์ได้ + ตัวอย่าง QR + สวิตช์ประทับสลิป',
    set.includes('ช่องทางรับเงิน (TrueMoney)') && set.includes('บันทึกลิงก์')
    && set.includes('ประทับ QR ลงภาพสลิปที่ส่งลูกค้า') && set.includes('resolvePaymentQr'));

  check('S9 เอกสารล็อกกติกาช่องทางรับเงิน (ไม่ปล่อยหลุดมือ)',
    fs.readFileSync('docs/MOBILE_UX_GUIDELINE.md', 'utf8').includes('ช่องทางรับเงิน TrueMoney'));
}

// ─── หมวด T: Thai QR พร้อมเพย์ฝังยอด (มาตรฐาน EMV/Thai Payment Standards) ───
{
  const walkTags = (p: string): Array<[string, string]> => {
    const out: Array<[string, string]> = [];
    let i = 0;
    while (i < p.length) {
      const tag = p.slice(i, i + 2);
      const len = parseInt(p.slice(i + 4 - 2, i + 4), 10);
      const val = p.slice(i + 4, i + 4 + len);
      if (val.length !== len) throw new Error(`TLV เพี้ยนที่ tag ${tag}`);
      out.push([tag, val]);
      i += 4 + len;
    }
    if (i !== p.length) throw new Error('มีเศษท้าย payload');
    return out;
  };

  const phone1 = normalizePromptPayInput('082-213-4904');
  const phone2 = normalizePromptPayInput('0822134904');
  const badPhone = normalizePromptPayInput('12345');
  check('T1 พร้อมเพย์เบอร์โทร: ทนขีด/ช่องว่าง → รูปแบบกลาง 66+9 หลัก · เลขแปลกปฏิเสธพร้อมเหตุผลไทย',
    phone1.ok === true && phone1.info.kind === 'phone' && phone1.info.value === '66822134904' && phone1.display === '082-213-4904'
    && phone2.ok === true && phone2.info.value === '66822134904'
    && badPhone.ok === false && badPhone.reason.includes('รองรับเบอร์มือถือ'));

  const base12 = '123456789012';
  const cd = thaiIdCheckDigit(base12);
  const goodId = normalizePromptPayInput(base12 + String(cd));
  const badId = normalizePromptPayInput(base12 + String((cd + 1) % 10));
  check('T2 เลขบัตร 13 หลักต้องผ่านเช็คซัม mod-11 (กัน QR ไปเข้าบัญชีคนอื่นตอนพิมพ์ผิด)',
    goodId.ok === true && goodId.info.kind === 'citizen' && goodId.info.value === base12 + String(cd)
    && badId.ok === false && badId.reason.includes('เช็คซัม'));

  const dyn = buildThaiQrPayload({ kind: 'phone', value: '66822134904' }, 900);
  const dynTags = walkTags(dyn);
  const has = (t: string) => dynTags.some(([tag]) => tag === t);
  check('T3 payload Thai QR ฝังยอด: TLV เดินครบจบพอดี + tag ครตามสเปก + CRC16 ตรง',
    dyn.startsWith('000201')
    && dynTags.some(([t, v]) => t === '01' && v === '12')
    && dyn.includes('0010A000000677011166822134904')
    && dynTags.some(([t, v]) => t === '54' && v === '900.00')
    && dynTags.some(([t, v]) => t === '53' && v === '764')
    && dynTags.some(([t, v]) => t === '58' && v === 'TH')
    && has('52') && has('59') && has('60')
    && dyn.slice(-4) === crc16ccitt(dyn.slice(0, -4)));

  const stat = buildThaiQrPayload({ kind: 'citizen', value: base12 + String(cd) });
  const statTags = walkTags(stat);
  check('T4 ไม่มียอด → static (01=11) และต้องไม่มี tag 54 (ให้ลูกค้าพิมพ์ยอดเอง)',
    statTags.some(([t, v]) => t === '01' && v === '11')
    && !statTags.some(([t]) => t === '54')
    && stat.slice(-4) === crc16ccitt(stat.slice(0, -4)));

  const withPp = resolvePaymentQr({ url: DEFAULT_PAYMENT_URL, promptPay: { kind: 'phone', value: '66822134904' } }, 900, 96);
  const noPp = resolvePaymentQr({ url: DEFAULT_PAYMENT_URL, promptPay: null }, 900, 96);
  check('T5 เลือกช่อง QR ถูก: มีพร้อมเพย์ → Thai QR ฝังยอด+ป้าย ฿ · ไม่มี → QR ทรูมันนี่เดิม',
    withPp.channel === 'promptpay' && withPp.caption.includes('พร้อมเพย์') && withPp.caption.includes('฿900')
    && noPp.channel === 'truemoney' && noPp.caption === 'TrueMoney Wallet');

  const slipPp = renderToStaticMarkup(React.createElement(CustomerInvoiceSlip, {
    customerName: 'คุณหนิง', bikeModel: 'EV 350W', items: [], totalPrice: 900, balanceDue: 900,
    paymentUrl: DEFAULT_PAYMENT_URL, promptPay: { kind: 'phone', value: '66822134904' },
  }));
  check('T6 สลิปตั้งพร้อมเพย์ → ตราประทับเปลี่ยนเป็นพร้อมเพย์+ยอดฝัง (ไม่เหลือป้ายทรูมันนี่)',
    slipPp.includes('สแกนจ่ายผ่านพร้อมเพย์') && slipPp.includes('ฝังยอด ฿900')
    && !slipPp.includes('สแกนจ่ายผ่าน TrueMoney Wallet'));

  const set = fs.readFileSync('src/components/SettingsModal.tsx', 'utf8');
  check('T7 ตั้งค่า: ช่องเลขพร้อมเพย์ + บันทึก/ลบ + สถานะเลขที่ใช้ (ปุ่ม ≥48px)',
    set.includes('บันทึกเลขพร้อมเพย์') && set.includes('ลบเลข')
    && set.includes('normalizePromptPayInput') && set.includes('เลขพร้อมเพย์ (ไม่บังคับ)'));

  const qim = fs.readFileSync('src/components/QuickInvoiceModal.tsx', 'utf8');
  check('T8 โมดัลบิล: ส่ง promptPay เข้าสลิปทั้ง 2 จุด + แผงรับเงินใช้ resolvePaymentQr',
    (qim.match(/promptPay=\{paymentSettings\.promptPay\}/g) || []).length === 2
    && qim.includes('resolvePaymentQr') && qim.includes('payQrView.svg'));

  const badSave = savePaymentSettings({ url: DEFAULT_PAYMENT_URL, showOnSlip: true, promptPay: { kind: 'phone', value: '123' } });
  check('T9 ค่าเริ่มต้นไม่มีเลขพร้อมเพย์ (ไม่ฝังเลขใครในโค้ด) + เซฟเลขเพี้ยนถูกปฏิเสธพร้อมเหตุผลไทย',
    loadPaymentSettings().promptPay === null
    && badSave.ok === false && badSave.reason.includes('พร้อมเพย์'));
}

// ─── หมวด U: ดัชนีค่าแรงอิงรายได้ (มติร้าน: ไม่อิงรายจ่าย/ราคาน้ำมัน) ───
{
  const OFF = { auto: false, overrideWage: null, overrideEffective: null };
  const ON_UP = { auto: true, overrideWage: 19965, overrideEffective: '2027-01-01' };
  check('U1 ตารางเงินเดือนราชการในเครื่อง: ฐาน = ป.ตรีแรกบรรจุ 18,150 บาท/เดือน มีผล 2025-05-01 อ้าง ก.พ. ว 9',
    GOV_SALARY_BASE.monthly === 18150 && GOV_SALARY_BASE.effective === '2025-05-01'
    && GOV_SALARY_BASE.source.includes('ว 9') && GOV_SALARY_TABLE.length >= 1);

  const today = new Date().toISOString().slice(0, 10);
  check('U2 เงินเดือนราชการวันนี้ (ไม่ override) = 18,150 และดัชนี = 1.00 พอดี',
    currentGovSalaryRow(OFF, today).monthly === 18150
    && laborIndexFactor(OFF, today) === 1);

  check('U3 override 19,965 → ดัชนี 1.1 → ค่าแรง 300→330 / 250→275 (ปัดหน่วย 5 บาท)',
    laborIndexFactor(ON_UP, today) === 1.1
    && indexedLaborPrice(300, ON_UP, today) === 330
    && indexedLaborPrice(250, ON_UP, today) === 275);

  check('U4 ปิด auto → ราคาฐานคงเดิมแม้ดัชนีขึ้น (ร้านคุมเองได้เสมอ)',
    indexedLaborPrice(300, OFF, today) === 300
    && indexedLaborPrice(300, { ...ON_UP, auto: false }, today) === 300);

  check('U5 ดัชนี < 1 (เงินเดือนลด) → คงราคาเดิม ห้ามหั่นราคาอัตโนมัติ',
    indexedLaborPrice(300, { auto: true, overrideWage: 17000, overrideEffective: null }, today) === 300);

  check('U6 ตัดเศษทศนิยมเป็นบาทถ้วนห้ามปัดขึ้น: 111 × 1.1 = 122.1 → 122 (และต้องเป็นจำนวนเต็มเสมอ)',
    indexedLaborPrice(111, ON_UP, today) === 122
    && Number.isInteger(indexedLaborPrice(123, ON_UP, today)));

  const vBad1 = validateOverrideSalary(0);
  const vBad2 = validateOverrideSalary(60000);
  const vOk = validateOverrideSalary(19965);
  check('U7 ตรวจเงินเดือน override: ต่ำ/เกินขอบเขตปฏิเสธพร้อมเหตุผลไทย · ค่าสมเหตุสมผลผ่าน',
    vBad1.ok === false && vBad1.reason.length > 0
    && vBad2.ok === false && vBad2.reason.includes('50,000')
    && vOk.ok === true && vOk.value === 19965);

  const abs = fs.readFileSync('src/services/autoBillService.ts', 'utf8');
  const qim2 = fs.readFileSync('src/components/QuickInvoiceModal.tsx', 'utf8');
  const set2 = fs.readFileSync('src/components/SettingsModal.tsx', 'utf8');
  check('U8 wiring: ดัชนีแตะเฉพาะจุดแนะนำราคาใหม่ (autoBill 3 จุด + โมดัลบิล 2 จุด) + การ์ดตั้งค่าครบ',
    (abs.match(/indexedLaborPrice\(entry\.shopPrice\)/g) || []).length === 3
    && (qim2.match(/indexedLaborPrice\((entry|l)\.shopPrice\)/g) || []).length === 2
    && set2.includes('ดัชนีค่าแรง (อิงเงินเดือนราชการ)')
    && set2.includes('บันทึกค่าแรง')
    && fs.readFileSync('docs/MOBILE_UX_GUIDELINE.md', 'utf8').includes('ดัชนีค่าแรงอิงรายได้'));

  const savedLi = saveLaborIndexSettings({ auto: true, overrideWage: 19965, overrideEffective: '2027-01-01' });
  check('U9 เซฟ/โหลดดัชนีวนกลับได้ + บิลเก่าไม่ถูกแตะ (ดัชนีใช้ตอนแนะนำเท่านั้น — ล็อกด้วยคอมเมนต์กติกา)',
    savedLi.ok === true
    && loadLaborIndexSettings().overrideWage === 19965
    && fs.readFileSync('src/lib/laborIndex.ts', 'utf8').includes('บิลเก่าที่บันทึกแล้วห้ามย้อนแก้'));
}

// ─── หมวด V: ลำดับแชทกลับด้าน (ท้ายขึ้นบน · อ่านซ้าย→ขวา ล่าง→บน ตามวิธีอ่านลูกพี่) ───
{
  const msgs = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  const rev = orderMessages(msgs, true);
  const norm = orderMessages(msgs, false);
  check('V1 orderMessages: กลับด้านจริง + โหมดปกติคงเดิม + ห้าม mutate อาร์เรย์เดิม (state แชทต้องนิ่ง)',
    rev.map((m) => m.id).join('') === 'cba'
    && norm.map((m) => m.id).join('') === 'abc'
    && msgs.map((m) => m.id).join('') === 'abc');

  check('V2 ค่าเริ่มต้น = ท้ายขึ้นบน (reversed true) ตามวิธีอ่านที่ลูกพี่บอก',
    loadChatOrderSettings().reversed === true);

  const store2 = new Map<string, string>();
  let boom2 = false;
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => (store2.has(k) ? store2.get(k)! : null),
    setItem: (k: string, v: string) => { if (boom2) throw new Error('QuotaExceeded'); store2.set(k, v); },
    removeItem: (k: string) => { store2.delete(k); },
  };
  const sv1 = saveChatOrderSettings({ reversed: false });
  const ld1 = loadChatOrderSettings();
  boom2 = true;
  const sv2 = saveChatOrderSettings({ reversed: true });
  boom2 = false;
  check('V3 เซฟ/โหลดลำดับวนกลับได้ + พื้นที่เต็มต้องบอกเหตุผลภาษาไทย (ห้ามล้มเหลวเงียบ)',
    sv1.ok === true && ld1.reversed === false
    && sv2.ok === false && sv2.reason.includes('พื้นที่เก็บข้อมูล'));

  const aca = fs.readFileSync('src/components/chat/AIChatAnalyzer.tsx', 'utf8');
  check('V4 แผงแชท: เรียงด้วย orderMessages + ปุ่มกลับลำดับ ≥48px + auto-scroll ไปปลายล่าสุดของลำดับที่เลือก (กลับด้าน=บนสุด)',
    aca.includes('orderMessages(messages, chatOrder.reversed)')
    && aca.includes('{ordered.map((msg, idx) => (')
    && aca.includes('กลับลำดับ') && aca.includes('min-h-[48px]')
    && aca.includes('scrollTo({ top: 0') && aca.includes('ท้ายขึ้นบน (อ่านล่าง→บน)'));

  check('V5 เอกสารล็อกกติกาลำดับแชท (กันเซชันหน้าเผลอกลับไปเรียงปกติเงียบ ๆ)',
    fs.readFileSync('docs/MOBILE_UX_GUIDELINE.md', 'utf8').includes('ลำดับแชทอ่านล่างขึ้นบน'));
}

// ─── หมวด W: พจนานุกรมร้าน "ช่าง = AI" + รหัสไบนารี 12 บิต (แตะ ไม่ต้องพิมพ์) ───
{
  // W1 — สัญญา append-only: เลขไบนารีต้องคงที่ตลอดไป ห้ามเลื่อน (แชทเก่า/โน้ตช่างต้องชี้คำเดิม)
  const audit = auditShopBinary();
  const pinnedOk = SHOP_PINNED_TERMS.every((p) => {
    const t = SHOP_TERMS.find((x) => x.binary === p.binary);
    return !!t && t.th === p.th && t.en === p.en;
  });
  check('W1 รหัสไบนารี 12 บิตถูก audit ผ่าน + คำปักหมุดเลขไม่เลื่อน (append-only)',
    audit.ok === true && audit.ok === true && (audit as { value: { count: number } }).value.count === SHOP_TERMS_COUNT
    && SHOP_TERMS_COUNT === 52 && pinnedOk && SHOP_PINNED_TERMS.length === 12);

  // W2 — ความสมบูรณ์ของตาราง: ไม่มีเลขซ้ำ/id ซ้ำ/คำซ้ำ และทุกคำต้องมีครบ 4 ช่อง
  const bins = new Set(SHOP_TERMS.map((t) => t.binary));
  const ids = new Set(SHOP_TERMS.map((t) => t.id));
  const ths = new Set(SHOP_TERMS.map((t) => normalizeShopWord(t.th)));
  const allFull = SHOP_TERMS.every((t) => !!t.th && !!t.en && !!t.single && !!t.set && /^[01]{12}$/.test(t.binary));
  const cats = ['outside', 'inside', 'electrical', 'consumable'];
  const catCount = cats.map((c) => SHOP_TERMS.filter((t) => t.category === c).length);
  check('W2 ตารางศัพท์ครบ 4 หมวด ไม่มีเลข/id/คำซ้ำ ทุกคำมี ไทย+อังกฤษ+ชิ้นเดียว+ยกชุด (กฎทองข้อ 3)',
    bins.size === SHOP_TERMS.length && ids.size === SHOP_TERMS.length && ths.size === SHOP_TERMS.length
    && allFull && catCount.every((n) => n >= 4) && catCount[0] === 22 && catCount[1] === 16
    && catCount[2] === 8 && catCount[3] === 6 && BINARY_BITS === 12);

  // W3 — ไทยคำไหน = อังกฤษคำนั้น (ห้ามแปลมั่ว) ตามตาราง PART 2 ของลูกพี่
  const pairs: Array<[string, string]> = [
    ['ผ้าเบรกหน้า', 'Front Brake Pad'], ['ผ้าเบรกหลัง', 'Rear Brake Pad'], ['จานเบรก', 'Brake Disc'],
    ['ชุดโซ่สเตอร์', 'Chain Sprocket Set'], ['ลูกสูบ', 'Piston'], ['ชุดลูกสูบ', 'Piston Kit'],
    ['เสื้อสูบ', 'Cylinder Block'], ['ข้อเหวี่ยง', 'Crankshaft'], ['วาล์วไอดี', 'Intake Valve'],
    ['แคมชาฟท์', 'Camshaft'], ['โซ่ราวลิ้น', 'Timing Chain'], ['สายพาน', 'V-Belt'],
    ['เม็ดตุ้ม', 'Roller Weight'], ['ชามหน้า', 'Front Variator'], ['ผ้าคลัตช์ออโต้', 'Clutch Shoe'],
    ['แบตเตอรี่', 'Battery'], ['หัวเทียน', 'Spark Plug'], ['กรองอากาศ', 'Air Filter'],
    ['รีเลย์ไฟเลี้ยว', 'Turn Signal Relay'], ['น้ำมัน 2T', '2T Oil'],
  ];
  const pairsOk = pairs.every(([th, en]) => SHOP_TERMS.some((t) => t.th === th && t.en === en));
  const ledOk = SHOP_TERMS.some((t) => t.th === 'หลอดไฟหน้า' && t.en === 'Headlight Halogen Bulb'
    && t.enLed === 'Headlight LED Bulb' && t.enSet === 'Headlight LED Kit Full Set')
    && SHOP_TERMS.some((t) => t.th === 'หลอดไฟเลี้ยว' && t.en === 'Turn Signal LED Bulb'
      && t.enSet === 'LED Turn Signal Set 4 Pcs');
  check('W3 คู่ไทย-อังกฤษตรงคำทั้ง 20 คู่ + ฝั่งไฟมีอังกฤษของหลอดเก่า/LED/ชุดครบ (ห้ามแปลมั่ว)', pairsOk && ledOk);

  // W4 — รหัส 7 ตัวที่ตกลงกัน + ทนการพิมพ์ (เว้นวรรค/ขีด/อังกฤษล้วน/ตัวพิมพ์เล็ก)
  const codesOk = SHOP_CODES.length === 7
    && SHOP_CODES.some((c) => c.code === 'นอก-ชิ้น' && c.aiReads === 'OUT-1PC' && c.scope === 'out' && c.mode === 'single')
    && SHOP_CODES.some((c) => c.code === 'ใน-ชุด' && c.aiReads === 'IN-1LOT' && c.scope === 'in' && c.mode === 'set')
    && SHOP_CODES.some((c) => c.code === '2T' && c.aiReads === '2-STROKE' && c.engine === '2stroke')
    && SHOP_CODES.some((c) => c.code === '4T-มือ' && c.aiReads === '4T-MANUAL' && c.engine === '4stroke')
    && SHOP_CODES.some((c) => c.code === '4T-ออโต้' && c.aiReads === '4T-AUTO' && c.engine === 'at');
  const spellings = ['นอก-ชิ้น / ผ้าเบรกหน้า', 'OUT-1PC / ผ้าเบรกหน้า', 'out1pc / ผ้าเบรกหน้า'];
  const spellOk = spellings.every((s) => {
    const r = resolveShopSpeak(s);
    return r.codes.some((c) => c.aiReads === 'OUT-1PC') && r.terms.some((t) => t.term.id === 'brake-pad-front');
  });
  check('W4 รหัส 7 ตัวตรงมติลูกพี่ + อ่านออกทั้ง "นอก-ชิ้น"/OUT-1PC/out1pc (ทนนิ้วเปียก)', codesOk && spellOk);

  // W5 — 3 ประโยคตัวอย่างของลูกพี่ ต้องแปลออกมาตรงเป๊ะ
  const ex1 = resolveShopSpeak('นอก-ชิ้น / ผ้าเบรก / Wave 110i / 4T-มือ');
  const ex2 = resolveShopSpeak('ใน-ชุด / ลูกสูบ / Click / 4T-ออโต้');
  const ex3 = resolveShopSpeak('นอก-ชุด / สายพาน / PCX / 4T-ออโต้');
  check('W5 ตัวอย่างเว้าตรงกัน 100% ทั้ง 3 ประโยค (รหัส+อังกฤษ+รุ่นรถ+ชนิดรถ = ข้อความไทยที่ช่างใช้จริง)',
    ex1.ok && ex1.engineKind === '4stroke' && ex1.model === 'Wave 110i'
      && ex1.terms[0].text === 'ผ้าเบรกหน้า 1 คู่' && ex1.understood.includes('OUT-1PC')
    && ex2.ok && ex2.engineKind === 'at' && ex2.model === 'Click'
      && ex2.terms[0].text === 'ชุดลูกสูบ แหวน สลัก กิ๊บ ครบชุด' && ex2.understood.includes('IN-1LOT')
    && ex3.ok && ex3.engineKind === 'at' && ex3.model === 'PCX'
      && ex3.terms[0].text === 'สายพาน+เม็ด+ชาม ครบชุด' && ex3.understood.includes('OUT-1LOT'));

  // W6 — สายพาน/เม็ด/ชาม: ช่างเรียก "นอก-ชุด" หรือ "ใน-ชุด" ก็ได้ผลเหมือนกัน (ไม่บล็อก ไม่เถียง)
  const inBelt = resolveShopSpeak('ใน-ชุด / สายพาน / PCX / 4T-ออโต้');
  const outBelt = resolveShopSpeak('นอก-ชุด / สายพาน / PCX / 4T-ออโต้');
  const belt = shopTermById('v-belt');
  check('W6 งาน CVT รับทั้งสองรหัส (ใน-ชุด = นอก-ชุด) เพราะ scopeAlias — ใช้ง่ายไว้ก่อน ไม่ต้องจำให้ถูก',
    !!belt && belt.scope === 'in' && (belt.scopeAlias || []).includes('out')
    && inBelt.terms[0].text === outBelt.terms[0].text && inBelt.ok && outBelt.ok);

  // W7 — คำสแลง 7 แถว: AI ต้องแปลตรงตาราง + ห้ามแปลเป็นคำที่ล็อกไว้ + กำกวมต้องถามกลับ
  const slangOk = SHOP_SLANG.length === 7
    && SHOP_SLANG.every((s) => !!s.says && !!s.customerSays && !!s.means && !!s.neverSay && s.termIds.length > 0
      && s.termIds.every((id) => !!shopTermById(id)));
  const met = resolveShopSpeak('เม็ดเบิ่ด รถอืด ออกตัวช้า');
  const seal = resolveShopSpeak('ซีลรั่ว น้ำมันเยิ้ม');
  const valve2t = resolveShopSpeak('วาล์วยัน / 2T');
  check('W7 คำสแลง: เม็ดเบิ่ด=เม็ดตุ้ม+สายพาน (ห้ามเป็นเม็ดลูกปืน) · ซีลรั่วต้องถามกลับ · วาล์วยัน+2T ต้องบล็อก',
    slangOk
    && met.terms.some((t) => t.term.id === 'roller-weight') && met.terms.some((t) => t.term.id === 'v-belt')
    && met.slang[0].neverSay === 'เม็ดลูกปืน' && met.ok === false && !!met.askMore
    && seal.ok === false && seal.askMore.includes('รั่วตรงไหน')
    && valve2t.ok === false && valve2t.blocked.length === 2 && valve2t.blocked[0].includes('กฎทอง'));

  // W8 — กฎทอง 4 ข้อ ทำงานจริงทุกข้อ
  const r1typed = resolveShopSpeak('ใน-ชิ้น / วาล์วไอดี / 2T');
  const r2 = resolveShopSpeak('นอก-ชิ้น / สายคลัตช์ / 4T-ออโต้');
  const r3 = resolveShopSpeak('นอก-ชุด / กระจก');
  const r4 = resolveShopSpeak('ชุดไฟเลี้ยว LED 4 ดวง / 4T-มือ');
  const oil = resolveShopSpeak('นอก-ชิ้น / น้ำมัน 2T / 4T-มือ');
  check('W8 กฎทอง: 1) 2T+วาล์ว=เตือนไม่บล็อกเมื่อช่างพิมพ์เอง 2) ออโต้+สายคลัตช์=เตือน 3) ชุด=ได้ครบชุด 4) LED=เตือนรีเลย์ + น้ำมัน 2T กับรถ 4T=เตือน',
    SHOP_GOLDEN_RULES.length === 4 && goldenRules().length === 4
    && r1typed.ok === true && r1typed.warnings.length === 1 && r1typed.warnings[0].includes('ไม่บล็อก')
    && r2.warnings.some((w) => w.includes('ไม่มีสายคลัตช์'))
    && r3.terms[0].text === 'กระจกคู่ ซ้าย-ขวา' && r3.mode === 'set'
    && r4.terms[0].text === 'ชุดไฟเลี้ยว LED 4 ดวง ครบชุด'
    && r4.warnings.some((w) => w.includes('รีเลย์ไฟเลี้ยว') && w.includes('#b'))
    && oil.warnings.some((w) => w.includes('มีเฉพาะรถ 2T')));

  // W9 — อ่านรหัสไบนารี: เต็ม/กลุ่ม 4 บิต/สั้นฐานสิบ/ไม่รู้ ⇒ เหตุผลภาษาไทยเสมอ (ห้ามเงียบ)
  const beltTerm = shopTermById('v-belt')!;
  const tagFull = parseBinaryTags(`เอา ${binaryTag(beltTerm)} มา 1 เส้น`);
  const tagGrouped = parseBinaryTags(`#b${binaryGrouped(shopTermById('brake-pad-front')!)}`);
  const tagShort = parseBinaryTags('#1');
  const tagBad = binaryToTerm('000000000046');
  const tagZero = binaryToTerm('000000000000');
  const tagUnknown = resolveShopSpeak('#b999999999999');
  check('W9 รหัสไบนารีอ่านได้ทั้ง #bเต็ม/กลุ่ม 4 บิต/#1 สั้น · เลขไม่ใช่ 0-1 และเลขที่ยังไม่มี ⇒ เหตุผลไทย ไม่เงียบ',
    tagFull.length === 1 && tagFull[0].term?.id === 'v-belt'
    && tagGrouped.length === 1 && tagGrouped[0].term?.id === 'brake-pad-front'
    && tagShort.length === 1 && tagShort[0].term?.binary === '000000000001'
    && tagBad.ok === false && tagBad.reason.includes('ไม่ใช่เลข 0/1')
    && tagZero.ok === false && tagZero.reason.includes(`มีอยู่ ${SHOP_TERMS_COUNT} คำ`)
    && tagUnknown.ok === false && tagUnknown.blocked[0].includes('พจนานุกรมร้าน')
    && tagUnknown.warnings.some((w) => w.includes('ไม่ใช่เลข 0/1')));

  // W10 — แผงศัพท์ร้านแตะทีเดียว: ได้ประโยครหัส + AI เข้าใจ + คำเตือนกฎทอง (round-trip ต้องไม่เพี้ยน)
  const pick1 = buildPick({ termId: 'brake-pad-front', mode: 'single', engineCode: '4T-มือ' });
  const pick2 = buildPick({ termId: 'headlight-bulb', mode: 'single', led: true });
  const pick3 = buildPick({ termId: 'headlight-bulb', mode: 'single' });
  const pick4 = buildPick({ termId: 'valve-intake', mode: 'set', engineCode: '2T' });
  const pick5 = buildPick({ termId: 'no-such-part', mode: 'set' });
  const rt1 = resolveShopSpeak(pick1.insert);
  const rt2 = resolveShopSpeak(pick2.insert);
  check('W10 แตะคำเดียวได้ประโยครหัสครบ + round-trip ตรง + หลอดเก่า VS LED แยกกัน + ผิดกฎทองได้คำเตือน + คำมั่วมีเหตุผลไทย',
    pick1.insert === 'นอก-ชิ้น / ผ้าเบรกหน้า / 4T-มือ / '
    && rt1.terms[0].term.id === 'brake-pad-front' && rt1.terms[0].text === 'ผ้าเบรกหน้า 1 คู่'
    && pick2.insert.includes('LED') && rt2.terms[0].text === 'หลอด LED ขาว 6000K'
    && pick3.insert === 'นอก-ชิ้น / หลอดไฟหน้า / ' && resolveShopSpeak(pick3.insert).terms[0].text === 'หลอดไส้ ธรรมดา 35W'
    && pick4.warnings.some((w) => w.includes('กฎทองข้อ 1'))
    && pick5.insert === '' && !!pick5.reason && pick5.reason.includes('พจนานุกรมร้าน'));

  // W11 — แผง UI จริง: เปิดแล้วต้องเป็นปุ่มใหญ่ภาษาไทยครบ 5 แถบ · พับแล้วไม่กินที่หน้าจอเลย
  const renderPanel = (initialTab?: 'outside' | 'inside' | 'electrical' | 'consumable' | 'slang') => renderToStaticMarkup(
    React.createElement(ShopDictionaryPanel, { open: true, onClose: () => {}, onPick: () => {}, initialTab }),
  );
  const html = renderPanel('outside');
  const htmlLed = renderPanel('electrical');
  const htmlSlang = renderPanel('slang');
  const closed = renderToStaticMarkup(
    React.createElement(ShopDictionaryPanel, { open: false, onClose: () => {}, onPick: () => {} }),
  );
  const panelSrc = fs.readFileSync('src/components/chat/ShopDictionaryPanel.tsx', 'utf8');
  check('W11 แผงศัพท์ร้าน: ภาษาไทยล้วน + 5 แถบ + ปุ่ม ≥48px + โชว์รหัสไบนารี/กฎทอง/คำช่าง + พับแล้วไม่กินที่จอ',
    closed === '' && html.includes('ศัพท์ร้าน (ช่าง = AI)') && html.includes('แตะเลย ไม่ต้องพิมพ์')
    && ['ข้างนอก', 'ข้างใน', 'ไฟ', 'สิ้นเปลือง', 'คำช่าง'].every((t) => html.includes(t))
    && ['ยังไม่ระบุรถ', '2T', '4T-มือ', '4T-ออโต้'].every((t) => html.includes(t))
    && html.includes('min-h-[48px]') && html.includes('0000 0000') && html.includes('ยกชุด')
    && htmlLed.includes('หลอดเก่า') && htmlLed.includes('LED') && htmlLed.includes('เก่า:')
    && htmlSlang.includes('กฎทอง 4 ข้อ') && htmlSlang.includes('ห้ามแปลเป็น')
    && htmlSlang.includes('เม็ดลูกปืน') && htmlSlang.includes('รั่วตรงไหน')
    && !panelSrc.includes('fetch(') && !panelSrc.includes('http://') && !panelSrc.includes('https://')
    && panelSrc.includes('เครื่องนี้ไม่ให้คัดลอกอัตโนมัติ'));

  // W12 — พจนานุกรมไม่แสดงใน UI แต่เชื่อมกับ AI และ OEM Fiche เบื้องหลัง
  const aca2 = fs.readFileSync('src/components/chat/AIChatAnalyzer.tsx', 'utf8');
  const app2 = fs.readFileSync('src/App.tsx', 'utf8');
  const bridge2 = fs.readFileSync('src/lib/shopKnowledgeBridge.ts', 'utf8');
  const ai2 = fs.readFileSync('src/services/aiService.ts', 'utf8');
  check('W12 ซ่อนพจนานุกรมจาก UI และเชื่อมศัพท์ร้าน/OEM เข้ากับ AI + BigGo',
    !aca2.includes('ShopDictionaryPanel') && !aca2.includes('เปิดแผงศัพท์ร้าน')
    && !aca2.includes('dictOpen') && !aca2.includes('onInsertText')
    && !app2.includes('onInsertText={(text) => {')
    && bridge2.includes('shopDictionaryFactsForPrompt') && bridge2.includes('ficheFactsForPrompt')
    && bridge2.includes('fichePartSearchAliases') && ai2.includes('relevantFicheKnowledge')
    && fs.readFileSync('docs/MOBILE_UX_GUIDELINE.md', 'utf8').includes('พจนานุกรมร้าน (ช่าง = AI)'));
}

// ===== X. Cloud Sync toast ต้องรายงานเฉพาะคลังที่ส่งสำเร็จ ไม่ปนจำนวนบิล local-only =====
{
  const success = renderToStaticMarkup(React.createElement(SyncNotification, {
    count: 3, cloudConnected: true, revision: 9,
  }));
  const failed = renderToStaticMarkup(React.createElement(SyncNotification, {
    count: 99, cloudConnected: false, requiresAuth: true, revision: 9,
  }));
  check('SYNC1 Toast ซิงค์สำเร็จแสดงจำนวนรายการคลังและสถานะ PIN ตามผลจริง',
    success.includes('คลังอะไหล่') && success.includes('>3</strong>') && success.includes('PIN ผ่าน') && success.includes('Rev.9'));
  check('SYNC2 Toast ซิงค์ไม่สำเร็จไม่แสดงจำนวน/Rev/PIN ผ่านที่อาจทำให้เข้าใจว่าขึ้นคลาวด์แล้ว',
    failed.includes('Cloud Sync ยังไม่สำเร็จ') && !failed.includes('รายการในคลัง') && !failed.includes('PIN ผ่าน') && !failed.includes('Rev.9'));
  const offlineSyncSrc = fs.readFileSync('src/components/OfflineSyncModal.tsx', 'utf8');
  check('SYNC3 การ์ดซิงค์ไม่อ้างว่า Cloud พร้อมก่อนยืนยัน PIN และแยกข้อความออฟไลน์ชัดเจน',
    offlineSyncSrc.includes('cloudSyncReady = shopInventoryConnected && isOnline')
      && offlineSyncSrc.includes('PIN ผ่าน · Cloud Sync พร้อมใช้')
      && offlineSyncSrc.includes('ยังไม่เชื่อม Cloud Sync')
      && !offlineSyncSrc.includes('ซิงค์ผ่านคลาวด์ของร้าน (Cloudflare D1)'));
  check('SYNC4 ผล Cloud Sync ต้องมาจากผลลัพธ์จริง ไม่สรุปว่าสำเร็จจาก PIN หรือรายการคิวว่าง',
    offlineSyncSrc.includes('result && result.cloudConnected')
      && offlineSyncSrc.includes('เซิร์ฟเวอร์ตอบรับ Cloud Sync แล้ว')
      && offlineSyncSrc.includes('Cloud Sync ยังไม่สำเร็จ')
      && offlineSyncSrc.includes('ไม่มีงานที่รอในคิวเครื่องนี้ · สถานะ Cloud แสดงแยกด้านบน')
      && offlineSyncSrc.includes('คิวงานและบิลนี้เก็บในเครื่อง'));
  check('SYNC5 dialog รองรับ focus trap, Escape, focus restore และประกาศสถานะ',
    offlineSyncSrc.includes('role="dialog"')
      && offlineSyncSrc.includes('aria-modal="true"')
      && offlineSyncSrc.includes("event.key === 'Escape'")
      && offlineSyncSrc.includes("event.key !== 'Tab'")
      && offlineSyncSrc.includes('previousActiveElement?.focus()')
      && offlineSyncSrc.includes('document.body.style.overflow = \'hidden\'')
      && offlineSyncSrc.includes('aria-live="polite"'));
  const importHandler = offlineSyncSrc.slice(offlineSyncSrc.indexOf('const handleImportBackup'), offlineSyncSrc.indexOf('const handleConfirmRestore'));
  check('SYNC6 import ต้อง preview + ยืนยันก่อน restore และจำกัดไฟล์/ตรวจโครงสร้าง',
    importHandler.includes('MAX_BACKUP_FILE_BYTES')
      && importHandler.includes('parseBackupPayload(JSON.parse(fileReader.result))')
      && importHandler.includes('setPendingRestore')
      && !importHandler.includes('onRestoreCustomers(')
      && !importHandler.includes('onRestoreInventory(')
      && !importHandler.includes('onRestoreBackup(')
      && offlineSyncSrc.includes('handleConfirmRestore')
      && offlineSyncSrc.includes('savePreRestoreSnapshot'));
  check('SYNC7 ย้อน Snapshot ต้องยืนยันก่อน ทำ checkpoint ก่อนแทนที่ และไม่เขียนคิวซ้ำสองรอบ',
    offlineSyncSrc.includes('ยืนยันแทนที่ข้อมูลจากจุดนี้')
      && offlineSyncSrc.includes('await savePreRestoreSnapshot(')
      && offlineSyncSrc.includes('const result = await onRestoreBackup(parsed.pendingItems)')
      && !offlineSyncSrc.includes('await syncManager.replacePendingItems(payload.pendingItems)'));
  check('SYNC8 export เตือนข้อมูลส่วนบุคคลและแจ้งว่า snapshot ไม่รวมภาพอะไหล่',
    offlineSyncSrc.includes('เบอร์โทร ทะเบียนรถ และประวัติซ่อม')
      && offlineSyncSrc.includes('จุดสำรองไม่รวมภาพอะไหล่')
      && offlineSyncSrc.includes('ขนาดไม่เกิน 25 MB'));
  const syncManagerSrc = fs.readFileSync('src/lib/syncManager.ts', 'utf8');
  check('SYNC9 สถานะ failed ไม่ถูกนับว่าดี และการแทนที่คิวทำใน transaction เดียว',
    offlineSyncSrc.includes("item.status === 'failed'")
      && offlineSyncSrc.includes('failedCount > 0')
      && syncManagerSrc.includes('pendingCount > 0 || failedCount > 0')
      && syncManagerSrc.includes("dexieDb.transaction('rw', dexieDb.jobs")
      && syncManagerSrc.includes('if (!remotePushHandler)')
      && syncManagerSrc.includes('item remains local and pending')
      && syncManagerSrc.includes("item.status = 'failed'")
      && syncManagerSrc.includes('for (const snapshot of this.getSnapshotsSync())'));
  const appSource = fs.readFileSync('src/App.tsx', 'utf8');
  const pendingRestoreCallback = appSource.slice(appSource.indexOf('onRestoreBackup={async'), appSource.indexOf('onRestoreCustomers='));
  check('SYNC10 คิวงานต้องตรวจผล Dexie และ LocalStorage ก่อนอัปเดต React state',
    pendingRestoreCallback.indexOf('await syncManager.replacePendingItems(items)') >= 0
      && pendingRestoreCallback.indexOf('await syncManager.replacePendingItems(items)') < pendingRestoreCallback.indexOf("window.localStorage.setItem('motorboy:pendingItems', serialized)")
      && pendingRestoreCallback.indexOf("window.localStorage.setItem('motorboy:pendingItems', serialized)") < pendingRestoreCallback.indexOf('setPendingItems(items)')
      && pendingRestoreCallback.includes('if (!replaced) return false;')
      && pendingRestoreCallback.includes("window.localStorage.getItem('motorboy:pendingItems') !== serialized")
      && pendingRestoreCallback.includes('return true;'));
  const customersHook = fs.readFileSync('src/hooks/useCustomers.ts', 'utf8');
  const inventoryHook = fs.readFileSync('src/hooks/useInventory.ts', 'utf8');
  const customersRestoreFn = customersHook.slice(customersHook.indexOf('const restoreCustomers'), customersHook.indexOf('// migration ครั้งเดียว'));
  const inventoryRestoreFn = inventoryHook.slice(inventoryHook.indexOf('const restoreItems'), inventoryHook.indexOf('const adjustStockBatch'));
  check('SYNC11 restore ลูกค้า/คลังต้อง persist และตรวจ LocalStorage ก่อนอัปเดต state พร้อมจัดการ tombstones',
    customersRestoreFn.indexOf('window.localStorage.setItem(CUSTOMERS_STORAGE_KEY, serialized)') >= 0
      && customersRestoreFn.indexOf('window.localStorage.setItem(CUSTOMERS_STORAGE_KEY, serialized)') < customersRestoreFn.indexOf('setCustomers(restored)')
      && customersRestoreFn.includes('return false;')
      && inventoryRestoreFn.indexOf('window.localStorage.setItem(INVENTORY_STORAGE_KEY, serialized)') >= 0
      && inventoryRestoreFn.indexOf('window.localStorage.setItem(INVENTORY_STORAGE_KEY, serialized)') < inventoryRestoreFn.indexOf('setItems(restoredItems)')
      && inventoryRestoreFn.includes('saveInventoryTombstones(nextTombstones)')
      && inventoryRestoreFn.includes('filter((record) => !restoredIds.has(record.id))'));
}


// =====================================================================
 // X. Voice call mobile dialog contract (static source guard; browser E2E still required)
 // =====================================================================
{
  const voiceModal = fs.readFileSync('src/components/VoiceCallModal.tsx', 'utf8');
  check('X1 voice dialog: modal semantics + keyboard focus trap + focus restore + body scroll lock',
    voiceModal.includes('role="dialog"')
    && voiceModal.includes('aria-modal="true"')
    && voiceModal.includes('dialogRef.current?.focus()')
    && voiceModal.includes("event.key === 'Escape'")
    && voiceModal.includes("event.key !== 'Tab'")
    && voiceModal.includes('previousActiveElement?.focus()')
    && voiceModal.includes("document.body.style.overflow = 'hidden'"));
  check('X2 voice dialog mobile: full-height safe-area layout + accessible 48px controls',
    voiceModal.includes('h-full sm:h-auto')
    && voiceModal.includes('pt-[env(safe-area-inset-top)]')
    && voiceModal.includes('pb-[env(safe-area-inset-bottom)]')
    && voiceModal.includes('min-h-12')
    && voiceModal.includes('aria-label={isMuted ?'));
  check('X3 voice status must not advertise WebRTC/Realtime while using browser speech recognition',
    voiceModal.includes('Browser Speech + AI Chat')
    && !voiceModal.includes('Turbo Live Voice'));
}

// ─── Y: Mobile compact inventory shell + contextual RCMB page menu ───
{
  const inventorySource = fs.readFileSync('src/components/InventoryTrackerModal.tsx', 'utf8');
  const appSource = fs.readFileSync('src/App.tsx', 'utf8');
  const pageMenuSource = fs.readFileSync('src/components/mascot/mascot.pageMenu.ts', 'utf8');
  const mascotBubble = fs.readFileSync('src/components/mascot/MascotBubble.tsx', 'utf8');
  const mascotTypes = fs.readFileSync('src/components/mascot/mascot.types.ts', 'utf8');
  const inventoryHtml = renderToStaticMarkup(
    React.createElement(InventoryTrackerModal, {
      isOpen: true,
      onClose: () => {},
      items: [],
      onUpdateStock: () => {},
      onUpdateItem: () => {},
      onAddItem: () => {},
      onSyncInventory: async () => {},
      onOpenCloudSync: () => {},
      cloudSyncConnected: false,
      isOnline: true,
      lastSyncAt: null,
      demandReport: EMPTY_INVENTORY_DEMAND_REPORT,
      inventoryBotSettings: DEFAULT_INVENTORY_BOT_SETTINGS,
      inventoryBotLastRunAt: null,
      onUpdateInventoryBotSettings: () => {},
      onRunInventoryBot: () => {},
      onSendToChat: () => {},
    }),
  );
  check('Y1 Inventory mobile: ใช้พื้นที่เต็ม viewport และตัด subtitle ที่ซ้ำกับหัวข้อ',
    inventorySource.includes('h-[100dvh] max-h-[100dvh] sm:h-auto sm:max-h-[92dvh]')
    && !inventorySource.includes('ควบคุมสต็อก จุดสั่งซื้อขั้นต่ำ และคำนวณกำไร')
    && inventoryHtml.includes('คลังอะไหล่และสต็อกสินค้า'));
  check('Y2 Inventory mobile: แสดงสถานะคลาวด์แบบบรรทัดเดียว และพับเครื่องมือเชื่อมต่อไว้จนกว่าจะเรียก',
    inventoryHtml.includes('ตั้งค่าซิงก์') && inventoryHtml.includes('ยังไม่ซิงก์')
    && inventoryHtml.includes('aria-controls="inventory-cloud-tools"')
    && inventorySource.includes("showCloudTools ? 'flex' : 'hidden sm:flex'")
    && inventorySource.includes('id="inventory-cloud-tools"'));
  check('Y3 Inventory: Desktop ยังเชื่อมกับ PR Cloud Sync และพาผู้ใช้ไปยืนยัน PIN ได้',
    inventorySource.includes('onSyncInventory') && inventorySource.includes('onOpenCloudSync')
    && inventorySource.includes('cloudSyncConnected') && inventorySource.includes('lastSyncAt')
    && inventorySource.includes('sm:flex') && !inventorySource.includes('onCloudLogin'));
  check('Y4 RCMB page menu: มีปุ่มเมนูหน้านี้ อ่าน control ที่มองเห็นจริง และจับ Focus ปัจจุบัน',
    mascotBubble.includes('onOpenPageMenu') && mascotBubble.includes('เมนูหน้านี้')
    && appSource.includes('document.activeElement')
    && pageMenuSource.includes('querySelectorAll<HTMLElement>(MASCOT_PAGE_CONTROL_SELECTOR)'));
  const blockedActionLine = pageMenuSource.split('\n').find((line) => line.includes('MASCOT_BLOCKED_PAGE_ACTION =')) ?? '';
  const blockedActionStart = blockedActionLine.indexOf('= /') + 3;
  const blockedActionEnd = blockedActionLine.lastIndexOf('/i;');
  const blockedActionSource = blockedActionStart >= 3 && blockedActionEnd > blockedActionStart
    ? blockedActionLine.slice(blockedActionStart, blockedActionEnd)
    : '';
  const blockedActionPattern = new RegExp(blockedActionSource, 'i');
  check('Y6 RCMB shortcuts: กรอง action ภาษาอังกฤษที่มีหลายคำได้จริง',
    Boolean(blockedActionSource)
    && blockedActionPattern.test('cancel invoice')
    && blockedActionPattern.test('log out')
    && blockedActionPattern.test('Delete')
    && blockedActionPattern.test('Create invoice')
    && blockedActionPattern.test('Update profile')
    && blockedActionPattern.test('Apply changes')
    && blockedActionPattern.test('เพิ่มสินค้า')
    && !blockedActionPattern.test('Open inventory'));
  check('Y5 RCMB shortcuts: แสดงปุ่มคีย์ลัดแบบแตะง่าย และเชื่อมกับตัวจัดการ action ที่ค้น control ปัจจุบันก่อนกด',
    mascotBubble.includes('pageMenuActions.map') && mascotBubble.includes('action.onRun')
    && mascotBubble.includes('min-h-12 min-w-0')
    && mascotTypes.includes('pageMenuActions?: Array')
    && appSource.includes('createMascotPageMenuActions')
    && pageMenuSource.includes('findMascotPageRoot(doc)')
    && pageMenuSource.includes('target.click()')
    && pageMenuSource.includes("!control.closest('.mascot-root')")
    && pageMenuSource.includes('onActionRun?.()'));
}


 // ─── Z: Sidebar menu inventory + callback wiring regression ───
{
  const sidebar = fs.readFileSync('src/layouts/GarageLayout.tsx', 'utf8');
  const app = fs.readFileSync('src/App.tsx', 'utf8');
  const menuLabels = [
    'สรุปงานร้าน', 'คลังอะไหล่', 'สร้างบิล & ประเมินราคา', 'ฐานข้อมูลลูกค้า',
    'ประวัติงานซ่อมบันทึก', 'ตารางเช็คระยะบำรุงรักษา', 'ปฏิทินนัดหมายงานซ่อม',
    'สแกน ECU ด้วย OBD-II', 'ระยะวาล์ว', 'วงจรสีสายไฟ', 'บันทึก/ฟังเสียงเครื่อง', 'ตรวจสอบสภาพอะไหล่',
    'ผังอะไหล่แท้', 'คู่มือซ่อมจักรยานไฟฟ้า', 'บำรุงเครื่องมือ',
    'โทรคุยกับน้อง Racing MotorBoy', 'โหมดมือเลอะ (Hands-Free)', 'สำรองข้อมูลร้าน',
  ];
  const menuRegion = sidebar.slice(sidebar.indexOf('{/* Main Services */}'), sidebar.indexOf('{/* Footer Status */}'));
  const callbackProps = [
    'onOpenDashboard', 'onOpenInventory', 'onOpenInvoice', 'onOpenCustomers',
    'onOpenHistory', 'onOpenMaintenance', 'onOpenCalendar', 'onOpenObdScanner', 'onOpenValveSpecs',
    'onOpenWiringDiagram', 'onOpenSoundAnalyzer', 'onOpenPartInspector',
    'onOpenPartsLibrary', 'onOpenEvManual', 'onOpenToolMaintenance',
    'onOpenVoiceCall', 'onOpenHandsFree', 'onOpenBackup',
  ];
  check('Z1 Sidebar: มีเมนูครบ 18 รายการ และครบทุกหมวดหลัก/เครื่องมือ/ระบบ',
    menuLabels.every((label) => menuRegion.includes(`label="${label}"`))
    && (menuRegion.match(/<NavItem/g) || []).length === 18);
  check('Z2 Sidebar: callback ของเมนูทั้ง 18 รายการถูกส่งจาก App จริง ไม่ปล่อย optional handler ว่าง',
    callbackProps.every((prop) => app.includes(`${prop}=`)));
  check('Z3 Sidebar: ปุ่มเมนูเป็น type=button ป้องกัน submit โดยไม่ตั้งใจ และมีพื้นที่แตะขั้นต่ำ 44px',
    /<button\s+type="button"\s+onClick=\{onClick\}/.test(sidebar)
    && sidebar.includes('min-h-[44px]'));
  check('Z4 Sidebar footer: คิวซิงค์และตั้งค่าระบบยังเข้าถึงได้และมี callback จริง',
    sidebar.includes('คิวซิงค์ออฟไลน์') && sidebar.includes('onClick={onOpenSyncModal}')
    && sidebar.includes('title="ตั้งค่าระบบ"') && sidebar.includes('onClick={onOpenSettings}')
    && app.includes('onOpenSyncModal=') && app.includes('onOpenSettings='));
}

// ─── AA: AI memory storage states must match real adapter behavior ───
{
  const memoryModal = fs.readFileSync('src/components/AIMemoryModal.tsx', 'utf8');
  const memoryService = fs.readFileSync('src/services/aiMemoryService.ts', 'utf8');
  const memoryAdapters = fs.readFileSync('src/services/memoryAdapters.ts', 'utf8');
  check('AA1 AI memory: เริ่มจากเก็บในเครื่อง และไม่เลือก adapter ที่ยังไม่พร้อมใช้',
    memoryService.includes("? saved!\n      : 'local_dexie'")
    && memoryService.includes("adapter.descriptor.status === 'planned_adapter') return;")
    && memoryModal.includes("adapter.status !== 'planned_adapter'")
    && memoryModal.includes("adapter.id === 'local_dexie'")
    && memoryModal.includes("'ใช้ในเครื่องเท่านั้น'"));
  check('AA2 AI memory: ซิงค์ล้มเหลวไม่ตั้งสถานะ Google Drive ว่าสำเร็จ',
    !memoryService.includes('syncToGoogleDrive')
    && !memoryService.includes('syncedToGoogleDrive: true,')
    && !memoryModal.includes('syncedToGoogleDrive &&'));
  check('AA3 AI memory: แจ้งผลบันทึกในเครื่องแยกจากส่งสำเนาระยะไกล',
    memoryModal.includes('remoteRequested')
    && memoryModal.includes('บันทึกความจำในเครื่องแล้ว')
    && memoryModal.includes('ส่งสำเนาไปปลายทางไม่สำเร็จ'));
  check('AA4 AI memory: มี semantics ของ dialog และผูก label กับ input ที่มองเห็น',
    memoryModal.includes('role="dialog"')
    && memoryModal.includes('aria-modal="true"')
    && memoryModal.includes('aria-labelledby="ai-memory-title"')
    && memoryModal.includes('htmlFor="memory-title"')
    && memoryModal.includes('id="memory-title"')
    && memoryModal.includes('aria-label={`ลบความจำ ${item.title}`}'));
  check('AA5 AI memory: สถานะ Google Drive/OneDrive/Dropbox ระบุชัดว่ายังเชื่อมต่อไม่ได้',
    memoryAdapters.includes('ยังไม่เชื่อมต่อในเวอร์ชันนี้')
    && memoryAdapters.includes('ยังไม่มีการเชื่อมต่อ OneDrive ในเวอร์ชันนี้')
    && memoryAdapters.includes('ยังไม่มีการเชื่อมต่อ Dropbox ในเวอร์ชันนี้'));
  check('AA6 AI memory: เมื่อ IndexedDB ใช้ไม่ได้ ให้รายงาน LocalStorage เฉพาะเมื่อข้อมูลตรงกับชุดปัจจุบัน',
    memoryAdapters.includes('isMemoryBundleSavedLocally(bundle)')
    && memoryAdapters.includes('IndexedDB ไม่พร้อมใช้งาน แต่ข้อมูลยังบันทึกใน LocalStorage แล้ว')
    && memoryAdapters.includes('Object.entries(memory).every'));
  check('AA7 AI memory: เตือนข้อมูลลูกค้าก่อนส่ง Webhook หรือเก็บไฟล์สำรอง',
    memoryModal.includes('ไฟล์อาจมีชื่อลูกค้าและข้อมูลรถ')
    && memoryModal.includes('ความจำอาจมีชื่อลูกค้าหรือข้อมูลรถ')
    && memoryModal.includes('ปลายทางต้องรับข้อมูล JSON ผ่าน POST'));
}

console.log(`\n📱 ต้นแบบ UI/UX มือถือ (ปุ่มอนุมัติ + ฟอนต์ไทย + สั่นยืนยัน): ${pass} passed, ${failures.length} failed`);
if (failures.length) {
  failures.forEach((f) => console.log(`  ✗ ${f}`));
  process.exit(1);
} else {
  console.log('  ✅ ผ่านครบ — ปุ่มอนุมัติกินช่องคำถามด่วนตามจำนวนปุ่มจริง · กดแล้วคืนแถวเดิม · ปุ่มใหญ่พอสำหรับมือเปียก');
  console.log('  ✅ ฟอนต์ไทย/อังกฤษโฮสต์เองทุกตัว · ทุกสแตก mono/display มีฟอนต์ไทย · ไม่มีชื่อฟอนต์ผี (แบบ Geist Mono เดิม)');
}
