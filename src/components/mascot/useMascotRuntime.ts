import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import {
  MascotRuntime,
  type MascotRuntimeConfigInput,
  type MascotRuntimePayload,
  type MascotRuntimeState,
} from './mascot.runtime';

const EMPTY_RUNTIME_CONFIG: MascotRuntimeConfigInput = Object.freeze({});

/** React adapter for the testable RCMB runtime; the engine remains usable without React/DOM. */
export function useMascotRuntime(config: MascotRuntimeConfigInput = EMPTY_RUNTIME_CONFIG) {
  const runtime = useMemo(() => new MascotRuntime({ config }), [config]);
  const snapshot = useSyncExternalStore(runtime.subscribe, runtime.getSnapshot, runtime.getSnapshot);

  // Reset instead of permanently destroying: React StrictMode replays effect cleanup/setup in DEV.
  useEffect(() => () => runtime.reset('react-cleanup'), [runtime]);

  const setState = useCallback(
    (state: MascotRuntimeState, payload?: MascotRuntimePayload, reason?: string) => runtime.setState(state, payload, reason),
    [runtime],
  );

  return {
    runtime,
    snapshot,
    setState,
    runScenario: runtime.runScenario,
    cancelScenario: runtime.cancelScenario,
    setSpeed: runtime.setSpeed,
    reset: runtime.reset,
  };
}
