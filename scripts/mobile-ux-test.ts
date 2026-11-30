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

let pass = 0;
const failures: string[] = [];
function check(name: string, cond: boolean, detail = '') {
  if (cond) pass++;
  else failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
}

const Q3 = ['เช็คสต็อกโซ่', 'ออกบิลลูกค้าคนนี้', 'ดูผังอะไหล่แท้ Wave 110i'];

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

// =====================================================================
// F. ขอบเขตที่ห้ามแตะ (ตามคำสั่งลูกพี่)
// =====================================================================
const overlay = fs.readFileSync('src/components/mascot/MascotOverlay.tsx', 'utf8');
check('L1 มาสคอต: ยังส่ง props เดิมเข้ากล่องข้อความครบ (เพิ่มเฉพาะ approval)', overlay.includes('<MascotBubble\n            {...bubble}') || overlay.includes('{...bubble}'));
check('L2 มาสคอต: ท่าทาง/บุคลิกตัวละครไม่ถูกแก้ (ลูกพี่สั่งว่ามาสคอตโอเคแล้ว)', overlay.includes("'think'") && overlay.includes("'alert'") && overlay.includes('const Z = 85;'));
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

// ---------- O. ป้าย "เคสที่กำลังตรวจเช็ค" = แผงควบคุมเคส (มติลูกพี่ 2026-11-30) ----------
// ของเดิม: ป้ายนี้เป็นแค่ข้อความโชว์สถานะ และปุ่ม "เปิดเคสใหม่" ไปซ่อนอยู่ในเมนูแดชบอร์ดที่ต้องกดกางก่อน
// ลูกพี่สั่ง: ย้ายปุ่มมาไว้ที่ป้ายนี้ + เพิ่มปุ่มเปิดเคส/เลือกรุ่นรถ + อัปเกรดให้มันมีประโยชน์มากกว่าโชว์สถานะ
{
  const layout = fs.readFileSync('src/layouts/GarageLayout.tsx', 'utf8');
  const dash = fs.readFileSync('src/components/Dashboard.tsx', 'utf8');
  const appO = fs.readFileSync('src/App.tsx', 'utf8');
  const nc = fs.readFileSync('src/components/NewCaseModal.tsx', 'utf8');
  const bannerStart = layout.indexOf('Active Case Banner');
  const banner = layout.slice(bannerStart, layout.indexOf('{children}', bannerStart));

  check('O1 ป้ายเคสมีปุ่ม "เปิดเคส · เลือกรุ่นรถ" ที่เรียก onNewCase (ปุ่มเดิมย้ายมาจากเมนูแดชบอร์ด)',
    banner.includes('<span>เปิดเคส · เลือกรุ่นรถ</span>') && /onClick=\{onNewCase\}[\s\S]{0,800}?<span>เปิดเคส · เลือกรุ่นรถ<\/span>/.test(banner));
  check('O2 ปุ่มเปิดเคสเป็นปุ่มหลักของแถบ สูง ≥48dp สำหรับมือเปียก/เลอะน้ำมัน',
    /min-h-\[48px\][\s\S]{0,600}?<span>เปิดเคส · เลือกรุ่นรถ<\/span>/.test(banner));
  check('O3 ปุ่มรองในป้าย (ชื่อรุ่นรถ/เปิดบิลเคสนี้/มือเลอะ/แถวสรุปงาน) สูง ≥44dp ทุกปุ่ม',
    (banner.match(/min-h-\[44px\]/g) || []).length >= 4);
  check('O4 ไม่มีเคส → ป้ายกลายเป็นปุ่มเชิญให้เปิดเคส ไม่ใช่ข้อความตายตัวแบบเดิม ("ยังไม่เลือกรุ่น")',
    !banner.includes("|| 'ยังไม่เลือกรุ่น'") && banner.includes('ยังไม่มีเคส — กดเปิดเคสแล้วเลือกรุ่นรถ')
    && /onClick=\{onNewCase\}[\s\S]{0,300}?ยังไม่มีเคส/.test(banner));
  check('O5 มีเคส → กดที่ชื่อรุ่นรถเปิดบิลของเคสนั้นได้เลย (ป้ายกลายเป็นทางลัด ไม่ใช่ตัวหนังสือ)',
    /onClick=\{onOpenInvoice\}[\s\S]{0,400}?activeJob\?\.bikeModel \|\| activeCase/.test(banner)
    && banner.includes('เปิดบิลของเคสนี้'));
  check('O6 แถวสรุปงานโชว์ตัวเลขจริงจาก activeJob (อะไหล่/ค่าแรง/ยอดรวม) ไม่ใช่ตัวเลขตกแต่ง',
    banner.includes("activeJob?.partsUsed?.length || 0") && banner.includes("activeJob?.laborItems?.length || 0")
    && banner.includes("(Number(activeJob?.totalPartsCost) || 0) + (Number(activeJob?.totalLaborCost) || 0)")
    && banner.includes("total.toLocaleString('th-TH')"));
  check('O7 เคสที่ยังไม่มีงาน → ไม่ขึ้นแถวสรุป (ไม่โชว์ ฿0 ให้เข้าใจผิดว่ามีบิลค้าง)',
    banner.includes('if (!activeJob || (partsCount === 0 && laborCount === 0 && total === 0)) return null;'));
  check('O8 แถวสรุปงานกดแล้วเปิดบิลต่อได้ (ทางเดียวจบ ไม่ต้องหาเมนู)',
    /onClick=\{onOpenInvoice\}[\s\S]{0,500}?สรุปงานของเคสนี้/.test(banner));
  check('O9 ป้ายนี้อยู่เหนือเนื้อหาทุกจอ (เห็นตลอด รวมถึงตอนอยู่หน้าแดชบอร์ด) ไม่ใช่ของซ่อนในเมนู',
    layout.indexOf('Active Case Banner') < layout.indexOf('{children}')
    && layout.indexOf('Active Case Banner') > layout.indexOf('</header>'));
  check('O10 ย้ายจริง ไม่ซ้ำสองที่: แดชบอร์ดไม่มีปุ่มเปิดเคสใหม่และไม่มี prop onNewCase ค้างไว้',
    !dash.includes('onNewCase') && !/<button onClick=\{onNewCase\}/.test(dash)
    && !/<div className="font-bold text-sm text-white">เปิดเคสใหม่<\/div>/.test(dash)
    && dash.includes('ย้ายไปอยู่ป้าย "เคสที่กำลังตรวจเช็ค"'));
  check('O11 ทางเข้าเดิมยังครบ: App ยังส่ง onNewCase ให้ GarageLayout และแถบเมนูมือถือยังมีปุ่มเปิดเคส',
    /onNewCase=\{handleNewCase\}/.test(appO) && layout.includes('<MobileTab icon={PlusCircle} label="เปิดเคส" onClick={onNewCase} primary />'));
  check('O12 กดเปิดเคสแล้วได้เลือกรุ่นรถจริง (ไม่ใช่เปิดฟอร์มเปล่า) — โมดัลมีทั้งช่องพิมพ์และรุ่นยอดนิยมให้แตะ',
    nc.includes('เลือกรุ่นรถที่กำลังตรวจเช็ค') && nc.includes('COMMON_BIKE_MODELS.map((model)') && nc.includes('setBikeModel'));
  check('O13 ป้ายสถานะงานเดิมไม่หาย (รอตรวจเช็ค/กำลังซ่อม/รออะไหล่/ซ่อมเสร็จ + ชื่อลูกค้า + ทะเบียน)',
    ['ซ่อมเสร็จ', 'รออะไหล่', 'รอตรวจเช็ค', 'กำลังซ่อม'].every((t) => banner.includes(t))
    && banner.includes('activeJob?.customerName') && banner.includes('activeJob?.licensePlate'));
  check('O14 จอแคบ 360dp: ปุ่มหลักยืดเต็มแถว ปุ่มรองย่อเป็นไอคอน 44dp (ป้ายไม่กินความสูงจอแชทจนเหลือที่พิมพ์นิดเดียว)',
    /flex-1 sm:flex-none[\s\S]{0,600}?<span>เปิดเคส · เลือกรุ่นรถ<\/span>/.test(banner)
    && (banner.match(/min-h-\[44px\] w-11 sm:w-auto shrink-0 justify-center/g) || []).length === 2
    && (banner.match(/className="hidden sm:inline"/g) || []).length === 2);
  check('O15 ปุ่มที่ซ่อนข้อความบนมือถือยังมี title บอกชื่อ (ไม่เห็นตัวหนังสือแต่ยังรู้ว่าปุ่มอะไร)',
    /title="เปิดบิลของเคสนี้[\s\S]{0,300}?hidden sm:inline/.test(banner)
    && /title="โหมดมือเลอะ[\s\S]{0,300}?hidden sm:inline/.test(banner));
  check('O16 ป้ายในแถบสถานะยัง truncate บนจอแคบ (ชื่อลูกค้า/ทะเบียนยาว ๆ ไม่ดันปุ่มตกแถว)',
    banner.includes('max-w-[120px] sm:max-w-[220px]') && banner.includes('truncate'));
  check('O17 ปุ่มในป้ายเป็น type="button" ทุกปุ่ม (กันกดแล้วเผลอ submit ฟอร์ม/รีโหลดหน้า)',
    (banner.match(/type="button"/g) || []).length >= 5 && !/<button\n?\s+onClick=\{onNewCase\}/.test(banner));
}

console.log(`\n📱 ต้นแบบ UI/UX มือถือ (ปุ่มอนุมัติ + ฟอนต์ไทย + สั่นยืนยัน): ${pass} passed, ${failures.length} failed`);
if (failures.length) {
  failures.forEach((f) => console.log(`  ✗ ${f}`));
  process.exit(1);
} else {
  console.log('  ✅ ผ่านครบ — ปุ่มอนุมัติกินช่องคำถามด่วนตามจำนวนปุ่มจริง · กดแล้วคืนแถวเดิม · ปุ่มใหญ่พอสำหรับมือเปียก');
  console.log('  ✅ ฟอนต์ไทย/อังกฤษโฮสต์เองทุกตัว · ทุกสแตก mono/display มีฟอนต์ไทย · ไม่มีชื่อฟอนต์ผี (แบบ Geist Mono เดิม)');
}
