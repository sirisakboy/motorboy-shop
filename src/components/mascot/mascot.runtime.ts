import type { MascotPose } from './mascot.types';

/** Canonical RCMB Phase 3 state IDs. Semantic `tired`/`happy` activities map to `tired_happy`. */
export type MascotRuntimeState = MascotPose;
export type MascotRuntimeMode = 'loop' | 'once-hold';
export type MascotReturnTarget = MascotRuntimeState | 'previous' | null;

export interface MascotRuntimePayload {
  source?: string;
  progress?: number;
  message?: string;
  retries?: number;
  /** Same-flow updates may move between lower-priority work states without allowing a new request to do so. */
  flowId?: string;
  [key: string]: unknown;
}

export interface MascotRuntimeStateConfig {
  labelTH: string;
  labelEN: string;
  priority: number;
  mode: MascotRuntimeMode;
  holdMs: number;
  animation: string;
  enterMs: number;
  exitMs: number;
  /** null/undefined on a once-hold state means return to its previous state, or idle if none exists. */
  returnTo: MascotReturnTarget;
  tint: string | null;
}

export interface MascotRuntimeGlobalConfig {
  enterMs: number;
  exitMs: number;
  speed: number;
  preloadAll: boolean;
  stageAnchor: 'center-bottom';
}

export interface MascotRuntimeConfig {
  global: MascotRuntimeGlobalConfig;
  states: Record<MascotRuntimeState, MascotRuntimeStateConfig>;
}

export type MascotRuntimeConfigInput = {
  global?: Partial<MascotRuntimeGlobalConfig>;
  states?: Partial<Record<MascotRuntimeState, Partial<MascotRuntimeStateConfig>>>;
};

export interface MascotRuntimeStateChange {
  from: MascotRuntimeState | null;
  to: MascotRuntimeState;
  priority: number;
  reason: string;
  payload: MascotRuntimePayload;
  enterMs: number;
  exitMs: number;
}

export type MascotRuntimeEventType =
  | 'state'
  | 'payload'
  | 'blocked'
  | 'unknown-state'
  | 'scenario-started'
  | 'scenario-completed'
  | 'scenario-cancelled'
  | 'reset'
  | 'speed';

/** Structured, bounded event log for QA and future Studio integrations. */
export interface MascotRuntimeEvent {
  id: number;
  at: number;
  type: MascotRuntimeEventType;
  from: MascotRuntimeState | null;
  to: MascotRuntimeState | null;
  priority?: number;
  reason: string;
  payload: MascotRuntimePayload;
  accepted: boolean;
  message: string;
  scenario?: string;
}

export interface MascotRuntimeSnapshot {
  state: MascotRuntimeState | null;
  previousState: MascotRuntimeState | null;
  priority: number;
  payload: MascotRuntimePayload;
  mode: MascotRuntimeMode | null;
  holdMs: number;
  enterMs: number;
  exitMs: number;
  speed: number;
  tint: string | null;
  config: MascotRuntimeConfig;
  events: readonly MascotRuntimeEvent[];
}

export interface MascotScenarioStep {
  state: MascotRuntimeState;
  /** Delay before this step; the first step normally uses zero. */
  delayMs: number;
  payload?: MascotRuntimePayload;
}

export type MascotScenarioMap = Record<string, readonly MascotScenarioStep[]>;

export interface MascotRuntimeOptions {
  config?: MascotRuntimeConfigInput;
  onStateChange?: (event: MascotRuntimeStateChange) => void;
  onLog?: (event: MascotRuntimeEvent) => void;
  /** Test/host extension point; supplied definitions override the same built-in scenario IDs. */
  scenarios?: MascotScenarioMap;
  now?: () => number;
  setTimeout?: (callback: () => void, delayMs: number) => ReturnType<typeof setTimeout>;
  clearTimeout?: (timer: ReturnType<typeof setTimeout>) => void;
}

export const MASCOT_RUNTIME_STATES: readonly MascotRuntimeState[] = [
  'idle', 'welcome', 'explain', 'think', 'working', 'scanning', 'connecting', 'waiting',
  'success', 'alert', 'error', 'tired_happy',
];

const defaultState = (
  labelTH: string,
  labelEN: string,
  priority: number,
  mode: MascotRuntimeMode,
  holdMs: number,
  animation: string,
  enterMs: number,
  exitMs: number,
  returnTo: MascotReturnTarget = null,
): MascotRuntimeStateConfig => ({
  labelTH,
  labelEN,
  priority,
  mode,
  holdMs,
  animation,
  enterMs,
  exitMs,
  returnTo,
  tint: null,
});

/** Runtime defaults derived from RCMB-P3's Phase 3 config example and timing table. */
export const MASCOT_RUNTIME_DEFAULT_CONFIG: MascotRuntimeConfig = {
  global: {
    enterMs: 300,
    exitMs: 200,
    speed: 1,
    preloadAll: true,
    stageAnchor: 'center-bottom',
  },
  states: {
    idle: defaultState('พร้อมใช้งาน', 'Idle', 1, 'loop', 0, 'idle-bob', 260, 200),
    welcome: defaultState('ทักทาย', 'Welcome', 3, 'once-hold', 2400, 'welcome-wave', 340, 200, 'previous'),
    explain: defaultState('อธิบาย', 'Explain', 4, 'loop', 0, 'explain-sway', 260, 200),
    think: defaultState('กำลังคิด', 'Think', 4, 'loop', 0, 'think-tilt', 260, 200),
    working: defaultState('กำลังประมวลผล', 'Working', 5, 'loop', 0, 'working-type', 260, 200),
    scanning: defaultState('กำลังตรวจสอบ', 'Scanning', 7, 'loop', 0, 'scanning-sweep', 260, 200),
    connecting: defaultState('กำลังเชื่อมต่อ', 'Connecting', 7, 'loop', 0, 'connect-pulse', 260, 200),
    waiting: defaultState('รอการตอบสนอง', 'Waiting', 2, 'loop', 0, 'waiting-breath', 240, 200),
    success: defaultState('สำเร็จ', 'Success', 6, 'once-hold', 2600, 'success-pop', 340, 220, 'idle'),
    alert: defaultState('แจ้งเตือน', 'Alert', 9, 'once-hold', 2000, 'alert-shake', 160, 180, 'idle'),
    error: defaultState('เกิดข้อผิดพลาด', 'Error', 9, 'once-hold', 2400, 'error-shake', 160, 180, 'idle'),
    tired_happy: defaultState('พักผ่อน/ดีใจ', 'Tired/Happy', 1, 'loop', 0, 'tired-sway', 280, 220),
  },
};

/** P3 scenarios are deliberately sequenced as privileged flows so their own lower-priority next steps can proceed. */
export const MASCOT_RUNTIME_SCENARIOS: MascotScenarioMap = {
  'ecu-success': [
    { state: 'welcome', delayMs: 0, payload: { source: 'studio' } },
    { state: 'working', delayMs: 2500, payload: { source: 'ecu', message: 'preparing remap session' } },
    { state: 'scanning', delayMs: 1500, payload: { source: 'ecu', progress: 0.6 } },
    { state: 'connecting', delayMs: 2000, payload: { source: 'ecu', message: 'handshake' } },
    { state: 'waiting', delayMs: 2500, payload: { source: 'ecu', progress: 0.9 } },
    { state: 'success', delayMs: 1600, payload: { source: 'ecu', message: 'remap complete' } },
    { state: 'idle', delayMs: 2600, payload: { source: 'studio' } },
  ],
  'ecu-retry': [
    { state: 'scanning', delayMs: 0, payload: { source: 'ecu', progress: 0.4 } },
    { state: 'alert', delayMs: 2000, payload: { source: 'ecu', message: 'device not responding' } },
    { state: 'error', delayMs: 2100, payload: { source: 'ecu', retries: 1 } },
    { state: 'connecting', delayMs: 2500, payload: { source: 'ecu', retries: 2, message: 'retry handshake' } },
    { state: 'scanning', delayMs: 1800, payload: { source: 'ecu', progress: 0.8 } },
    { state: 'success', delayMs: 1600, payload: { source: 'ecu', message: 'remap complete after retry' } },
    { state: 'idle', delayMs: 2600, payload: { source: 'studio' } },
  ],
};

const BACKGROUNDABLE_STATES = new Set<MascotRuntimeState>(['idle', 'waiting', 'tired_happy']);
const TERMINAL_STATES = new Set<MascotRuntimeState>(['success', 'alert', 'error']);
const MAX_EVENT_LOG = 100;
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const isState = (value: unknown): value is MascotRuntimeState =>
  typeof value === 'string' && (MASCOT_RUNTIME_STATES as readonly string[]).includes(value);

function safeTint(value: unknown): string | null {
  if (value == null || value === '') return null;
  if (typeof value !== 'string') return null;
  const color = value.trim();
  const safeColorPattern = /^(#[\da-f]{3,8}|(?:rgb|hsl)a?\([\d\s.,%+-]+\)|[a-z]{1,24})$/i;
  return safeColorPattern.test(color) ? color : null;
}

function normalizeConfig(input: MascotRuntimeConfigInput = {}): MascotRuntimeConfig {
  const globalInput = input.global ?? {};
  const global: MascotRuntimeGlobalConfig = {
    ...MASCOT_RUNTIME_DEFAULT_CONFIG.global,
    ...globalInput,
    enterMs: clamp(isFiniteNumber(globalInput.enterMs) ? globalInput.enterMs : MASCOT_RUNTIME_DEFAULT_CONFIG.global.enterMs, 0, 2000),
    exitMs: clamp(isFiniteNumber(globalInput.exitMs) ? globalInput.exitMs : MASCOT_RUNTIME_DEFAULT_CONFIG.global.exitMs, 0, 2000),
    speed: clamp(isFiniteNumber(globalInput.speed) ? globalInput.speed : MASCOT_RUNTIME_DEFAULT_CONFIG.global.speed, 0.4, 2),
    preloadAll: typeof globalInput.preloadAll === 'boolean' ? globalInput.preloadAll : MASCOT_RUNTIME_DEFAULT_CONFIG.global.preloadAll,
    stageAnchor: 'center-bottom',
  };
  const states = {} as Record<MascotRuntimeState, MascotRuntimeStateConfig>;

  for (const id of MASCOT_RUNTIME_STATES) {
    const defaults = MASCOT_RUNTIME_DEFAULT_CONFIG.states[id];
    const override = input.states?.[id] ?? {};
    const priority = isFiniteNumber(override.priority) ? clamp(Math.round(override.priority), 0, 10) : defaults.priority;
    const mode: MascotRuntimeMode = override.mode === 'once-hold' || override.mode === 'loop' ? override.mode : defaults.mode;
    const holdMs = isFiniteNumber(override.holdMs) ? clamp(Math.round(override.holdMs), 0, 60_000) : defaults.holdMs;
    const enterMs = isFiniteNumber(override.enterMs) ? clamp(Math.round(override.enterMs), 0, 2000) : defaults.enterMs;
    const exitMs = isFiniteNumber(override.exitMs) ? clamp(Math.round(override.exitMs), 0, 2000) : defaults.exitMs;
    const configuredReturn = override.returnTo;
    const returnTo: MascotReturnTarget = configuredReturn === 'previous' || configuredReturn === null
      ? configuredReturn
      : isState(configuredReturn)
      ? configuredReturn
      : defaults.returnTo;

    states[id] = {
      labelTH: typeof override.labelTH === 'string' ? override.labelTH : defaults.labelTH,
      labelEN: typeof override.labelEN === 'string' ? override.labelEN : defaults.labelEN,
      priority,
      mode,
      holdMs,
      animation: typeof override.animation === 'string' && /^[a-z][\w-]{0,40}$/i.test(override.animation)
        ? override.animation
        : defaults.animation,
      enterMs,
      exitMs,
      returnTo,
      tint: override.tint === undefined ? defaults.tint : safeTint(override.tint),
    };
  }

  return { global, states };
}

function shallowEqualPayload(left: MascotRuntimePayload, right: MascotRuntimePayload): boolean {
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  if (leftKeys.length !== rightKeys.length) return false;
  return leftKeys.every((key) => Object.is(left[key], right[key]));
}

function normalizePayload(payload: MascotRuntimePayload = {}): MascotRuntimePayload {
  const normalized: MascotRuntimePayload = { ...payload };
  if (isFiniteNumber(normalized.progress)) normalized.progress = clamp(normalized.progress, 0, 1);
  if (isFiniteNumber(normalized.retries)) normalized.retries = Math.max(0, Math.floor(normalized.retries));
  return normalized;
}

export class MascotRuntime {
  readonly config: MascotRuntimeConfig;

  private readonly onStateChange?: MascotRuntimeOptions['onStateChange'];
  private readonly onLog?: MascotRuntimeOptions['onLog'];
  private readonly scenarios: MascotScenarioMap;
  private readonly now: () => number;
  private readonly schedule: (callback: () => void, delayMs: number) => ReturnType<typeof setTimeout>;
  private readonly unschedule: (timer: ReturnType<typeof setTimeout>) => void;
  private readonly listeners = new Set<() => void>();
  private current: MascotRuntimeState | null = null;
  private previous: MascotRuntimeState | null = null;
  private payload: MascotRuntimePayload = {};
  private speed: number;
  private eventLog: MascotRuntimeEvent[] = [];
  private snapshot: MascotRuntimeSnapshot;
  private eventId = 0;
  private returnTimer: ReturnType<typeof setTimeout> | null = null;
  private returnDeadline: number | null = null;
  private scenarioTimer: ReturnType<typeof setTimeout> | null = null;
  private scenarioName: string | null = null;
  private scenarioToken = 0;
  private scenarioIndex = 0;
  private destroyed = false;

  constructor(options: MascotRuntimeOptions = {}) {
    this.config = normalizeConfig(options.config);
    this.onStateChange = options.onStateChange;
    this.onLog = options.onLog;
    this.scenarios = { ...MASCOT_RUNTIME_SCENARIOS, ...options.scenarios };
    this.now = options.now ?? Date.now;
    this.schedule = options.setTimeout ?? ((callback, delayMs) => setTimeout(callback, delayMs));
    this.unschedule = options.clearTimeout ?? ((timer) => clearTimeout(timer));
    this.speed = this.config.global.speed;
    this.snapshot = this.makeSnapshot();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): MascotRuntimeSnapshot => this.snapshot;

  /** Request a state; new/manual requests cancel scenario playback even if priority later blocks the request. */
  setState = (
    id: MascotRuntimeState,
    payload: MascotRuntimePayload = {},
    reason = 'api',
  ): boolean => {
    if (this.destroyed) return false;
    this.cancelScenario('manual-interrupt');
    return this.transitionTo(id, payload, reason, false);
  };

  /** Start one of the two P3 ECU flows, or a host-supplied scenario with the same step shape. */
  runScenario = (name: string): boolean => {
    if (this.destroyed) return false;
    const steps = this.scenarios[name];
    if (!steps?.length) {
      this.record({
        type: 'unknown-state', from: this.current, to: null, reason: `scenario:${name}`,
        payload: {}, accepted: false, message: `No scenario named "${name}"`, scenario: name,
      });
      return false;
    }

    this.cancelScenario('replaced-by-new-scenario');
    const token = ++this.scenarioToken;
    this.scenarioName = name;
    this.scenarioIndex = 0;
    this.record({
      type: 'scenario-started', from: this.current, to: null, reason: 'runScenario',
      payload: {}, accepted: true, message: `Scenario started: ${name}`, scenario: name,
    });
    this.scheduleScenarioStep(token);
    return true;
  };

  /** Explicit cancellation is also used by UI/manual actions that do not request a new pose. */
  cancelScenario = (reason = 'manual-cancel'): void => {
    if (!this.scenarioName) return;
    const name = this.scenarioName;
    this.scenarioName = null;
    this.scenarioToken += 1;
    if (this.scenarioTimer !== null) this.unschedule(this.scenarioTimer);
    this.scenarioTimer = null;
    this.record({
      type: 'scenario-cancelled', from: this.current, to: this.current, reason,
      payload: { ...this.payload }, accepted: true, message: `Scenario cancelled: ${name}`, scenario: name,
    });
  };

  /** Change global timing speed (0.4×–2×); active once-hold timers are rescaled in place. */
  setSpeed = (multiplier: number): number => {
    if (this.destroyed || !Number.isFinite(multiplier)) return this.speed;
    const oldSpeed = this.speed;
    const nextSpeed = clamp(multiplier, 0.4, 2);
    if (nextSpeed === oldSpeed) return this.speed;

    if (this.returnTimer !== null && this.returnDeadline !== null) {
      const remainingLogicalMs = Math.max(0, (this.returnDeadline - this.now()) * oldSpeed);
      this.unschedule(this.returnTimer);
      this.returnDeadline = this.now() + remainingLogicalMs / nextSpeed;
      this.returnTimer = this.schedule(() => this.finishOnceHold(this.current), remainingLogicalMs / nextSpeed);
    }

    this.speed = nextSpeed;
    this.config.global.speed = nextSpeed;
    this.record({
      type: 'speed', from: this.current, to: this.current, reason: 'setSpeed',
      payload: { speed: nextSpeed }, accepted: true, message: `Runtime speed set to ${nextSpeed}×`,
    });
    return this.speed;
  };

  /** Clear the current state when a host starts a fresh context (not a priority transition). */
  reset = (reason = 'reset'): void => {
    if (this.destroyed) return;
    this.cancelScenario(reason);
    this.clearReturnTimer();
    const from = this.current;
    this.current = null;
    this.previous = null;
    this.payload = {};
    this.record({
      type: 'reset', from, to: null, reason, payload: {}, accepted: true,
      message: from ? `Reset ${from} to no active runtime state` : 'Runtime state reset',
    });
  };

  destroy = (): void => {
    if (this.destroyed) return;
    this.cancelScenario('destroy');
    this.clearReturnTimer();
    this.destroyed = true;
    this.listeners.clear();
  };

  private transitionTo(
    id: MascotRuntimeState,
    payloadInput: MascotRuntimePayload,
    reason: string,
    privileged: boolean,
    scenario?: string,
  ): boolean {
    if (!isState(id)) {
      this.record({
        type: 'unknown-state', from: this.current, to: null, reason,
        payload: normalizePayload(payloadInput), accepted: false, message: `Unknown mascot state: ${String(id)}`,
      });
      return false;
    }

    const payload = normalizePayload(payloadInput);
    const currentConfig = this.current ? this.config.states[this.current] : null;
    const targetConfig = this.config.states[id];
    const sameFlow = !!(
      this.current &&
      !TERMINAL_STATES.has(this.current) &&
      payload.flowId &&
      payload.flowId === this.payload.flowId
    );
    const allowed = privileged || !this.current ||
      BACKGROUNDABLE_STATES.has(this.current) ||
      targetConfig.priority >= (currentConfig?.priority ?? 0) ||
      sameFlow;

    if (!allowed) {
      this.record({
        type: 'blocked', from: this.current, to: id, priority: targetConfig.priority, reason,
        payload, accepted: false,
        message: `Blocked ${id} (p${targetConfig.priority}) while ${this.current} (p${currentConfig?.priority ?? 0}) is active`,
        scenario,
      });
      return false;
    }

    if (this.current === id) {
      if (shallowEqualPayload(this.payload, payload)) return true;
      this.payload = payload;
      this.record({
        type: 'payload', from: id, to: id, priority: targetConfig.priority, reason,
        payload, accepted: true, message: `Updated payload for ${id}`, scenario,
      });
      return true;
    }

    this.clearReturnTimer();
    const from = this.current;
    if (from) this.previous = from;
    this.current = id;
    this.payload = payload;
    const event: MascotRuntimeEvent = {
      id: ++this.eventId,
      at: this.now(),
      type: 'state',
      from,
      to: id,
      priority: targetConfig.priority,
      reason,
      payload,
      accepted: true,
      message: `${from ? `${from} → ` : 'enter '}${id} · ${reason}`,
      ...(scenario ? { scenario } : {}),
    };
    this.publish(event);
    this.safeCall(() => this.onStateChange?.({
      from,
      to: id,
      priority: targetConfig.priority,
      reason,
      payload,
      enterMs: targetConfig.enterMs ?? this.config.global.enterMs,
      exitMs: targetConfig.exitMs ?? this.config.global.exitMs,
    }));

    if (targetConfig.mode === 'once-hold' && targetConfig.holdMs > 0) {
      const delay = targetConfig.holdMs / this.speed;
      this.returnDeadline = this.now() + delay;
      this.returnTimer = this.schedule(() => this.finishOnceHold(id), delay);
    }
    return true;
  }

  private finishOnceHold(expectedState: MascotRuntimeState | null): void {
    if (!expectedState || this.current !== expectedState || this.destroyed) return;
    const config = this.config.states[expectedState];
    this.returnTimer = null;
    this.returnDeadline = null;
    const target = config.returnTo === 'previous'
      ? (this.previous ?? 'idle')
      : (config.returnTo ?? this.previous ?? 'idle');
    this.transitionTo(target, { source: 'runtime', completed: expectedState }, `hold-return:${expectedState}`, true);
  }

  private scheduleScenarioStep(token: number): void {
    if (token !== this.scenarioToken || !this.scenarioName || this.destroyed) return;
    const name = this.scenarioName;
    const steps = this.scenarios[name];
    const step = steps?.[this.scenarioIndex];
    if (!step) {
      this.scenarioName = null;
      this.scenarioToken += 1;
      this.record({
        type: 'scenario-completed', from: this.current, to: this.current, reason: `scenario:${name}`,
        payload: { ...this.payload }, accepted: true, message: `Scenario completed: ${name}`, scenario: name,
      });
      return;
    }

    const runStep = () => {
      this.scenarioTimer = null;
      if (token !== this.scenarioToken || this.scenarioName !== name || this.destroyed) return;
      this.scenarioIndex += 1;
      this.transitionTo(
        step.state,
        { ...(step.payload ?? {}), scenario: name },
        `scenario:${name}#${this.scenarioIndex}`,
        true,
        name,
      );
      if (this.scenarioIndex >= steps.length) {
        this.scenarioName = null;
        this.scenarioToken += 1;
        this.record({
          type: 'scenario-completed', from: this.current, to: this.current, reason: `scenario:${name}`,
          payload: { ...this.payload }, accepted: true, message: `Scenario completed: ${name}`, scenario: name,
        });
        return;
      }
      this.scheduleScenarioStep(token);
    };

    const delay = Math.max(0, isFiniteNumber(step.delayMs) ? step.delayMs : 0) / this.speed;
    if (delay === 0) runStep();
    else this.scenarioTimer = this.schedule(runStep, delay);
  }

  private clearReturnTimer(): void {
    if (this.returnTimer !== null) this.unschedule(this.returnTimer);
    this.returnTimer = null;
    this.returnDeadline = null;
  }

  private makeSnapshot(): MascotRuntimeSnapshot {
    const stateConfig = this.current ? this.config.states[this.current] : null;
    return {
      state: this.current,
      previousState: this.previous,
      priority: stateConfig?.priority ?? 0,
      payload: this.payload,
      mode: stateConfig?.mode ?? null,
      holdMs: stateConfig?.holdMs ?? 0,
      enterMs: stateConfig?.enterMs ?? this.config.global.enterMs,
      exitMs: stateConfig?.exitMs ?? this.config.global.exitMs,
      speed: this.speed,
      tint: stateConfig?.tint ?? null,
      config: this.config,
      events: this.eventLog,
    };
  }

  private record(
    event: Omit<MascotRuntimeEvent, 'id' | 'at'> & Partial<Pick<MascotRuntimeEvent, 'id' | 'at'>>,
  ): void {
    this.publish({ ...event, id: event.id ?? ++this.eventId, at: event.at ?? this.now() });
  }

  private publish(event: MascotRuntimeEvent): void {
    this.eventLog = [...this.eventLog, event].slice(-MAX_EVENT_LOG);
    this.snapshot = this.makeSnapshot();
    this.listeners.forEach((listener) => this.safeCall(listener));
    this.safeCall(() => this.onLog?.(event));
  }

  private safeCall(callback: () => void): void {
    try {
      callback();
    } catch (error) {
      console.error('[MascotRuntime] callback failed:', error);
    }
  }
}

export function createMascotRuntimeConfig(input: MascotRuntimeConfigInput = {}): MascotRuntimeConfig {
  return normalizeConfig(input);
}

export function mascotRuntimeStatePriority(state: MascotRuntimeState, config = MASCOT_RUNTIME_DEFAULT_CONFIG): number {
  return config.states[state].priority;
}
