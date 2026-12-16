import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import {
  MASCOT_CHARACTER_ASPECT,
  mascotCharacterForScreen,
  shouldShowMascotFallbackNotice,
} from '../src/components/mascot/mascot.character';

const feminineScreens = [
  'dashboard', 'inventory', 'invoice', 'new_case', 'customers', 'contacts', 'history',
  'maintenance', 'calendar', 'notebook', 'sync', 'drive', 'memory', 'auth', 'settings',
] as const;
const masculineScreens = ['parts_library', 'valve', 'wiring', 'sound', 'inspector', 'tool_maintenance', 'ev_manual'] as const;

for (const screen of feminineScreens) {
  assert.equal(mascotCharacterForScreen(screen), 'feminine', `${screen} is a routine/light feature`);
}
for (const screen of masculineScreens) {
  assert.equal(mascotCharacterForScreen(screen), 'masculine', `${screen} is a specialist feature`);
}
assert.deepEqual(Object.keys(MASCOT_CHARACTER_ASPECT).sort(), ['feminine', 'masculine']);

assert.equal(shouldShowMascotFallbackNotice({ isOnline: false }), true, 'offline state should show the Local-0.1 notice');
assert.equal(shouldShowMascotFallbackNotice({ isOnline: true, source: 'offline_isan' }), true, 'Local-0.1 source should show the fallback notice');
assert.equal(shouldShowMascotFallbackNotice({ isOnline: true, source: 'offline_fallback' }), true, 'legacy local fallback should show the notice');
assert.equal(shouldShowMascotFallbackNotice({ isOnline: true, notice: 'RESOURCE_EXHAUSTED: token quota exceeded' }), true, 'token/quota exhaustion should show the fallback notice');
assert.equal(shouldShowMascotFallbackNotice({ isOnline: true, notice: 'Token limit reached' }), true, 'a plain token-limit notice should be recognized');
assert.equal(shouldShowMascotFallbackNotice({ isOnline: true, notice: 'โควตาเต็มแล้ว' }), true, 'Thai quota notices should be recognized');
assert.equal(shouldShowMascotFallbackNotice({ isOnline: true, requestFailed: true }), true, 'a failed request should show the warning');
assert.equal(shouldShowMascotFallbackNotice({ isOnline: true, source: 'gemini' }), false, 'healthy online Gemini should not show a fallback warning');
assert.equal(shouldShowMascotFallbackNotice({ isOnline: true, source: 'unknown-provider' }), false, 'unknown source alone should not claim a fallback occurred');

const css = readFileSync('src/components/mascot/mascot.css', 'utf8');
const overlay = readFileSync('src/components/mascot/MascotOverlay.tsx', 'utf8');
const app = readFileSync('src/App.tsx', 'utf8');
assert.match(css, /mascot-anime-breathe/, 'idle breathing animation is present');
assert.match(css, /@keyframes mascot-hair-sway[\s\S]*?translateX\(2px\)/, 'hair layer sways exactly two CSS pixels');
assert.match(css, /mascot-eye-blink/, 'eye blink overlay is present');
assert.match(css, /mascot-idle-stretch 2s[^;]*infinite/, 'idle stretch repeats every two seconds');
assert.match(css, /mascot-hover-once 620ms[^;]*1 both/, 'hover reaction is a one-shot animation');
assert.match(css, /prefers-reduced-motion:\s*reduce/, 'motion preference is respected');
assert.match(app, /const mascotCharacterSrc = RCMB_MASCOT_CHARACTER/, 'the live app keeps the same RCMB identity across states');
assert.match(app, /shouldShowMascotFallbackNotice/, 'fallback status changes warning/notice only');
assert.doesNotMatch(app, /companionSrc=|companionVariant=/, 'the app must not swap in an extra character on fallback');
assert.match(overlay, /activity=\{activity\}/, 'the same activity is passed to the mascot bubble');

for (const path of [
  'src/assets/images/mascot/mascot-feminine.webp',
  'src/assets/images/mascot/mascot-masculine.webp',
]) {
  assert.ok(existsSync(path), `${path} exists`);
  const header = readFileSync(path).toString('ascii', 0, 12);
  assert.equal(header.slice(0, 4), 'RIFF', `${path} is a WebP image`);
  assert.equal(header.slice(8, 12), 'WEBP', `${path} has a WebP signature`);
  assert.ok(statSync(path).size < 150_000, `${path} is optimized for the overlay`);
}

console.log(`Mascot screen metadata, single RCMB identity, fallback notices, supplied assets, and idle motion — PASS (${feminineScreens.length} light screens, ${masculineScreens.length} specialist screens)`);
