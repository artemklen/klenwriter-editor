// SPDX-License-Identifier: LicenseRef-MITNC-1.0

// Decorative references only. Never hand DOM nodes or command authority to an icon provider.
const sprite = /^(?:\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.svg)?#[A-Za-z_][A-Za-z0-9_.:-]*$/;
const svgNamespace = 'http://www.w3.org/2000/svg';
const labels = new WeakMap<HTMLElement, Text>();

/** Snapshot optional host data once. A refused decoration still leaves a normal text action. */
export function actionIcons(value: unknown, document: Document): ReadonlyMap<string, string> {
  const icons = new Map<string, string>();
  if (!value || typeof value !== 'object') return icons;
  try {
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) return icons;
    const keys = Reflect.ownKeys(value);
    if (keys.length > 256) return icons;
    for (const key of keys) {
      if (typeof key !== 'string' || !key.length || key.length > 128) continue;
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor?.enumerable || !('value' in descriptor)) continue;
      const ref = descriptor.value;
      if (typeof ref !== 'string' || ref.length > 512 || !sprite.test(ref)) continue;
      if (ref.startsWith('#')) {
        icons.set(key, ref);
      } else if (/^https?:/.test(document.URL)) {
        // Resolve at the document's origin, even on pages with a foreign <base>.
        icons.set(key, new URL(ref, document.URL).href);
      }
    }
  } catch {
    // An unreadable record must not prevent mounting the editor.
    icons.clear();
  }
  return icons;
}

/** Called only when creating a control. Refreshes reuse the SVG and the text node. */
export function bindActionIcon(target: HTMLElement, id: string, icons?: ReadonlyMap<string, string>): void {
  const href = icons?.get(id);
  if (!href) return;
  const doc = target.ownerDocument;
  const svg = doc.createElementNS(svgNamespace, 'svg');
  svg.setAttribute('class', 'kw-ui-icon');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '18');
  svg.setAttribute('height', '18');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.setAttribute('pointer-events', 'none');
  const use = doc.createElementNS(svgNamespace, 'use');
  use.setAttribute('href', href);
  svg.append(use);
  const text = doc.createTextNode('');
  labels.set(target, text);
  target.classList.add('kw-ui-has-icon');
  target.append(svg, text);
}

export function setActionLabel(target: HTMLElement, label: string): void {
  const text = labels.get(target);
  if (!text) {
    if (target.textContent !== label) target.textContent = label;
    return;
  }
  if (text.data === label) return;
  text.data = label;
  // Slash options have a separate label span and an accessible refusal reason.
  if (target.localName === 'button') {
    target.title = label;
    target.setAttribute('aria-label', label);
  }
}
