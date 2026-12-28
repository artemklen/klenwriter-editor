// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// Public optional UI types; semantics remain in the mounted native editor.
import type { CommandDto, DeepReadonly, NodeViewDto, SelectionDto, SessionContextV2, StampDto, StateDto, Submission } from "@klenwriter/editor-sdk";
import type { BookmarkRestore, DomRefusal, DragDestination, DragNodeHeader, HostFocus, InteractionMode, MountedEditor, SelectionReadFailure } from "@klenwriter/editor-dom";
export type UiLocale='ru'|'en';
export type UiText=Readonly<{ru:string;en:string}>;
/** Action ID to host SVG symbol. Local fragments or same-origin, root-relative sprites only. */
export type UiActionIcons = Readonly<Record<string, `#${string}` | `/${string}.svg#${string}` | null | undefined>>;
/** Each panel follows its anchor when possible by default. Flow keeps it in its host slot. */
export interface UiPanelPlacement {
 readonly toolbar?: 'auto' | 'flow';
 readonly gutter?: 'auto' | 'flow';
}
export type UiJson=null|boolean|number|string|readonly UiJson[]|{readonly[k:string]:UiJson};
export interface UiUnavailable {readonly status:'unavailable';readonly code:string;
 readonly message:UiText}
export interface UiBlockContext {readonly node:DeepReadonly<NodeViewDto>;
 readonly parent:DeepReadonly<NodeViewDto>;readonly index:number;
 readonly ancestors:readonly DeepReadonly<NodeViewDto>[]}
export interface UiActionContext {readonly context:DeepReadonly<SessionContextV2>;
 readonly state:DeepReadonly<StateDto>;readonly catalog:readonly string[];
 readonly block:UiBlockContext|null}
export type UiCommandFactory=(captured:UiActionContext)=>CommandDto|UiUnavailable;
export interface UiCommandAction {readonly kind:'command'|'toggle';readonly id:string;
 readonly label:UiText;readonly command:UiCommandFactory;readonly nativeDisabled?:true}
export interface UiHostAction {readonly kind:'host';readonly id:string;
 readonly label:UiText;readonly __uiHostAction:unique symbol}
/** A single opening of a host action. No editor DOM node is exposed. */
export interface UiHostTrigger {
 /** Fresh viewport CSS pixels, or null if the trigger or request is no longer live. */
 bounds(): Readonly<Pick<DOMRectReadOnly, 'left' | 'top' | 'right' | 'bottom' | 'width' | 'height'>> | null;
 /** Cancel from a focused menu and return to its button when still possible. */
 cancelAndFocus(): void;
}
export interface UiHostConnection<T extends UiJson> {
 readonly context: UiActionContext;
 readonly signal: AbortSignal;
 readonly trigger?: UiHostTrigger;
 accept(value: T): void;
 cancel(): void;
}
export type UiAction=UiCommandAction|UiHostAction;
export type UiCloseReason='accepted'|'cancelled'|'refused'|'invalidated'|'destroyed';
export interface UiMoveChoice {readonly id:string;
 readonly direction:'up'|'down'|'nest'|'unnest';readonly label:UiText;
 readonly command:CommandDto|UiUnavailable}
export interface UiSlashRange {readonly range:DeepReadonly<SelectionDto>;readonly literal:string}
export interface UiSlashChoice {readonly id:string;readonly label:UiText;
 readonly keywords:Readonly<{ru:readonly string[];en:readonly string[]}>;
 readonly command:(captured:UiActionContext,slash:UiSlashRange|null)=>CommandDto|UiUnavailable}
export interface UiSlashProfile {readonly textBlockTypes:readonly string[];readonly choices:readonly UiSlashChoice[]}
export interface UiDragContext {readonly context:DeepReadonly<SessionContextV2>;
 readonly stamp:DeepReadonly<StampDto>;readonly source:DragNodeHeader}
export type UiDragFactory=(captured:UiDragContext,destination:DragDestination)=>CommandDto|UiUnavailable;
export interface UiDragProfile {
 readonly move:UiDragFactory;
 /** When a text block is a direct child of one of these container types, drag that container. */
 readonly textBlockParents?:readonly string[];
}
export interface UiProfile {readonly toolbar:readonly UiAction[];
 readonly contextualToolbar?:(captured:UiActionContext)=>readonly UiCommandAction[];
 readonly insertions:readonly UiCommandAction[];
 readonly blockActions:readonly UiHostAction[];
 readonly slash?:UiSlashProfile;
 readonly drag?:UiDragProfile;
 readonly moves:(c:UiActionContext & {readonly block:UiBlockContext})=>
  readonly UiMoveChoice[]|UiUnavailable}
export type UiFailure=DomRefusal|SelectionReadFailure|Readonly<{status:'ui_refused';
 code:'ui.invalid_options'|'ui.unavailable'|'ui.callback_failed'|'ui.limit'|'ui.disposed';
 action:string|null}>;
export type UiResult=UiFailure|Readonly<{status:'submitted';action:string;
 submission:Submission;focus:Promise<HostFocus>}>|Readonly<{
 status:'cancelled';action:string;restore:BookmarkRestore|null}>;
/** Host policies for chapter shells. Omit an option to keep the default. */
export interface UiFindOptions {
 /** Visible vertical interval in viewport CSS pixels. Read on each reveal. */
 readonly viewport?: () => Readonly<{ top: number; bottom: number }> | null;
 /** Focus the field without jumping back to a previously selected result. */
 readonly preservePositionOnOpen?: boolean;
 /** Hide Find on editor insertion, deletion or composition, retaining the query. */
 readonly closeOnInput?: boolean;
}
export interface EditorUi {
 readonly ready:Promise<{readonly status:'ready'}|UiFailure>;
 setLocale(locale:UiLocale):void;
 setInteractionMode(mode:InteractionMode):ReturnType<MountedEditor['setInteractionMode']>;
 refresh():void;
 resources():Readonly<{listeners:number;observers:number;animationFrames:number;
  subscriptions:number;hostRequests:number;continuations:number;dragGestures:number;pointerCaptures:number}>;
 destroy():Readonly<{status:'destroy_requested';settled:Promise<void>}>;
}
