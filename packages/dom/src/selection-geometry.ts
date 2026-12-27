// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import type { DomPoint, DomView } from './view.js';
export interface VisibleBox { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }
export interface EdgeGeometry { readonly clip: VisibleBox; readonly scroller: HTMLElement; readonly viewportScroller: boolean }

function scrollPadding(value: string, height: number): number {
  if (value.endsWith('px')) return parseFloat(value);
  if (value.endsWith('%')) return parseFloat(value) * height / 100;
  return 0;
}

// Some chapter shells reserve space with scroll-padding, others only paint a
// sticky bar. Test the prospective line at its actual x, without scanning the
// document or relying on the presence of Find. A sticky bar can follow another.
function afterHeaders(host: HTMLElement, port: HTMLElement, caret: DOMRect, top: number, start: number, end: number): number {
  const doc = host.ownerDocument, win = doc.defaultView!;
  for (let bars = 0; bars < 4; bars++) {
    const y = Math.max(caret.top, start);
    if (y >= end) break;
    let hit = doc.elementFromPoint(caret.left, y + 0.5);
    if (!hit || host.contains(hit)) break;
    let bottom = start;
    for (let depth = 0; hit && depth < 16 && !hit.contains(host); depth++, hit = hit.parentElement) {
      const style = win.getComputedStyle(hit);
      // A fixed header can be a sibling of a scrollport at the viewport edge.
      const fixed = style.position === 'fixed';
      if ((!fixed && (style.position !== 'sticky' || !port.contains(hit))) || style.top === 'auto') continue;
      const rect = hit.getBoundingClientRect();
      if (rect.bottom > y && Math.abs(rect.top - (fixed ? 0 : top) - parseFloat(style.top)) <= 1) {
        bottom = Math.max(bottom, rect.bottom);
      }
    }
    if (bottom <= start || bottom + caret.height > end) break;
    start = bottom;
  }
  return start;
}

function scrollDelta(host: HTMLElement, port: HTMLElement, caret: DOMRect, style: CSSStyleDeclaration, top: number, height: number): number {
  const end = top + height - scrollPadding(style.scrollPaddingBottom, height);
  const start = afterHeaders(host, port, caret, top, top + scrollPadding(style.scrollPaddingTop, height), end);
  if (end - start < caret.height) return 0;
  if (caret.top < start) return Math.floor(caret.top - start);
  if (caret.bottom > end) return Math.ceil(caret.bottom - end);
  return 0;
}

/** Restore the browser's vertical reveal for a cancelled, committed insertion.
 * No delayed correction may compete with reading or a subsequent host scroll. */
export function revealInputCaret(host: HTMLElement): void {
  const doc = host.ownerDocument, win = doc.defaultView, browser = doc.getSelection();
  if (!win || !host.isConnected || !doc.hasFocus() || !browser?.isCollapsed
      || browser.rangeCount !== 1 || !host.contains(browser.focusNode)) return;
  const range = browser.getRangeAt(0);
  const node = range.startContainer;
  // An empty paragraph has no text rect. Its placeholder is the new line.
  const next = node.childNodes[range.startOffset];
  const measure = () => {
    const rect = range.getBoundingClientRect();
    return rect.height > 0 ? rect : next instanceof win.HTMLBRElement ? next.getBoundingClientRect() : null;
  };
  const root = doc.documentElement;
  const ports: HTMLElement[] = [];
  let port = node instanceof win.HTMLElement ? node : node.parentElement;
  for (let depth = 0; port && port !== doc.scrollingElement; port = port.parentElement) {
    if (++depth > 32) return;
    if (port.clientHeight <= 0 || port.scrollHeight <= port.clientHeight) continue;
    const style = win.getComputedStyle(port);
    if (style.overflowY !== 'auto' && style.overflowY !== 'scroll') continue;
    ports.push(port);
  }
  ports.push(root);
  // Moving the page can uncover a nested sticky bar that was outside the
  // viewport during the first hit test. Recheck once, in the same input turn.
  for (let pass = 0; pass < 2; pass++) {
    let movedOuter = false;
    for (const current of ports) {
      const caret = measure();
      if (!caret || caret.height <= 0) return;
      const page = current === root;
      const top = page ? win.visualViewport?.offsetTop ?? 0 : current.getBoundingClientRect().top + current.clientTop;
      const height = page ? win.visualViewport?.height ?? root.clientHeight : current.clientHeight;
      const amount = scrollDelta(host, current, caret, win.getComputedStyle(current), top, height);
      if (!amount) continue;
      const target = page ? win : current;
      const before = current.scrollTop;
      target.scrollBy({top:amount,behavior:'instant'});
      if (current !== ports[0] && before !== current.scrollTop) movedOuter = true;
    }
    if (!movedOuter) break;
  }
}

const finite = (r: VisibleBox) => [r.left,r.top,r.right,r.bottom].every(Number.isFinite) && r.right > r.left && r.bottom > r.top;
const intersect = (a: VisibleBox,b: VisibleBox): VisibleBox => ({left:Math.max(a.left,b.left),top:Math.max(a.top,b.top),right:Math.min(a.right,b.right),bottom:Math.min(a.bottom,b.bottom)});
/** Rectangle-only browser correspondence. No model traversal or layout simulation. */
export function edgeGeometry(host: HTMLElement,start?: Node): EdgeGeometry | null {
  const doc=host.ownerDocument, win=doc.defaultView; if (!win || !host.isConnected) return null;
  const visual=win.visualViewport;
  let clip: VisibleBox={left:visual?.offsetLeft ?? 0,top:visual?.offsetTop ?? 0,right:(visual?.offsetLeft ?? 0)+(visual?.width ?? doc.documentElement.clientWidth),bottom:(visual?.offsetTop ?? 0)+(visual?.height ?? doc.documentElement.clientHeight)};
  if(start && start!==host && !host.contains(start))return null;
  let scroller: HTMLElement | null=null, ancestor: HTMLElement | null=start instanceof win.HTMLElement?start:start?.parentElement ?? host, count=0;
  while (ancestor) {
    if (++count>32) return null;
    const style=win.getComputedStyle(ancestor);
    if (style.writingMode!=='horizontal-tb' || style.getPropertyValue('zoom') && !['1','normal'].includes(style.getPropertyValue('zoom'))) return null;
    if (style.scrollBehavior==='smooth' || style.transform!=='none' || style.perspective!=='none' || style.clipPath!=='none' || style.getPropertyValue('mask-image') && style.getPropertyValue('mask-image')!=='none') return null;
    const cropX=style.overflowX!=='visible', cropY=style.overflowY!=='visible';
    if (cropX || cropY) {
      if ([style.borderTopLeftRadius,style.borderTopRightRadius,style.borderBottomLeftRadius,style.borderBottomRightRadius].some(value=>value.split(' ').some(v=>parseFloat(v)!==0))) return null;
      const rect=ancestor.getBoundingClientRect(), box={left:rect.left+ancestor.clientLeft,top:rect.top+ancestor.clientTop,right:rect.left+ancestor.clientLeft+ancestor.clientWidth,bottom:rect.top+ancestor.clientTop+ancestor.clientHeight};
      if (!finite(box)) return null;
      clip=intersect(clip,{left:cropX?box.left:clip.left,right:cropX?box.right:clip.right,top:cropY?box.top:clip.top,bottom:cropY?box.bottom:clip.bottom});
    }
    if (!scroller && ['auto','scroll'].includes(style.overflowY) && ancestor.scrollHeight>ancestor.clientHeight) scroller=ancestor;
    ancestor=ancestor.parentElement;
  }
  if (!finite(clip)) return null;
  const viewportScroller=!scroller;
  scroller ??= doc.scrollingElement instanceof win.HTMLElement ? doc.scrollingElement : doc.documentElement;
  return {clip,scroller,viewportScroller};
}
export function caretVisible(doc: Document,point: DomPoint,clip: VisibleBox): boolean {
  try {
    const range=doc.createRange();range.setStart(point.node,point.offset);range.collapse(true);
    const rects=range.getClientRects();
    for (let i=0;i<rects.length;i++) {
      const r=rects[i];
      if ([r.left,r.top,r.right,r.bottom,r.height].every(Number.isFinite) && r.height>0 && r.width>=0 && r.left>=clip.left-.5 && r.right<=clip.right+.5 && r.top>=clip.top-.5 && r.bottom<=clip.bottom+.5) return true;
    }
  } catch { /* A missing native caret is unsupported, never a guessed glyph. */ }
  return false;
}
/** One actual browser hit, checked against owned scalar correspondence and clipping. */
export function ownedCaretHit(host: HTMLElement,view: DomView,x: number,y: number,geometry: EdgeGeometry): DomPoint | null {
  if (!Number.isFinite(x) || !Number.isFinite(y) || x<geometry.clip.left || x>geometry.clip.right || y<geometry.clip.top || y>geometry.clip.bottom) return null;
  const doc=host.ownerDocument;
  const hitDoc=doc as Document & {caretPositionFromPoint?: (x:number,y:number)=>{offsetNode:Node;offset:number}|null;caretRangeFromPoint?: (x:number,y:number)=>Range|null};
  let point: DomPoint | null=null;
  try {
    if (hitDoc.caretPositionFromPoint) {const caret=hitDoc.caretPositionFromPoint(x,y);if(caret)point={node:caret.offsetNode,offset:caret.offset};}
    else {const range=hitDoc.caretRangeFromPoint?.(x,y);if(range)point={node:range.startContainer,offset:range.startOffset};}
  } catch { return null; }
  if (!point || !host.contains(point.node)) return null;
  const model=view.textPosition(point.node,point.offset),actual=edgeGeometry(host,point.node);
  return model && !('status' in model) && actual && actual.scroller===geometry.scroller && caretVisible(doc,point,actual.clip)?point:null;
}
/** At most eight actual browser hits; every returned point has a wholly visible caret. */
export function visibleEdgeHit(host: HTMLElement,view: DomView,geometry: EdgeGeometry,x: number,direction: -1|1): DomPoint | null {
  const {clip}=geometry;
  const boundedX=Math.max(clip.left+.5,Math.min(clip.right-.5,x));
  for (const inset of [.5,8,16,24,32,40,48,64]) {
    const y=direction===1?clip.bottom-inset:clip.top+inset;
    if (y<clip.top || y>clip.bottom) continue;
    const point=ownedCaretHit(host,view,boundedX,y,geometry);
    if(point)return point;
  }
  return null;
}
