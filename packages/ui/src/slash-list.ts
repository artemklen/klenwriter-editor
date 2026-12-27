// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import { bindActionIcon, setActionLabel } from './action-icons.js';
export interface SlashListItem {
  readonly id:string;readonly label:string;readonly available:boolean;readonly reason:string;
}
interface Option {readonly element:HTMLDivElement;readonly label:HTMLSpanElement;readonly reason:HTMLSpanElement}
/** Literal presentation only; these option identities never authorize commands. */
export class SlashList {
  readonly container:HTMLDivElement;readonly element:HTMLDivElement;
  #options=new Map<string,Option>();#owned=new WeakMap<Node,string>();
  #active:HTMLElement|null=null;#serial=0;#empty:HTMLDivElement;#destroyed=false;
  constructor(readonly document:Document,readonly prefix:string,private readonly icons:ReadonlyMap<string,string>){
    this.container=document.createElement('div');this.container.id=`${prefix}-popup`;
    this.container.className='kw-ui-popup kw-ui-slash';this.container.hidden=true;
    this.element=document.createElement('div');this.element.id=`${prefix}-list`;
    this.element.className='kw-ui-slash-list';this.element.setAttribute('role','listbox');this.container.append(this.element);
    this.#empty=document.createElement('div');this.#empty.className='kw-ui-reason';this.#empty.setAttribute('role','status');
  }
  update(items:readonly SlashListItem[],activeId:string|null,label:string,emptyLabel:string,locale:'ru'|'en'):void {
    if(this.#destroyed)return;
    this.element.setAttribute('aria-label',label);this.element.lang=locale;this.container.lang=locale;this.#active=null;
    const live=new Set(items.map(item=>item.id));
    for(const [id,option]of this.#options)if(!live.has(id)){option.element.remove();this.#owned.delete(option.element);this.#options.delete(id);}
    if(items.length)this.#empty.remove();
    let next=this.element.firstChild;
    for(const item of items){
      let option=this.#options.get(item.id);
      if(!option){
        const element=this.document.createElement('div'),name=this.document.createElement('span'),reason=this.document.createElement('span');
        element.id=`${this.prefix}-option-${++this.#serial}`;element.className='kw-ui-button kw-ui-slash-option';element.tabIndex=-1;element.setAttribute('role','option');
        reason.id=`${element.id}-reason`;reason.className='kw-ui-reason';element.setAttribute('aria-describedby',reason.id);element.append(name,reason);
        bindActionIcon(name,item.id,this.icons);
        option={element,label:name,reason};this.#options.set(item.id,option);this.#owned.set(element,item.id);
      }
      setActionLabel(option.label,item.label);
      if(option.reason.textContent!==item.reason)option.reason.textContent=item.reason;
      option.element.setAttribute('aria-disabled',String(!item.available));
      option.element.setAttribute('aria-selected',String(item.id===activeId));
      if(item.id===activeId)this.#active=option.element;
      if(option.element!==next)this.element.insertBefore(option.element,next);
      next=option.element.nextSibling;
    }
    if(!items.length){this.#empty.textContent=emptyLabel;this.container.append(this.#empty);}
  }
  get activeOption():HTMLElement|null{return this.#active;}
  optionFor(target:EventTarget|null):string|null {
    const NodeConstructor=this.document.defaultView?.Node;
    if(!NodeConstructor||!(target instanceof NodeConstructor))return null;
    let node:Node|null=target;
    const parent=Object.getOwnPropertyDescriptor(NodeConstructor.prototype,'parentNode')!.get!;
    try{for(let depth=0;node&&node!==this.element&&depth<8;depth++){
      const actualParent=parent.call(node) as Node|null;
      const id=this.#owned.get(node);if(id&&this.#options.get(id)?.element===node&&actualParent===this.element)return id;
      node=actualParent;
    }}catch{return null;}
    return null;
  }
  #layout='';
  scrollActive(reveal:boolean):void {
    const active=this.#active;if(this.#destroyed||!active||!this.container.isConnected||this.container.hidden)return;
    // Track the scrollport and the active row in layout coordinates. Scroll
    // itself doesn't change these, but resizing or wrapping a label can.
    const layout=[this.container.clientWidth,this.container.clientHeight,active.offsetTop,active.offsetHeight].join('/');
    if(!reveal&&layout===this.#layout)return;
    this.#layout=layout;
    const list=this.container.getBoundingClientRect(),option=active.getBoundingClientRect();
    const current=this.container.scrollTop,max=Math.max(0,this.container.scrollHeight-this.container.clientHeight);
    const scale=list.height/this.container.offsetHeight;
    if(![list.top,list.bottom,option.top,option.bottom,current,max,scale].every(Number.isFinite)||scale<=0)return;
    // Rects include CSS zoom; scrollTop/clientHeight use the element's local
    // CSS units. Convert only this list's measured scroll, never page scroll.
    const top=list.top+this.container.clientTop*scale,bottom=top+this.container.clientHeight*scale;
    const delta=option.top<top?option.top-top:option.bottom>bottom?option.bottom-bottom:0;
    if(delta===0)return;
    // Round outwards so a fractional row height can't clip the active edge.
    const next=current+delta/scale;
    this.container.scrollTop=Math.max(0,Math.min(max,delta<0?Math.floor(next):Math.ceil(next)));
  }
  destroy():void{if(this.#destroyed)return;this.#destroyed=true;this.container.remove();this.#options.clear();this.#owned=new WeakMap();this.#active=null;this.#empty.remove();}
}
