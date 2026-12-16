# RCMB Phase 3 Runtime (MotorBoy integration)

The app keeps one RCMB identity and loads the reviewed 12-pose map from `src/assets/logo.ts`. The older semantic activities `tired` and `happy` both resolve to the canonical runtime state and image `tired_happy`.

## Runtime API

`src/components/mascot/mascot.runtime.ts` is a DOM-free state controller, so it can be exercised in Node tests and embedded by other hosts. The React adapter in `useMascotRuntime.ts` publishes snapshots to the live `App` / `MascotOverlay`.

```ts
const runtime = new MascotRuntime({
  config: {
    global: { speed: 1, preloadAll: true },
    states: { success: { holdMs: 2600, tint: '#f5b544' } },
  },
  onStateChange: (event) => console.info(event.from, event.to, event.reason, event.payload),
  onLog: (event) => console.info(event),
});

runtime.setState('scanning', { source: 'ecu', progress: 0 }, 'user-action');
runtime.runScenario('ecu-success'); // or 'ecu-retry'
runtime.setSpeed(1.2);
```

`setState` returns whether a state request was accepted. State changes, progress payload updates, blocked requests, scenario start/completion/cancellation, resets, and speed changes are recorded as structured events. The snapshot retains the latest 100 events. Once-hold states return to their configured target; `previous` returns to the prior state, or `idle` if no prior state exists. Production success/alert/error states are configured to settle back to `idle`; `welcome` returns to its previous state.

## Priority and flow rules

Default priority tiers follow the Phase 3 spec: alert/error 9; scanning/connecting 7; success 6; working 5; explain/think 4; welcome 3; waiting 2; idle/tired_happy 1. `idle`, `waiting`, and `tired_happy` are backgroundable. A new lower-priority request is rejected and logged. Updates with the same `flowId` may advance a non-terminal chat flow between its work states; they cannot bypass an active success, alert, or error hold. Scenario steps use a private privileged transition path so the documented ECU sequence can move between priority tiers. A new public/manual state request cancels an active scenario before priority is evaluated.

## Motion, assets, and responsive bubble

Pose images are all mounted eagerly by default for crossfade/preload and use fixed square canvases, so switching pose does not resize the stage. `global.preloadAll` can disable mounting inactive pose layers. State config drives priority, loop/once-hold mode, hold/enter/exit time, label, animation token, tint, and global speed. Reduced-motion CSS still disables all mascot animation and transitions.

The floating bubble uses a 380 px target width on desktop (`>=1280px`), 340 px on tablet (`>=640px`), and 264 px on mobile, capped to retain 12 px viewport gutters. Its max height is limited to the actually available viewport space rather than forcing a minimum that could clip off-screen.

## Verification

Run `npm run test:mascot-runtime` for priority, progress updates, once-hold, both ECU scenarios, manual interruption, config/tint validation, event logs, and desktop bubble dimensions. Also run `npm run test:mascot-activity`, `npm run test:ux`, `npm run lint`, and `npm run build` for the integrated app.

Physical-device 60 fps measurement and the Phase 5 target-device responsive review remain unverified; this integration only establishes the app-side runtime and static responsive sizing rules.
