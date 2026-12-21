// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import type { DeepReadonly, PositionDto } from '@klenwriter/editor-sdk';
import type { WritingPositionKey, WritingPositionToken } from './types.js';
import { type DomView, domRegionLimits } from './view.js';
import { fields, ownConfiguration } from './ownership.js';
import { isDomRefusal } from './refusal.js';
import { edgeGeometry } from './selection-geometry.js';

type TextPosition = Extract<PositionDto, { kind: 'text' }>;
export type WritingLocation = Omit<WritingPositionToken, 'digest'>;

export function writingKey(input: WritingPositionKey): WritingPositionKey | null {
  try {
    const key = fields(input);
    const valid = (v: unknown): v is string => typeof v === 'string' && v.length <= 256 && v.trim().length > 0;
    if (Object.keys(key).length !== 2 || !valid(key.chapterId) || !valid(key.canonicalRevision)) return null;
    return ownConfiguration({chapterId:key.chapterId, canonicalRevision:key.canonicalRevision});
  } catch { return null; }
}

export function writingToken(input: unknown): WritingPositionToken | null {
  try {
    const data = fields(input);
    const {format, path, offset, affinity, digest} = data;
    if (Object.keys(data).length !== 5 || format !== 'writing-position/1'
      || !Array.isArray(path) || path.length === 0 || path.length > domRegionLimits.depth
      || typeof offset !== 'number' || !Number.isSafeInteger(offset) || offset < 0 || Object.is(offset,-0)
      || affinity !== 'before' && affinity !== 'after'
      || typeof digest !== 'string' || !/^[0-9a-f]{64}$/.test(digest)) return null;
    const indices = ownConfiguration(path);
    if (indices.some(index => typeof index !== 'number' || index >= domRegionLimits.nodes)) return null;
    return {format,path:indices,offset,affinity,digest};
  } catch { return null; }
}

/** Hash a closed tuple followed by native canonical bytes. The host authenticates stored records. */
export async function writingDigest(key: WritingPositionKey, location: WritingLocation, canonical: string): Promise<string> {
  const header = [location.format,key.chapterId,key.canonicalRevision,location.path,location.offset,location.affinity];
  const bytes = new TextEncoder().encode(JSON.stringify(header) + '\n' + canonical);
  const digest = await crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2,'0')).join('');
}

export function writingLocation(view: DomView, root: string, point: DeepReadonly<TextPosition>): WritingLocation | null {
  const path: number[] = [];
  let node = view.geometryRow(point.node)?.view;
  while (node?.parent) {
    if (path.length === domRegionLimits.depth) return null;
    const parent = view.geometryRow(node.parent)?.view;
    if (!parent) return null;
    const index = parent.children.indexOf(node.id);
    if (index < 0) return null;
    path.push(index);
    node = parent;
  }
  if (node?.id !== root || path.length === 0) return null;
  return {format:'writing-position/1', path:Object.freeze(path.reverse()), offset:point.offset, affinity:point.affinity};
}

/** Conservative presentation check across neighboring runs. Rust still admits each edit. */
function graphemeBoundary(view: DomView, children: readonly string[], index: number, offset: number): boolean {
  const text = (i: number) => view.geometryRow(children[i])?.view.text;
  let start = index, units = offset;
  while (start > 0) {
    const previous = text(start-1);
    if (previous == null) break;
    units += previous.length;
    start--;
  }
  const parts: string[] = [];
  for (let i=start; i<children.length; i++) {
    const part = text(i);
    if (part == null) break;
    parts.push(part);
  }
  const run = parts.join('');
  if (units === 0 || units === run.length) return true;
  try {
    return new Intl.Segmenter(undefined,{granularity:'grapheme'}).segment(run).containing(units)?.index === units;
  } catch { return false; }
}

export function writingPoint(view: DomView, root: string, location: WritingLocation): TextPosition | null {
  let row = view.geometryRow(root);
  if (!row?.outer.isConnected) return null;
  for (const index of location.path) {
    if (index >= row.view.children.length) return null;
    const child = view.geometryRow(row.view.children[index]);
    if (!child || child.view.parent !== row.view.id || child.outer !== row.content.childNodes[index]) return null;
    row = child;
  }
  const {offset,affinity} = location;
  const parent = row.view.parent && view.geometryRow(row.view.parent)?.view;
  if (!parent || parent.primitive !== 'text_block' || row.view.text === null) return null;
  const point: TextPosition = {kind:'text',node:row.view.id,offset,affinity};
  if (isDomRefusal(view.domPoint(point)) || !graphemeBoundary(view,parent.children,location.path.at(-1)!,offset)) return null;
  return point;
}

export function revealWritingPosition(host: HTMLElement): void {
  const browser = host.ownerDocument.getSelection();
  if (!browser?.isCollapsed || browser.rangeCount !== 1 || !host.contains(browser.focusNode)) return;
  const range = browser.getRangeAt(0);
  range.startContainer.parentElement?.scrollIntoView({block:'nearest', inline:'nearest', behavior:'instant'});
  // A single formatted span can be taller than its scrollport. Reveal the actual line.
  const geometry = edgeGeometry(host,range.startContainer);
  if (!geometry) return;
  const caret = range.getBoundingClientRect(), {clip,scroller} = geometry;
  if (caret.height > 0 && (caret.top < clip.top || caret.bottom > clip.bottom)) {
    scroller.scrollTop += (caret.top + caret.bottom - clip.top - clip.bottom) * 0.5;
  }
}
