import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import {
  isMascotActivityPending,
  mascotStateForActivity,
  MASCOT_ACTIVITY_ORDER,
  MASCOT_ACTIVITY_PRESENTATION,
  MASCOT_DEFAULT_TRANSITION_MS,
  MASCOT_PENDING_ACTIVITIES,
  MASCOT_SUCCESS_HOLD_MS,
  MASCOT_URGENT_TRANSITION_MS,
  mascotTransitionDuration,
} from '../src/components/mascot/mascot.activity';
import { MASCOT_RUNTIME_DEFAULT_CONFIG } from '../src/components/mascot/mascot.runtime';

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
const expectedPoses = [
  'idle', 'welcome', 'explain', 'think', 'working', 'scanning', 'connecting', 'waiting',
  'success', 'alert', 'error', 'tired_happy',
] as const;
const expectedPoseByActivity = {
  idle: 'idle',
  welcome: 'welcome',
  explain: 'explain',
  think: 'think',
  working: 'working',
  scanning: 'scanning',
  connecting: 'connecting',
  waiting: 'waiting',
  success: 'success',
  alert: 'alert',
  error: 'error',
  tired: 'tired_happy',
  happy: 'tired_happy',
} as const;

assert.deepEqual(MASCOT_ACTIVITY_ORDER, expected, 'all requested mascot activities must be present in display order');
assert.deepEqual(MASCOT_PENDING_ACTIVITIES, ['think', 'working', 'scanning', 'connecting', 'waiting']);
assert.ok(MASCOT_PENDING_ACTIVITIES.every(isMascotActivityPending));
assert.ok(!isMascotActivityPending('success'));
assert.deepEqual(Object.fromEntries(expected.map((activity) => [activity, MASCOT_ACTIVITY_PRESENTATION[activity].pose])), expectedPoseByActivity);
for (const activity of expected) {
  const presentation = MASCOT_ACTIVITY_PRESENTATION[activity];
  assert.ok(presentation.label.length > 0, `${activity} needs a localized visible label`);
  assert.ok((expectedPoses as readonly string[]).includes(presentation.pose), `${activity} must use an existing reviewed pose as fallback`);
  assert.ok(['rest', 'processing', 'waiting', 'static'].includes(presentation.motion));
}

assert.equal(MASCOT_DEFAULT_TRANSITION_MS, 300);
assert.equal(MASCOT_URGENT_TRANSITION_MS, 160);
assert.equal(MASCOT_SUCCESS_HOLD_MS, 2_600);
assert.equal(mascotTransitionDuration('idle'), 260);
assert.equal(mascotTransitionDuration('welcome'), 340);
assert.equal(mascotTransitionDuration('alert'), 160);
assert.equal(mascotTransitionDuration('error'), 160);
assert.equal(mascotStateForActivity('tired'), 'tired_happy');
assert.equal(mascotStateForActivity('happy'), 'tired_happy');
assert.equal(MASCOT_RUNTIME_DEFAULT_CONFIG.global.exitMs, 200);
assert.equal(MASCOT_RUNTIME_DEFAULT_CONFIG.states.success.returnTo, 'idle');

const assetRoot = 'src/assets/images/mascot/rcmb-12poses';
const assetFiles = readdirSync(assetRoot).filter((name) => name.endsWith('.webp'));
assert.equal(assetFiles.length, expectedPoses.length, 'the app bundle must include all 12 separate reviewed RCMB pose assets');
for (const pose of expectedPoses) {
  const filename = `rcmb_${pose}.webp`;
  assert.ok(assetFiles.includes(filename), `${pose} pose should have a transparent WebP asset`);
  const bytes = readFileSync(`${assetRoot}/${filename}`);
  assert.equal(bytes.toString('ascii', 0, 4), 'RIFF', `${filename} must be a RIFF image`);
  assert.equal(bytes.toString('ascii', 8, 12), 'WEBP', `${filename} must be WebP`);
  assert.equal(bytes.toString('ascii', 12, 16), 'VP8X', `${filename} must use an extended WebP header with alpha support`);
  assert.ok(bytes[20] & 0x10, `${filename} must preserve transparency`);
  const width = 1 + bytes[24] + (bytes[25] << 8) + (bytes[26] << 16);
  const height = 1 + bytes[27] + (bytes[28] << 8) + (bytes[29] << 16);
  assert.deepEqual([width, height], [1024, 1024], `${filename} must share the 1024×1024 canvas for stable crossfades`);
}

const logo = readFileSync('src/assets/logo.ts', 'utf8');
const poseMapSource = logo.match(/export const RCMB_MASCOT_POSES = \{([\s\S]*?)\} as const/)?.[1] || '';
const poseMapKeys = [...poseMapSource.matchAll(/^\s*(\w+):\s*rcmb\w+/gm)].map((match) => match[1]);
assert.deepEqual(poseMapKeys, expectedPoses, 'the shared logo module must export every canonical pose exactly once and in order');
assert.equal((logo.match(/\.\/images\/mascot\/rcmb-12poses\/rcmb_[\w]+\.webp/g) || []).length, expectedPoses.length,
  'all 12 assets must be imported into the application bundle');

const overlay = readFileSync('src/components/mascot/MascotOverlay.tsx', 'utf8');
assert.match(overlay, /MASCOT_SUCCESS_HOLD_MS/, 'success should return to idle after its configured hold');
assert.match(overlay, /MASCOT_ACTIVITY_PRESENTATION\[activity\]/, 'runtime activity must select the canonical pose presentation');
assert.match(overlay, /poseOverride \?\? activityPresentation\.pose/, 'explicit demo overrides must not replace runtime activity selection');
assert.match(overlay, /Object\.entries\(poses\)/, 'overlay must build render layers from the shared 12-pose map');
assert.match(overlay, /opacity: layer\.pose && layer\.pose !== activePose \? 0 : 1/, 'all pose layers must crossfade to the active pose');
assert.match(overlay, /transitionDuration: `\$\{Math\.round\(/, 'pose crossfades must use per-state enter/exit timings and speed');
assert.match(overlay, /runtimeConfig\.global\.preloadAll \|\| key === activePose/, 'preloadAll config controls whether every pose layer is mounted');
assert.match(overlay, /data-activity=\{activity\}/, 'runtime activity must be exposed for status/CSS');
assert.match(overlay, /data-state=\{runtimeState\}/, 'canonical runtime state must be exposed for logs/CSS');
assert.match(overlay, /data-animation=\{stateConfig\.animation\}/, 'configured animation token must reach the presentation layer');
assert.match(overlay, /activityLabel=\{activityPresentation\.label\}/, 'state labels should come from runtime config');
assert.match(overlay, /data-pose=\{pose\}/, 'the selected canonical pose must be exposed for status/CSS');
assert.match(overlay, /data-motion=\{activityPresentation\.motion\}/, 'motion must follow the selected activity');
assert.match(overlay, /maxHeight=\{bubbleMaxH\}/, 'bubble max-height must stay within the computed viewport space');

const app = readFileSync('src/App.tsx', 'utf8');
assert.match(app, /poses=\{RCMB_MASCOT_POSES\}/, 'the live app must pass all RCMB poses to MascotOverlay');
assert.match(app, /activity=\{mascotActivity\}/, 'the live app must pass its runtime activity to MascotOverlay');
assert.match(app, /runtimeSnapshot=\{mascotRuntimeSnapshot\}/, 'the live overlay receives the P3 runtime config/timing snapshot');
assert.match(app, /activityLabel=\{mascotActivityLabel\}/, 'the full chat panel uses the same configured state label');
assert.match(app, /requestMascotActivity\(hasAiMediaToAnalyze \? 'scanning' : canConnectRemotely \? 'connecting' : 'working'/,
  'chat starts with scan/connect/work feedback based on the actual request');
assert.match(app, /requestMascotActivity\('waiting', requestId, 'chat-request-waiting'\)/, 'slow pending requests transition into waiting');
assert.match(app, /meta\.mediaAnalyzed === false[\s\S]{0,60}\? 'alert'/, 'a media-analysis limitation uses the alert activity');
assert.match(app, /displayChunk\.trim\(\) \? 'explain' : 'working'/, 'streamed answer text changes the mascot to explain');
assert.match(app, /requestMascotActivity\('success', requestId, 'chat-request-success'\)/, 'successful chat completion uses the success pose');
assert.match(app, /requestMascotActivity\('error', requestId, 'chat-request-error'\)/, 'failed chat requests use the error pose');
assert.match(app, /mascotRuntimeSnapshot\.state[\s\S]{0,90}\? mascotActivityForState/, 'live activity reflects the runtime state and once-hold return');
assert.match(app, /mascotRequestIdRef\.current === requestId/, 'stale requests must not overwrite the current activity');
assert.match(app, /resetMascotRuntime\('new-chat'\)/, 'new chat clears the prior runtime state');
assert.doesNotMatch(app, /companionSrc=|companionVariant=/, 'RCMB keeps one locked identity instead of swapping in a second character');

const css = readFileSync('src/components/mascot/mascot.css', 'utf8');
for (const state of expectedPoses) {
  const animation = MASCOT_RUNTIME_DEFAULT_CONFIG.states[state].animation;
  assert.ok(css.includes(`data-animation='${animation}'`), `${state} config animation ${animation} must have a CSS presentation`);
}
assert.match(css, /mascot-processing-breathe/, 'processing animation should be a small breathing motion');
assert.match(css, /mascot-wait-breathe/, 'waiting animation should be slow and restrained');
assert.match(css, /mascot-status-glide/, 'busy status should have a restrained activity cue');
assert.match(css, /mascot-success-pop/, 'success should use a brief, restrained confirmation motion');
assert.match(css, /mascot-alert-shake/, 'alert gets the short Phase 3 warning shake');
assert.match(css, /mascot-error-shake/, 'error gets its separate short Phase 3 shake');
assert.match(css, /data-animation='working-type'/, 'state-specific motion presets are config-selectable');
assert.match(css, /prefers-reduced-motion:\s*reduce/, 'all mascot motion must respect reduced-motion settings');
assert.match(css, /\.mascot-panel\s+\*/, 'the full chat panel must also disable motion for reduced-motion users');
assert.match(css, /mascot-character\[data-motion='static'\]/, 'static mode suppresses ambient animation before configured one-shot alerts');

console.log(`RCMB mascot activity: ${expected.length} activities mapped to ${expectedPoses.length} transparent 1024×1024 poses with live chat transitions and reduced-motion support — PASS`);
