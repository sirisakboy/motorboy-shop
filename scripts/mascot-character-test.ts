import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import {
  MASCOT_CHARACTER_ASPECT,
  mascotCharacterForScreen,
  shouldShowMascotDuo,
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

assert.equal(shouldShowMascotDuo({ isOnline: false }), true, 'offline state shows both characters');
assert.equal(shouldShowMascotDuo({ isOnline: true, source: 'offline_isan' }), true, 'Local-0.1 fallback shows both characters');
assert.equal(shouldShowMascotDuo({ isOnline: true, source: 'offline_fallback' }), true, 'exhausted AI cascade shows both characters');
assert.equal(shouldShowMascotDuo({ isOnline: true, notice: 'RESOURCE_EXHAUSTED: token quota exceeded' }), true, 'token/quota exhaustion shows both characters');
assert.equal(shouldShowMascotDuo({ isOnline: true, notice: 'Token limit reached' }), true, 'a plain token-limit notice shows both characters');
assert.equal(shouldShowMascotDuo({ isOnline: true, notice: 'โควตาเต็มแล้ว' }), true, 'a Thai quota notice shows both characters');
assert.equal(shouldShowMascotDuo({ isOnline: true, requestFailed: true }), true, 'a failed AI request shows both characters');
assert.equal(shouldShowMascotDuo({ isOnline: true, source: 'workers_ai' }), false, 'online fallback AI does not trigger offline banter');
assert.equal(shouldShowMascotDuo({ isOnline: true, source: 'gemini' }), false, 'healthy primary AI keeps one character');

const css = readFileSync('src/components/mascot/mascot.css', 'utf8');
const overlay = readFileSync('src/components/mascot/MascotOverlay.tsx', 'utf8');
assert.match(css, /mascot-anime-breathe/, 'idle breathing animation is present');
assert.match(css, /@keyframes mascot-hair-sway[\s\S]*?translateX\(2px\)/, 'hair layer sways exactly two CSS pixels');
assert.match(css, /mascot-eye-blink/, 'eye blink overlay is present');
assert.match(css, /mascot-idle-stretch 2s[^;]*infinite/, 'idle stretch repeats every two seconds');
assert.match(css, /mascot-hover-once 620ms[^;]*1 both/, 'hover reaction is a one-shot animation');
assert.match(css, /mascot-duo-banter/, 'offline pair has alternating playful dialogue');
assert.match(css, /prefers-reduced-motion:\s*reduce/, 'motion preference is respected');
assert.match(overlay, /renderFigure\(companionSrc, companionVariant/, 'duet renders the second character');
assert.match(overlay, /AI โหมดสำรอง มีตัวช่วยสองคน/, 'duet state is announced accessibly');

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

console.log(`Mascot character routing, offline duet, supplied assets, and idle motion — PASS (${feminineScreens.length} light screens, ${masculineScreens.length} specialist screens)`);
