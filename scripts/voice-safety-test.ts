import { isVoiceConfirmation } from '../src/lib/voiceEngine';

const cases: Array<[string, boolean]> = [
  ['ตกลง', true], ['โอเค', true], ['ยืนยัน', true], ['เอาเลย', true], ['จัดไป', true],
  ['ไม่ตกลง', false], ['ยังไม่ตกลง', false], ['ไม่ต้องยืนยัน', false],
  ['อย่าเพิ่ง เอาเลย', false], ['ยกเลิก ไม่เอา', false], ['ขอคิดก่อน', false],
  ['ไม่แน่ใจ', false], ['', false], ['ช่วยอธิบายก่อน', false],
];
let failed = 0;
for (const [input, expected] of cases) {
  const actual = isVoiceConfirmation(input);
  if (actual !== expected) { failed++; console.error('FAIL: ' + input + ' expected ' + expected + ', got ' + actual); }
}
console.log('Voice confirmation safety: ' + (cases.length - failed) + '/' + cases.length + ' passed');
if (failed) process.exit(1);
