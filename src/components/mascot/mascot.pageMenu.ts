import type { MascotBubbleProps } from './mascot.types';

export const MASCOT_PAGE_CONTROL_SELECTOR = 'button, a[href], [role="button"], [role="tab"]';
export const MASCOT_BLOCKED_PAGE_ACTION = /ลบ|ยกเลิกบิล|บันทึก|ส่งข้อมูล|ยืนยัน|ชำระ|ปิดงาน|ออกจากระบบ|รีเซ็ต|คืนค่า|นำเข้า|ส่งออก|แฟลช|เขียนทับ|อนุมัติ|เพิ่ม|สร้าง|แก้ไข|ส่ง|ปรับใช้|delete|remove|cancel(?:\s+invoice)?|save|submit|confirm|payment|checkout|log\s*out|logout|reset|restore|import|export|flash|write|overwrite|approve|authorize|refund|void|create|update|edit|apply|send|publish|post|upload/i;

export type MascotPageMenuAction = NonNullable<MascotBubbleProps['pageMenuActions']>[number];

function isActuallyVisible(element: HTMLElement, doc: Document): boolean {
  if (!element.isConnected) return false;
  const view = doc.defaultView;
  if (view) {
    for (let ancestor: HTMLElement | null = element; ancestor; ancestor = ancestor.parentElement) {
      const style = view.getComputedStyle(ancestor);
      if (style.display === 'none' || style.visibility === 'hidden' || Number.parseFloat(style.opacity || '1') <= 0.01) {
        return false;
      }
    }
  }
  const rect = element.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

/** Prefer the currently visible app dialog, otherwise scope to its topmost visible full-screen layer. */
export function findMascotPageRoot(doc: Document = document): ParentNode {
  const isPageLayer = (element: HTMLElement) =>
    !element.closest('.mascot-root, .mascot-panel, [aria-hidden="true"], [inert]')
    && isActuallyVisible(element, doc);

  const dialogs = Array.from(doc.querySelectorAll<HTMLElement>('[role="dialog"], [aria-modal="true"]'))
    .filter(isPageLayer);
  if (dialogs.length > 0) return dialogs[dialogs.length - 1];

  const fullScreenLayers = Array.from(doc.querySelectorAll<HTMLElement>('div.fixed.inset-0'))
    .filter(isPageLayer);
  return fullScreenLayers[fullScreenLayers.length - 1] || doc.body;
}

/** Read only live, visible, enabled controls so hidden/stale modal actions are never offered. */
export function getVisibleMascotPageControls(root: ParentNode, doc: Document = document): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(MASCOT_PAGE_CONTROL_SELECTOR)).filter((control) =>
    isActuallyVisible(control, doc)
    && !control.closest('.mascot-root')
    && !control.closest('[aria-hidden="true"], [inert]')
    && !control.matches(':disabled')
    && control.getAttribute('aria-disabled') !== 'true',
  );
}

export function getMascotPageControlLabel(control: HTMLElement): string {
  return (
    control.getAttribute('aria-label')
    || control.getAttribute('title')
    || control.innerText
    || control.textContent
    || ''
  ).replace(/\s+/g, ' ').trim().slice(0, 72);
}

/**
 * Stable semantic identity for re-finding a target after React rerenders the page while AI builds the menu.
 * It intentionally does not depend on the original HTMLElement reference or its connected state.
 */
export function getMascotPageControlKey(control: HTMLElement): string {
  return JSON.stringify({
    id: control.id || '',
    testId: control.getAttribute('data-testid') || '',
    tag: control.tagName.toLowerCase(),
    role: control.getAttribute('role') || '',
    label: getMascotPageControlLabel(control),
    href: control.getAttribute('href') || '',
    name: control.getAttribute('name') || '',
    type: control.getAttribute('type') || '',
  });
}

/** Resolve the same occurrence when several visible controls have identical labels and attributes. */
export function findMatchingMascotPageControl<T>(
  controls: readonly T[],
  keyFor: (control: T) => string,
  targetKey: string,
  occurrence = 0,
): T | null {
  let matchIndex = 0;
  for (const control of controls) {
    if (keyFor(control) !== targetKey) continue;
    if (matchIndex === occurrence) return control;
    matchIndex += 1;
  }
  return null;
}

interface CreateMascotPageMenuActionsOptions {
  doc?: Document;
  onActionRun?: () => void;
  isContextCurrent?: () => boolean;
}

/**
 * Build safe shortcuts from visible controls. At activation time, resolve the target again from the live page:
 * React may replace a button while the assistant is preparing its response, leaving a captured DOM reference stale.
 */
export function createMascotPageMenuActions(
  initialRoot: ParentNode,
  { doc = document, onActionRun, isContextCurrent = () => true }: CreateMascotPageMenuActionsOptions = {},
): MascotPageMenuAction[] {
  const controls = getVisibleMascotPageControls(initialRoot, doc);
  const occurrences = new Map<string, number>();
  const actions: MascotPageMenuAction[] = [];

  for (const control of controls) {
    const label = getMascotPageControlLabel(control);
    if (!label || MASCOT_BLOCKED_PAGE_ACTION.test(label)) continue;

    const targetKey = getMascotPageControlKey(control);
    const occurrence = occurrences.get(targetKey) || 0;
    occurrences.set(targetKey, occurrence + 1);
    const kind = control.matches('a[href]')
      ? 'เปิดลิงก์'
      : control.getAttribute('role') === 'tab'
        ? 'เปลี่ยนแท็บ'
        : 'เปิดฟังก์ชัน';

    actions.push({
      id: `page-action-${actions.length}-${label}`,
      label,
      kind,
      onRun: () => {
        if (!isContextCurrent()) {
          onActionRun?.();
          return;
        }

        const currentRoot = findMascotPageRoot(doc);
        const currentControls = getVisibleMascotPageControls(currentRoot, doc);
        const target = findMatchingMascotPageControl(currentControls, getMascotPageControlKey, targetKey, occurrence);
        if (!target) return;

        const currentLabel = getMascotPageControlLabel(target);
        if (!currentLabel || MASCOT_BLOCKED_PAGE_ACTION.test(currentLabel)) return;

        target.click();
        onActionRun?.();
      },
    });

    if (actions.length === 8) break;
  }

  return actions;
}
