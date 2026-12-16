import assert from 'node:assert/strict';
import {
  createMascotRuntimeConfig,
  MASCOT_RUNTIME_DEFAULT_CONFIG,
  MASCOT_RUNTIME_SCENARIOS,
  MASCOT_RUNTIME_STATES,
  MascotRuntime,
  type MascotScenarioMap,
} from '../src/components/mascot/mascot.runtime';
import { computeMascotBubbleLayout, mascotBubbleWidth } from '../src/components/mascot/mascot.layout';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  assert.equal(MASCOT_RUNTIME_STATES.length, 12, 'Phase 3 exposes exactly 12 canonical runtime states');
  assert.deepEqual(MASCOT_RUNTIME_STATES, [
    'idle', 'welcome', 'explain', 'think', 'working', 'scanning', 'connecting', 'waiting',
    'success', 'alert', 'error', 'tired_happy',
  ]);
  assert.deepEqual(
    Object.fromEntries(MASCOT_RUNTIME_STATES.map((state) => [state, MASCOT_RUNTIME_DEFAULT_CONFIG.states[state].priority])),
    { idle: 1, welcome: 3, explain: 4, think: 4, working: 5, scanning: 7, connecting: 7, waiting: 2, success: 6, alert: 9, error: 9, tired_happy: 1 },
  );
  assert.equal(MASCOT_RUNTIME_DEFAULT_CONFIG.global.enterMs, 300);
  assert.equal(MASCOT_RUNTIME_DEFAULT_CONFIG.global.exitMs, 200);
  assert.deepEqual(Object.keys(MASCOT_RUNTIME_SCENARIOS).sort(), ['ecu-retry', 'ecu-success']);
  assert.deepEqual(MASCOT_RUNTIME_SCENARIOS['ecu-success'].map((step) => step.state),
    ['welcome', 'working', 'scanning', 'connecting', 'waiting', 'success', 'idle']);
  assert.deepEqual(MASCOT_RUNTIME_SCENARIOS['ecu-retry'].map((step) => step.state),
    ['scanning', 'alert', 'error', 'connecting', 'scanning', 'success', 'idle']);
  assert.equal(MASCOT_RUNTIME_DEFAULT_CONFIG.states.welcome.mode, 'once-hold');
  assert.equal(MASCOT_RUNTIME_DEFAULT_CONFIG.states.success.holdMs, 2600);
  assert.equal(MASCOT_RUNTIME_DEFAULT_CONFIG.states.alert.enterMs, 160);
  assert.equal(MASCOT_RUNTIME_DEFAULT_CONFIG.states.error.enterMs, 160);

  const overridden = createMascotRuntimeConfig({
    global: { speed: 1.5 },
    states: { success: { holdMs: 2750, tint: '#f5b544' }, alert: { enterMs: 175 } },
  });
  assert.equal(overridden.global.speed, 1.5);
  assert.equal(overridden.states.success.holdMs, 2750);
  assert.equal(overridden.states.success.tint, '#f5b544');
  assert.equal(overridden.states.alert.enterMs, 175);
  assert.equal(createMascotRuntimeConfig({ states: { success: { tint: 'url(javascript:alert(1))' } } }).states.success.tint, null,
    'unsafe CSS tint values are ignored');

  const stateChanges: Array<{ from: string | null; to: string; reason: string }> = [];
  const logs: Array<{ type: string; from: string | null; to: string | null; accepted: boolean }> = [];
  const runtime = new MascotRuntime({
    onStateChange: (event) => stateChanges.push({ from: event.from, to: event.to, reason: event.reason }),
    onLog: (event) => logs.push({ type: event.type, from: event.from, to: event.to, accepted: event.accepted }),
  });

  for (const state of MASCOT_RUNTIME_STATES) {
    runtime.reset(`test-reset:${state}`);
    assert.equal(runtime.setState('idle', {}, 'test-background'), true);
    assert.equal(runtime.setState(state, { source: 'test' }, `test-state:${state}`), true, `${state} should be reachable through the API`);
    assert.equal(runtime.getSnapshot().state, state);
  }

  runtime.reset('priority-test');
  assert.equal(runtime.setState('scanning', { source: 'manual' }, 'priority-test'), true);
  assert.equal(runtime.setState('think', { source: 'lower-priority' }, 'priority-test'), false,
    'a new lower-priority request must be blocked while a higher-priority state is active');
  assert.equal(runtime.getSnapshot().state, 'scanning');
  assert.equal(logs.at(-1)?.type, 'blocked');
  assert.equal(logs.at(-1)?.accepted, false);
  assert.equal(runtime.setState('alert', { source: 'manual' }, 'priority-test'), true, 'priority 9 alert preempts scanning');
  assert.equal(runtime.setState('success', { source: 'manual' }, 'priority-test'), false, 'success cannot preempt an active alert');
  assert.equal(runtime.setState('error', { source: 'manual' }, 'priority-test'), true, 'alert and error may replace one another at the same priority');

  runtime.reset('background-test');
  assert.equal(runtime.setState('scanning', { source: 'device', flowId: 'device-1' }, 'background-test'), true);
  assert.equal(runtime.setState('waiting', { source: 'device', flowId: 'device-1' }, 'background-test'), true,
    'a matching task can move from scanning into lower-priority waiting');
  assert.equal(runtime.setState('alert', { source: 'manual' }, 'background-test'), true);
  assert.equal(runtime.setState('connecting', { source: 'device' }, 'background-test'), false,
    'alert remains terminal while its once-hold is visible');

  runtime.reset('payload-test');
  let stateCount = stateChanges.length;
  assert.equal(runtime.setState('scanning', { source: 'ecu', flowId: 'ecu-1', progress: 0.2 }, 'payload-test'), true);
  assert.equal(runtime.setState('scanning', { source: 'ecu', flowId: 'ecu-1', progress: 1.4 }, 'progress-update'), true);
  assert.equal(runtime.getSnapshot().payload.progress, 1);
  assert.equal(stateChanges.length, stateCount + 1, 'same-state progress updates do not emit fake state transitions');
  assert.equal(logs.at(-1)?.type, 'payload');
  assert.equal(runtime.setState('explain', { source: 'ecu', flowId: 'ecu-1' }, 'same-flow-continuation'), true,
    'a continuation carrying the active flow ID may change work phases');
  assert.equal(runtime.getSnapshot().state, 'explain');

  const holdRuntime = new MascotRuntime({
    config: { states: { welcome: { holdMs: 20, returnTo: 'previous' } } },
  });
  assert.equal(holdRuntime.setState('waiting', {}, 'hold-setup'), true);
  assert.equal(holdRuntime.setState('welcome', {}, 'hold-start'), true);
  assert.equal(holdRuntime.getSnapshot().mode, 'once-hold');
  await wait(45);
  assert.equal(holdRuntime.getSnapshot().state, 'waiting', 'once-hold returns to the configured previous state');

  const successHoldRuntime = new MascotRuntime({ config: { states: { success: { holdMs: 20 } } } });
  assert.equal(successHoldRuntime.setState('explain', {}, 'success-hold-setup'), true);
  assert.equal(successHoldRuntime.setState('success', {}, 'success-hold-start'), true);
  await wait(45);
  assert.equal(successHoldRuntime.getSnapshot().state, 'idle', 'success returns to the configured idle state after its hold');

  const fastScenarios: MascotScenarioMap = {
    'ecu-success': [
      { state: 'welcome', delayMs: 0 },
      { state: 'working', delayMs: 8 },
      { state: 'scanning', delayMs: 8 },
      { state: 'connecting', delayMs: 8 },
      { state: 'waiting', delayMs: 8 },
      { state: 'success', delayMs: 8 },
      { state: 'idle', delayMs: 8 },
    ],
    'ecu-retry': [
      { state: 'scanning', delayMs: 0 },
      { state: 'alert', delayMs: 8 },
      { state: 'error', delayMs: 8 },
      { state: 'connecting', delayMs: 8 },
      { state: 'scanning', delayMs: 8 },
      { state: 'success', delayMs: 8 },
      { state: 'idle', delayMs: 8 },
    ],
  };
  const scenarioRuntime = new MascotRuntime({
    config: {
      states: {
        welcome: { holdMs: 3 },
        success: { holdMs: 3 },
        alert: { holdMs: 3 },
        error: { holdMs: 3 },
      },
    },
    scenarios: fastScenarios,
  });

  assert.equal(scenarioRuntime.runScenario('ecu-success'), true);
  await wait(100);
  assert.equal(scenarioRuntime.getSnapshot().state, 'idle');
  const successScenarioStates = scenarioRuntime.getSnapshot().events
    .filter((event) => (event.type === 'state' || event.type === 'payload') && event.scenario === 'ecu-success')
    .map((event) => event.to);
  assert.deepEqual(successScenarioStates, ['welcome', 'working', 'scanning', 'connecting', 'waiting', 'success', 'idle'],
    'success scenario runs through all steps without the prototype token-cancellation bug');
  assert.ok(scenarioRuntime.getSnapshot().events.some((event) => event.type === 'scenario-completed' && event.scenario === 'ecu-success'));

  assert.equal(scenarioRuntime.runScenario('ecu-retry'), true);
  await wait(100);
  assert.equal(scenarioRuntime.getSnapshot().state, 'idle');
  const retryScenarioStates = scenarioRuntime.getSnapshot().events
    .filter((event) => (event.type === 'state' || event.type === 'payload') && event.scenario === 'ecu-retry')
    .map((event) => event.to);
  assert.deepEqual(retryScenarioStates, ['scanning', 'alert', 'error', 'connecting', 'scanning', 'success', 'idle']);

  const cancelRuntime = new MascotRuntime({
    scenarios: {
      'manual-interrupt-test': [
        { state: 'welcome', delayMs: 0 },
        { state: 'working', delayMs: 60 },
        { state: 'idle', delayMs: 60 },
      ],
    },
    config: { states: { welcome: { holdMs: 500 } } },
  });
  assert.equal(cancelRuntime.runScenario('manual-interrupt-test'), true);
  await wait(5);
  assert.equal(cancelRuntime.setState('scanning', { source: 'user', flowId: 'new-command' }, 'manual-command'), true);
  await wait(90);
  assert.equal(cancelRuntime.getSnapshot().state, 'scanning', 'manual input stops future queued scenario steps');
  assert.ok(cancelRuntime.getSnapshot().events.some((event) => event.type === 'scenario-cancelled'));

  runtime.setSpeed(3);
  assert.equal(runtime.getSnapshot().speed, 2, 'setSpeed is clamped to the supported 0.4×–2× range');
  assert.equal(runtime.getSnapshot().config.global.speed, 2, 'runtime config reflects the active speed');
  assert.ok(stateChanges.length > 12);
  assert.ok(logs.some((event) => event.type === 'blocked' && event.from === 'scanning' && event.to === 'think'));

  const desktopBubble = computeMascotBubbleLayout({
    viewportWidth: 1440,
    viewportHeight: 900,
    charLeft: 1260,
    charTop: 660,
    charWidth: 140,
    charHeight: 190,
    right: 20,
    bottom: 20,
  });
  assert.equal(mascotBubbleWidth(1440), 380, 'desktop bubble widens to 380px for readable answer/action content');
  assert.equal(desktopBubble.width, 380);
  assert.equal(desktopBubble.placement, 'left');
  assert.equal(desktopBubble.left, 872);
  assert.ok(desktopBubble.maxHeight >= 700 && desktopBubble.maxHeight <= 884);
  assert.equal(mascotBubbleWidth(1024), 340, 'tablet bubble uses an intermediate width');
  assert.equal(mascotBubbleWidth(390), 264, 'mobile keeps the compact bubble width');
  assert.equal(mascotBubbleWidth(240), 216, 'narrow viewports retain side gutters');

  runtime.destroy();
  holdRuntime.destroy();
  successHoldRuntime.destroy();
  scenarioRuntime.destroy();
  cancelRuntime.destroy();

  console.log('RCMB Phase 3 runtime: 12 states, priority/payload rules, once-hold, scenarios, manual interruption, config, event log, and desktop bubble sizing — PASS');
}

void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
