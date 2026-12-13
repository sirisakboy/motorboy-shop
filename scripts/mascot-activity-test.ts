import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  isMascotActivityPending,
  MASCOT_ACTIVITY_ORDER,
  MASCOT_ACTIVITY_PRESENTATION,
  MASCOT_PENDING_ACTIVITIES,
} from '../src/components/mascot/mascot.activity';

const expected = [
  'idle',
  'welcome',
  'explain',
  'think',
  'working',
  'scanning',
  'connecting',
  'waiting',
  'success',
  'alert',
  'error',
  'tired',
  'happy',
] as const;
const availablePoses = new Set(['idle', 'explain', 'think', 'alert', 'tired', 'happy']);

assert.deepEqual(MASCOT_ACTIVITY_ORDER, expected, 'all requested mascot activities must be present in display order');
assert.deepEqual(MASCOT_PENDING_ACTIVITIES, ['think', 'working', 'scanning', 'connecting', 'waiting']);
assert.ok(MASCOT_PENDING_ACTIVITIES.every(isMascotActivityPending));
assert.ok(!isMascotActivityPending('success'));
for (const activity of expected) {
  const presentation = MASCOT_ACTIVITY_PRESENTATION[activity];
  assert.ok(presentation.label.length > 0, `${activity} needs a localized visible label`);
  assert.ok(availablePoses.has(presentation.pose), `${activity} must use an existing reviewed pose as fallback`);
  assert.ok(['rest', 'processing', 'waiting', 'static'].includes(presentation.motion));
}

assert.equal(MASCOT_ACTIVITY_PRESENTATION.welcome.pose, 'happy');
assert.equal(MASCOT_ACTIVITY_PRESENTATION.working.pose, 'think');
assert.equal(MASCOT_ACTIVITY_PRESENTATION.scanning.pose, 'think');
assert.equal(MASCOT_ACTIVITY_PRESENTATION.connecting.pose, 'think');
assert.equal(MASCOT_ACTIVITY_PRESENTATION.waiting.pose, 'idle');
assert.equal(MASCOT_ACTIVITY_PRESENTATION.success.pose, 'happy');
assert.equal(MASCOT_ACTIVITY_PRESENTATION.alert.pose, 'alert');
assert.equal(MASCOT_ACTIVITY_PRESENTATION.error.pose, 'alert');
assert.equal(MASCOT_ACTIVITY_PRESENTATION.tired.pose, 'tired');
assert.equal(MASCOT_ACTIVITY_PRESENTATION.happy.pose, 'happy');

const css = readFileSync('src/components/mascot/mascot.css', 'utf8');
assert.match(css, /mascot-processing-breathe/, 'processing animation should be a small breathing motion');
assert.match(css, /mascot-status-glide/, 'busy status should have a restrained activity cue');
assert.match(css, /prefers-reduced-motion:\s*reduce/, 'all mascot motion must respect reduced-motion settings');
assert.match(css, /\.mascot-panel\s+\*/, 'the full chat panel must also disable motion for reduced-motion users');
assert.match(css, /mascot-character\[data-motion='static'\]/, 'alert/error poses should not shake or bounce');

console.log(`RCMB mascot activity: ${expected.length} states mapped to ${availablePoses.size} reviewed poses with reduced-motion support — PASS`);
