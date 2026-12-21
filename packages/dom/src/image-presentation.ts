// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import type { DomPresentation } from './types.js';

/** Resolve once, before setting src, so later changes to <base> cannot retarget the request. */
export function resolveImageUrl(value: string, baseURI: string, origin: string | undefined): string | null {
  if (!value || value.length > 16384 || value.trim() !== value || /[\u0000-\u001f\u007f\\]/u.test(value) || value.startsWith('//')) return null;
  try {
    if (/^https:\/\/[^/]/i.test(value)) return new URL(value).href;
    if (/^[a-z][a-z0-9+.-]*:/i.test(value)) return null;
    const relative = new URL(value, baseURI);
    return (relative.protocol === 'https:' || relative.protocol === 'http:') && relative.origin === origin
      ? relative.href : null;
  } catch { return null; }
}

export function createImagePresentation(host: HTMLElement, write: (change: () => void) => void) {
  const doc = host.ownerDocument;
  const fallbacks = new WeakMap<EventTarget, () => void>();
  let listening = false;
  function failed(event: Event) {
    const target = event.target;
    if (!target) return;
    const replace = fallbacks.get(target);
    if (replace) {
      fallbacks.delete(target);
      write(replace);
    }
  }
  return {
    create({ src, alt }: NonNullable<DomPresentation['image']>): HTMLElement {
      const fallback = doc.createElement('div');
      fallback.className = 'editor-media-placeholder';
      fallback.contentEditable = 'false';
      if (alt) {
        fallback.setAttribute('role', 'group');
        fallback.setAttribute('aria-label', alt.trim() ? alt : 'Media placeholder');
      }
      const url = resolveImageUrl(src, doc.baseURI, doc.location?.origin);
      if (!url) return fallback;
      const image = doc.createElement('img');
      image.className = 'editor-media-image';
      image.contentEditable = 'false';
      image.draggable = false;
      image.alt = alt;
      if (!listening) {
        host.addEventListener('error', failed, true);
        listening = true;
      }
      fallbacks.set(image, () => image.replaceWith(fallback));
      image.src = url;
      return image;
    },
    listeners: () => Number(listening),
    destroy() {
      host.removeEventListener('error', failed, true);
      listening = false;
    },
  };
}
