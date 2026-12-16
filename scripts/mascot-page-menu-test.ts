import assert from 'node:assert/strict';
import React, { act, useState } from 'react';
import { JSDOM } from 'jsdom';
import { MascotBubble } from '../src/components/mascot/MascotBubble';
import {
  createMascotPageMenuActions,
  findMascotPageRoot,
  getVisibleMascotPageControls,
} from '../src/components/mascot/mascot.pageMenu';
import type { MascotBubbleProps } from '../src/components/mascot/mascot.types';

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
const { window } = dom;
Object.defineProperties(globalThis, {
  window: { configurable: true, value: window },
  document: { configurable: true, value: window.document },
  navigator: { configurable: true, value: window.navigator },
  HTMLElement: { configurable: true, value: window.HTMLElement },
  Node: { configurable: true, value: window.Node },
  Event: { configurable: true, value: window.Event },
  MouseEvent: { configurable: true, value: window.MouseEvent },
  IS_REACT_ACT_ENVIRONMENT: { configurable: true, value: true },
});

// jsdom intentionally has no layout engine; model visible controls with a non-zero box and
// let the browser's computed CSS visibility checks decide which ones should be excluded.
window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
  const hiddenByTest = this.getAttribute('data-test-zero-size') === 'true';
  return new window.DOMRect(0, 0, hiddenByTest ? 0 : 120, hiddenByTest ? 0 : 32);
};

const { createRoot } = await import('react-dom/client');
const doc = window.document;
doc.body.innerHTML = `
  <main id="dashboard-root">
    <button id="dashboard-action" aria-label="Dashboard action">Dashboard</button>
  </main>
  <section id="inventory-modal" class="fixed inset-0" role="dialog" aria-modal="true" aria-label="Inventory">
    <div id="live-control-host"></div>
    <button id="delete-record" aria-label="Delete record">Delete</button>
    <button id="hidden-style" aria-label="Hidden option" style="visibility: hidden">Hidden</button>
    <button id="transparent" aria-label="Transparent option" style="opacity: 0">Transparent</button>
    <button id="display-none" aria-label="Not displayed" style="display: none">Hidden</button>
    <button id="zero-box" aria-label="No layout box" data-test-zero-size="true">Hidden</button>
    <button id="disabled-button" aria-label="Disabled option" disabled>Disabled</button>
    <button id="aria-disabled-button" aria-label="Aria disabled option" aria-disabled="true">Disabled</button>
    <div aria-hidden="true"><button id="hidden-parent" aria-label="Hidden parent option">Hidden</button></div>
    <div inert><button id="inert-parent" aria-label="Inert parent option">Inactive</button></div>
  </section>
  <section id="hidden-modal" role="dialog" aria-modal="true" style="display: none">
    <button aria-label="Hidden modal action">Hidden</button>
  </section>
  <section id="aria-hidden-modal" role="dialog" aria-modal="true" aria-hidden="true">
    <button aria-label="Aria-hidden modal action">Hidden</button>
  </section>
  <div class="mascot-root"><button aria-label="Mascot-only control">Mascot</button></div>
`;

const modal = doc.getElementById('inventory-modal') as HTMLElement;
let actionFired = 0;
function LivePageControl({ version }: { version: number }) {
  return React.createElement('button', {
    key: version,
    id: 'open-stock',
    'data-testid': 'open-stock',
    'aria-label': 'Open stock settings',
    onClick: () => { actionFired += 1; },
  }, 'Open');
}
const pageControlRoot = createRoot(doc.getElementById('live-control-host') as HTMLElement);
await act(async () => {
  pageControlRoot.render(React.createElement(LivePageControl, { version: 0 }));
});

assert.equal(findMascotPageRoot(doc), modal, 'selects the topmost visible app dialog rather than the dashboard or mascot');
assert.deepEqual(
  getVisibleMascotPageControls(modal, doc).map((control) => control.id),
  ['open-stock', 'delete-record'],
  'only live, visible, enabled controls are eligible; hidden, disabled, and mascot controls are excluded',
);

const safeActions = createMascotPageMenuActions(modal, { doc });
assert.deepEqual(safeActions.map((action) => action.label), ['Open stock settings'],
  'the page menu excludes destructive and hidden controls');

// The page can rerender while the chat is generating its reply. Keep 12 safe controls to
// assert the documented 8-action cap without relying on source-text checks.
for (let index = 0; index < 12; index += 1) {
  const button = doc.createElement('button');
  button.id = `safe-${index}`;
  button.setAttribute('aria-label', `Open tool ${index}`);
  button.addEventListener('click', () => { actionFired += 1; });
  modal.append(button);
}
assert.equal(createMascotPageMenuActions(modal, { doc }).length, 8, 'at most eight safe shortcuts are offered');

const mount = doc.createElement('div');
mount.className = 'mascot-root';
doc.body.append(mount);
let visibleActionsAtOpen = 0;

const bubbleProps: Omit<MascotBubbleProps, 'pageMenuActions' | 'onOpenPageMenu' | 'onClosePageMenu'> = {
  name: 'RCMB',
  focusTitle: 'คลังอะไหล่',
  message: 'เลือกฟังก์ชันที่ต้องการ',
  accent: 'normal',
  isBusy: false,
  inputValue: '',
  onInputChange: () => {},
  onSend: () => {},
  muted: true,
  onToggleMute: () => {},
  onMinimize: () => {},
  onHide: () => {},
  side: 'left',
  tail: 'none',
};

function MascotPageMenuHarness() {
  const [actions, setActions] = useState<MascotBubbleProps['pageMenuActions']>([]);
  const openPageMenu = () => {
    const pageRoot = findMascotPageRoot(doc);
    const nextActions = createMascotPageMenuActions(pageRoot, {
      doc,
      onActionRun: () => setActions([]),
    });
    visibleActionsAtOpen = nextActions.length;
    setActions(nextActions);
  };

  return React.createElement(MascotBubble, {
    ...bubbleProps,
    onOpenPageMenu: openPageMenu,
    pageMenuActions: actions,
    onClosePageMenu: () => setActions([]),
  });
}

const reactRoot = createRoot(mount);
await act(async () => {
  reactRoot.render(React.createElement(MascotPageMenuHarness));
});

const openMenuButton = mount.querySelector<HTMLButtonElement>('button[aria-label="แสดงเมนูของหน้าปัจจุบัน"]');
assert.ok(openMenuButton, 'the floating mascot renders its page-menu opener');
await act(async () => {
  openMenuButton.click();
});
assert.equal(visibleActionsAtOpen, 8, 'the rendered mascot menu contains the live, safe shortcuts');

const shortcutButton = mount.querySelector<HTMLButtonElement>('section[aria-label="คีย์ลัดของหน้าปัจจุบัน"] .grid button');
assert.ok(shortcutButton && shortcutButton.textContent?.includes('Open stock settings'),
  'the page action is rendered as a real clickable mascot button');

// Reproduce the failure: the original code captured this exact HTMLElement, then silently
// returned once React replaced it. The action should resolve the equivalent live control.
const staleControl = doc.getElementById('open-stock') as HTMLButtonElement;
await act(async () => {
  pageControlRoot.render(React.createElement(LivePageControl, { version: 1 }));
});
const replacementControl = doc.getElementById('open-stock') as HTMLButtonElement;
assert.equal(staleControl.isConnected, false, 'the simulated React rerender detached the original page control');
assert.notEqual(replacementControl, staleControl, 'React mounted a fresh equivalent button in the same page');

await act(async () => {
  shortcutButton.click();
});
assert.equal(actionFired, 1, 'clicking the mascot shortcut activates the current replacement control exactly once');
assert.equal(mount.querySelector('section[aria-label="คีย์ลัดของหน้าปัจจุบัน"]'), null,
  'the shortcut list closes after the action runs');

await act(async () => {
  reactRoot.unmount();
  pageControlRoot.unmount();
});
dom.window.close();
console.log('✅ Mascot page-menu behavior tests passed (dialog scoping, visibility/safety filters, 8-action cap, and live click after rerender).');
