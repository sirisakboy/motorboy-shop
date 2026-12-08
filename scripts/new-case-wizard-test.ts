import assert from 'node:assert/strict';
import fs from 'node:fs';

const source = fs.readFileSync('src/components/NewCaseModal.tsx', 'utf8');
for (const step of [1, 2, 3, 4]) {
  assert.ok(source.includes(`{intakeStep === ${step} && (`), `step ${step} must render independently`);
  assert.ok(source.includes(`data-intake-step="${step}"`), `step ${step} must have one card root`);
}
assert.ok(source.includes('ขั้นตอน {intakeStep} / 4'), 'progress must show current step');
assert.ok(source.includes('setIntakeStep((step) => (Math.max(1, step - 1)'), 'back must move one step');
assert.ok(source.includes('setIntakeStep((step) => (Math.min(4, step + 1)'), 'next must move one step');
assert.ok(source.includes('setIntakeStep(1);'), 'new intake must begin at step one');
assert.ok(source.includes('ตรวจทานข้อมูลรับรถ'), 'final step must review intake data');
assert.ok(source.includes("customerName || 'ลูกค้าหน้าร้าน'"), 'review must show customer');
assert.ok(source.includes("symptoms || 'ตรวจเช็คตามระยะและบำรุงรักษาทั่วไป'"), 'review must show symptoms or fallback');
assert.ok(source.includes('onClick={handleStartWithInvoice}') && source.includes('onClick={handleStartWithAI}'), 'existing final actions must remain');
assert.ok(source.includes('min-h-12'), 'navigation targets must be at least 48px');
assert.ok(source.includes("setMileage('');") && source.includes("setSymptoms('');"), 'new intake must clear stale mileage and symptoms');
console.log('New case step-card wizard: 4 steps, single-card rendering, back/next, review, reset and touch targets — PASS');
