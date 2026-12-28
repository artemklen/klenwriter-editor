// SPDX-License-Identifier: LicenseRef-MITNC-1.0
/** Optional trusted KWDJ presentation. No document semantics live in this module. */
import { defineRendererCatalog } from '@klenwriter/editor-dom';
import type { DomPresentation, DomRefusal, MarkRendererDefinition, MountedMutationV2, NodeRendererDefinition, RendererCatalog, RendererCommandView } from '@klenwriter/editor-dom';
import { createCommand, sdkBuildId } from '@klenwriter/editor-sdk';
import type { AttributeDto, DeepReadonly, KwdjUiLocaleV2, MarkDto, NodeViewDto, QueryRequestV2 } from '@klenwriter/editor-sdk';
import { kwdjCommand, kwdjTypedTextCommand, kwdjRestoreTypedTextCommand } from './index.js';
import { kwdjDomInventory } from './dom-inventory.js';
import { kwdj11DomInventory } from './dom-inventory-1.1.js';
import { kwdjTyping11DomInventory } from './typing-dom-inventory-1.1.js';
import { kwdjTypingDomInventory } from './typing-dom-inventory.js';

export { bindKwdjContainerLabel } from './container-label.js';
export type { KwdjContainerLabelOptions } from './container-label.js';
export { runKwdjMediaPicker } from './media-host.js';
export type { KwdjMediaMetadata, KwdjMediaPickerOptions, KwdjMediaTarget } from './media-host.js';
import { isReferenceId } from './link-host.js';
export { runKwdjLinkDialog, runKwdjReferencePicker } from './link-host.js';
export type { KwdjLinkDialogOptions, KwdjReferencePickerOptions } from './link-host.js';

const prefix = 'org.klenwriter.kwdj/';
const referenceLink = `${prefix}reference_link`;
const colorTokens = ['muted', 'accent', 'manuscript', 'warning', 'success', 'danger'];
const highlightTokens = ['accent', 'manuscript', 'warning'];
const literaryLabels = new Map([
  ['author_note', 'Заметка автора'],
  ['letter', 'Письмо'],
  ['epigraph', 'Эпиграф'],
  ['world_note', 'Заметка мира'],
  ['chronicle_quote', 'Цитата хроники'],
  ['archive_fragment', 'Архивный фрагмент'],
]);
const object = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const closed = (v: unknown, keys: readonly string[]): v is Record<string, unknown> => object(v)
  && Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v, k));
const smallString = (v: unknown, maximum = 8192): v is string => typeof v === 'string' && v.length <= maximum;
const warningKind = (v: unknown): v is 'general' | 'content' => v === 'general' || v === 'content';
function refused(typeId: string | null = null, node: DeepReadonly<NodeViewDto> | null = null): DomRefusal {
  return { status: 'dom_refused', diagnostic: { code: 'dom.presentation_unsupported', phase: 'render',
    stamp: node?.stamp ?? null, node: node?.id ?? null, typeId, publication: 'none' } };
}
function commandRefusal(request: DeepReadonly<QueryRequestV2 | MountedMutationV2>): DomRefusal {
  return { status: 'dom_refused', diagnostic: { code: 'dom.command_unsupported', phase: 'command',
    stamp: 'stamp' in request ? request.stamp : null, node: null, typeId: null, publication: 'none' } };
}
function attrString(v: DeepReadonly<AttributeDto> | undefined): string | undefined {
  return v?.kind === 'string' && smallString(v.value) ? v.value : undefined;
}
function safeHref(value: unknown): value is string {
  // This finite presentation policy is deliberately narrower than native URL validation.
  // Native validation remains authoritative; no URL is resolved or fetched here.
  return smallString(value) && !/[\u0000-\u0020\u007f\\]/u.test(value)
    && (/^https?:\/\//i.test(value) || /^\/(?!\/)/.test(value));
}
function start(value: unknown): value is string {
  // HTML's signed long presentation cannot faithfully represent every native u64.
  return typeof value === 'string' && /^(0|[1-9][0-9]{0,9})$/.test(value) && BigInt(value) <= 2147483647n;
}
function paragraphAlign(value: unknown): boolean {
  return value === 'left' || value === 'center' || value === 'right' || value === 'justify';
}
function textBlock(node: DeepReadonly<NodeViewDto>, tag: DomPresentation['tag']): DomPresentation | DomRefusal {
  const classes: string[] = [];
  if (Object.hasOwn(node.attributes, 'align')) {
    const align = attrString(node.attributes.align);
    if (!paragraphAlign(align)) return refused(node.type_id, node);
    classes.push(`editor-align-${align}`);
  }
  if (Object.hasOwn(node.attributes, 'first_line_indent')) {
    const indent = node.attributes.first_line_indent;
    if (indent.kind !== 'boolean') return refused(node.type_id, node);
    if (indent.value) classes.push('editor-first-line-indent');
  }
  return { tag, classes };
}
function tableCell(n: DeepReadonly<NodeViewDto>, tag: 'th' | 'td'): DomPresentation | DomRefusal {
  const attributes: Partial<Record<'colspan' | 'rowspan', string>> = {};
  for (const key of ['colspan', 'rowspan'] as const) {
    const span = n.attributes[key];
    if (span === undefined) continue;
    if (span.kind !== 'number') return refused(n.type_id, n);
    attributes[key] = span.value;
  }
  const classes: string[] = [];
  if (Object.hasOwn(n.attributes, 'align')) {
    const alignment = attrString(n.attributes.align);
    if (alignment !== 'left' && alignment !== 'center' && alignment !== 'right') return refused(n.type_id, n);
    classes.push(`editor-align-${alignment}`);
  }
  return { tag, attributes, classes };
}
const node = (primitive: string, attributes: readonly string[], present: NodeRendererDefinition['present']): NodeRendererDefinition => ({ primitive, attributes, present });
function labeledContainer(fallback: string): NodeRendererDefinition {
  return node('container', ['label'], n => {
    const label = attrString(n.attributes.label);
    if (!label) return refused(n.type_id, n);
    return { tag: 'section', attributes: { role: 'group', 'aria-label': label.trim() ? label : fallback } };
  });
}
export interface KwdjRendererOptions {
  /** Host UI locale for accessible fallback names. Defaults to Russian for compatibility. */
  readonly locale?: KwdjUiLocaleV2;
  /** Matches the registry descriptor selected by the host. Defaults to the original 1.0.0 profile. */
  readonly profileVersion?: '1.0.0' | '1.1.0';
  /** Synchronous display URL lookup for a validated media asset. */
  readonly resolveMediaImageUrl?: (assetId: string) => string | null | undefined;
}
function mediaImageRenderer(resolveUrl?: KwdjRendererOptions['resolveMediaImageUrl']): NodeRendererDefinition {
  return node('container', ['align', 'alt', 'decorative', 'media_asset_id'], n => {
    const { align, alt, decorative, media_asset_id } = n.attributes;
    const alignment = attrString(align), assetId = attrString(media_asset_id);
    if (!assetId || (alignment !== 'none' && alignment !== 'center' && alignment !== 'wide')) return refused(n.type_id, n);
    const isDecorative = alt === undefined && decorative?.kind === 'boolean' && decorative.value;
    const name = isDecorative ? '' : attrString(alt);
    if (name === undefined || !isDecorative && (!name || decorative !== undefined)) return refused(n.type_id, n);

    const classes = alignment === 'none' ? [] : [`editor-media-${alignment}`];
    if (resolveUrl) {
      try {
        const src = resolveUrl(assetId);
        if (typeof src === 'string' && src.length > 0 && src.length <= 16384) return { tag: 'div', classes, image: { src, alt: name } };
      } catch {
        // An unavailable host lookup leaves the document editable.
      }
    }
    return { tag: 'div', classes: ['editor-media-placeholder', ...classes],
      ...(isDecorative ? {} : { attributes: { role: 'group', 'aria-label': name.trim() ? name : 'Media placeholder' } }) };
  });
}
const nodes: Record<string, NodeRendererDefinition> = {
  [`${prefix}text`]: node('text', [], () => ({ tag: 'span' })),
  [`${prefix}hard_break`]: node('hard_break', [], () => ({ tag: 'br' })),
  [`${prefix}paragraph`]: { ...node('text_block', ['align', 'first_line_indent'], n => textBlock(n, 'p')), layout: 'plain-text-block' },
  [`${prefix}heading`]: node('text_block', ['align', 'first_line_indent', 'level'], n => {
    const level = n.attributes.level;
    return level?.kind === 'number' && /^[1-6]$/.test(level.value)
      ? textBlock(n, `h${level.value}` as DomPresentation['tag']) : refused(n.type_id, n);
  }),
  [`${prefix}code_block`]: node('text_block', ['language'], n => {
    if (!Object.hasOwn(n.attributes, 'language')) return { tag: 'pre' };
    const language = attrString(n.attributes.language);
    return language === undefined ? refused(n.type_id, n) : { tag: 'pre', attributes: { title: language } };
  }),
  [`${prefix}blockquote`]: node('container', [], () => ({ tag: 'blockquote' })),
  [`${prefix}bullet_list`]: node('container', [], () => ({ tag: 'ul' })),
  [`${prefix}ordered_list`]: node('container', ['start'], n => {
    if (!Object.hasOwn(n.attributes, 'start')) return { tag: 'ol' };
    const value = n.attributes.start;
    return value.kind === 'number' && start(value.value) ? { tag: 'ol', attributes: { start: value.value } } : refused(n.type_id, n);
  }),
  [`${prefix}list_item`]: node('container', [], () => ({ tag: 'li' })),
  [`${prefix}task_list`]: node('container', [], () => ({ tag: 'ul', classes: ['editor-task-list'] })),
  [`${prefix}task_item`]: node('container', ['checked'], n => {
    const checked = n.attributes.checked;
    return checked?.kind === 'boolean' ? { tag: 'li', classes: ['editor-task-item', ...(checked.value ? ['editor-checked'] : [])],
      attributes: { title: checked.value ? 'Completed task' : 'Incomplete task' } } : refused(n.type_id, n);
  }),
  [`${prefix}scene_break`]: node('block_atom', [], () => ({ tag: 'hr', classes: ['editor-scene-break'], attributes: { role: 'separator', 'aria-label': 'Scene break' } })),
  [`${prefix}table`]: node('container', ['caption'], n => {
    const caption = attrString(n.attributes.caption);
    if (n.attributes.caption !== undefined && caption === undefined) return refused(n.type_id, n);
    return caption ? { tag: 'table', label: caption, attributes: { 'aria-label': caption } } : { tag: 'table' };
  }),
  [`${prefix}table_row`]: node('container', [], () => ({ tag: 'tr' })),
  [`${prefix}table_header`]: node('container', ['align', 'colspan', 'rowspan'], n => tableCell(n, 'th')),
  [`${prefix}table_cell`]: node('container', ['align', 'colspan', 'rowspan'], n => tableCell(n, 'td')),
  [`${prefix}verse`]: node('container', [], () => ({
    tag: 'div', classes: ['editor-verse'], attributes: { role: 'group', 'aria-label': 'Verse' },
  })),
  [`${prefix}verse_line`]: node('text_block', ['indent'], n => {
    const indent = n.attributes.indent;
    if (indent !== undefined && indent.kind !== 'number') return refused(n.type_id, n);
    return { tag: 'div', classes: ['editor-verse-line'],
      ...(indent === undefined ? {} : { attributes: { 'data-verse-indent': indent.value } }) };
  }),
  [`${prefix}stanza_break`]: node('block_atom', ['blank_lines'], n => {
    const count = n.attributes.blank_lines;
    if (count?.kind !== 'number') return refused(n.type_id, n);
    return { tag: 'div', classes: ['editor-stanza-break'],
      attributes: { role: 'separator', 'aria-label': 'Stanza break', 'data-blank-lines': count.value } };
  }),
  [`${prefix}media_image`]: mediaImageRenderer(),
  [`${prefix}literary_block`]: node('container', ['kind'], n => {
    const kind = attrString(n.attributes.kind);
    const label = kind === undefined ? undefined : literaryLabels.get(kind);
    return label === undefined ? refused(n.type_id, n) : { tag: 'section', attributes: { role: 'group', 'aria-label': label } };
  }),
};
const marks: Record<string, MarkRendererDefinition> = {};
for (const [name, tag] of [['strong', 'strong'], ['emphasis', 'em'], ['strike', 's'], ['code', 'code'], ['subscript', 'sub'], ['superscript', 'sup']] as const) {
  marks[`${prefix}${name}`] = { attributes: [], present: () => ({ tag }) };
}
for (const [name, tokens, classPrefix] of [['text_color', colorTokens, 'editor-color-'], ['highlight', highlightTokens, 'editor-highlight-']] as const) {
  marks[`${prefix}${name}`] = { attributes: ['token'], present: m => {
    const token = attrString(m.attributes.token);
    return token !== undefined && tokens.includes(token) ? { tag: 'span', classes: [`${classPrefix}${token}`] } : refused(m.type_id);
  } };
}
marks[`${prefix}link`] = { attributes: ['href', 'title'], present: m => {
  const href = attrString(m.attributes.href), title = attrString(m.attributes.title);
  if (!safeHref(href) || (Object.hasOwn(m.attributes, 'title') && title === undefined)) return refused(m.type_id);
  return { tag: 'a', attributes: title === undefined ? { href } : { href, title } };
} };
marks[referenceLink] = { attributes: ['reference_entity_id'], present: mark => {
  const id = attrString(mark.attributes.reference_entity_id);
  return isReferenceId(id)
    ? { tag: 'span', classes: ['editor-reference-placeholder'] }
    : refused(mark.type_id);
} };

function coveredMark(value: unknown): boolean {
  if (!closed(value, ['type_id', 'attributes']) || typeof value.type_id !== 'string' || !object(value.attributes)) return false;
  // Rendering a stored reference does not enable mark or clipboard authoring.
  if (value.type_id === referenceLink) return false;
  const renderer = Object.hasOwn(marks, value.type_id) ? marks[value.type_id] : undefined;
  if (!renderer || Object.keys(value.attributes).some(k => !renderer.attributes.includes(k))) return false;
  const result = renderer.present(value as unknown as DeepReadonly<MarkDto>);
  return !('status' in result);
}
function coveredTarget(value: unknown): boolean {
  if (!object(value) || typeof value.kind !== 'string') return false;
  if (['paragraph', 'blockquote', 'bullet_list', 'task_list', 'scene_break'].includes(value.kind)) return closed(value, ['kind']);
  if (value.kind === 'heading') return closed(value, ['kind', 'level']) && Number.isInteger(value.level) && Number(value.level) >= 1 && Number(value.level) <= 6;
  if (value.kind === 'code_block') return closed(value, ['kind', 'language']) && (value.language === null || smallString(value.language));
  return value.kind === 'ordered_list' && closed(value, ['kind', 'start']) && start(value.start);
}
function coveredInsertion(value: unknown): boolean {
  return coveredTarget(value)
    || closed(value, ['kind']) && (value.kind === 'verse' || value.kind === 'table')
    || closed(value, ['kind', 'literary_kind']) && value.kind === 'literary_block' && value.literary_kind === 'author_note'
    || closed(value, ['kind', 'warning_kind']) && value.kind === 'warning' && warningKind(value.warning_kind);
}
function coveredTableTarget(value: unknown, tableCaptions: boolean): boolean {
  if (!object(value) || value.kind !== 'table') return false;
  const { headers, caption } = value;
  return Object.keys(value).every(key => ['kind', 'headers', 'caption'].includes(key))
    && (headers === undefined || Array.isArray(headers) && headers.length === 2 && headers.every(label => smallString(label)))
    && (caption === undefined || tableCaptions && smallString(caption));
}
function coveredList(value: unknown): boolean {
  return object(value) && (['bullet', 'task'].includes(String(value.kind)) ? closed(value, ['kind'])
    : value.kind === 'ordered' && closed(value, ['kind', 'start']) && start(value.start));
}
// Only the text and stanza shapes emitted by the plain poetry decoder.
// Native admission still checks the destination, grammar and resource budgets.
function plainVerseText(node: unknown): boolean {
  return closed(node, ['type', 'text']) && node.type === 'text' && typeof node.text === 'string';
}
function plainVerseBlock(root: unknown): boolean {
  if (!closed(root, ['type', 'content']) || root.type !== 'verse' || !Array.isArray(root.content)) return false;
  let count = 1;
  return root.content.length > 0 && root.content.every(line => {
    if (++count > 8192) return false;
    if (closed(line, ['type', 'attrs']) && line.type === 'stanza_break') {
      return closed(line.attrs, ['blank_lines']) && Number.isSafeInteger(line.attrs.blank_lines)
        && Number(line.attrs.blank_lines) > 0;
    }
    return closed(line, ['type', 'content']) && line.type === 'verse_line' && ++count <= 8192
      && Array.isArray(line.content) && line.content.length === 1 && plainVerseText(line.content[0]);
  });
}
/** Finite presentation coverage only; native owns candidate grammar and admission. */
function coveredClipboard(value: unknown, tableCaptions: boolean): boolean {
  if (!closed(value, ['format_id','source_profile','mode','kind','content','open_start','open_end'])
    || value.format_id !== 'org.klenwriter.kwdj/clipboard-fragment/1'
    || !['inline','blocks'].includes(value.kind as string) || typeof value.open_start !== 'boolean' || typeof value.open_end !== 'boolean'
    || !Array.isArray(value.content) || value.content.length > 8192) return false;
  if (value.mode === 'poetry') {
    return !value.open_start && !value.open_end && value.content.length === 1
      && (value.kind === 'inline' ? plainVerseText(value.content[0]) : plainVerseBlock(value.content[0]));
  }
  if (value.mode !== 'prose') return false;
  // Only a complete captioned table opts into mounted table insertion.
  // Cell rectangles, uncaptioned tables and mixed forests keep their previous policy.
  const root = value.content.length === 1 ? value.content[0] : null;
  const captionedTable = tableCaptions && object(value.source_profile) && value.source_profile.profile_version === '1.1.0'
    && value.kind === 'blocks' && !value.open_start && !value.open_end
    && object(root) && root.type === 'table' && closed(root.attrs, ['caption']) && smallString(root.attrs.caption);
  let count = 0;
  const visit = (node: unknown, depth: number): boolean => {
    if (++count > 8192 || depth > 64 || !object(node) || typeof node.type !== 'string'
      || Object.keys(node).some(k => !['type','attrs','text','marks','content'].includes(k))) return false;
    // These renderers cover document readback. The mounted clipboard subset is separate.
    if (node.type === 'media_image' || node.type === 'literary_block' || node.type === 'warning'
      || node.type === 'spoiler' || node.type === 'disclosure'
      || node.type === 'table' && (!captionedTable || depth !== 1)
      || ['table_row', 'table_header', 'table_cell'].includes(node.type) && !captionedTable) return false;
    const renderer = Object.hasOwn(nodes, prefix + node.type) ? nodes[prefix + node.type] : null;
    if (!renderer) return false;
    const attrs = node.attrs === undefined ? {} : node.attrs;
    if (!object(attrs) || Object.keys(attrs).some(k => !renderer.attributes.includes(k))) return false;
    for (const [key, field] of Object.entries(attrs)) {
      if (key === 'align' && !['left','center','right','justify'].includes(field as string)
        || key === 'first_line_indent' && typeof field !== 'boolean'
        || key === 'level' && (!Number.isInteger(field) || Number(field) < 1 || Number(field) > 6)
        || key === 'language' && !smallString(field)
        || key === 'start' && (!Number.isSafeInteger(field) || !start(String(field)))
        || key === 'checked' && typeof field !== 'boolean') return false;
    }
    if (node.text !== undefined && typeof node.text !== 'string') return false;
    if (node.marks !== undefined && (!Array.isArray(node.marks) || node.marks.length > 128 || node.marks.some(m => {
      if (!object(m) || typeof m.type !== 'string' || Object.keys(m).some(k => !['type','attrs'].includes(k))) return true;
      const a = m.attrs === undefined ? {} : m.attrs;
      if (!object(a) || Object.values(a).some(v => typeof v !== 'string')) return true;
      return !coveredMark({type_id: prefix + m.type, attributes: Object.fromEntries(Object.entries(a).map(([k,v]) => [k,{kind:'string',value:v}]))});
    }))) return false;
    return node.content === undefined || Array.isArray(node.content) && node.content.length <= 8192 && node.content.every(n => visit(n, depth + 1));
  };
  return value.content.every(n => visit(n, 1));
}
function coveredMedia(payload: Record<string, unknown>): boolean {
  const accessibility = payload.accessibility;
  if (!smallString(payload.media_asset_id, 64) || !(closed(accessibility, ['kind']) && accessibility.kind === 'decorative'
    || closed(accessibility, ['kind', 'alt']) && accessibility.kind === 'alt' && smallString(accessibility.alt))) return false;
  if (payload.kind === 'insert_media') {
    const { placement, align, caption } = payload;
    return Object.keys(payload).every(key => ['kind', 'media_asset_id', 'accessibility', 'placement', 'align', 'caption'].includes(key))
      && (placement === undefined || closed(placement, ['kind', 'node'])
        && placement.kind === 'after_root_block' && smallString(placement.node, 128))
      && (align === undefined || align === 'none' || align === 'center' || align === 'wide')
      && (caption === undefined || typeof caption === 'string');
  }
  return payload.kind === 'replace_media' && closed(payload, ['kind', 'node', 'current_asset_id', 'media_asset_id', 'accessibility'])
    && typeof payload.node === 'string' && smallString(payload.current_asset_id, 64);
}
function coveredCommand(id: string, payload: Record<string, unknown>, tableCaptions: boolean): boolean {
  const name = id.slice(`${prefix}command/`.length);
  if (!id.startsWith(`${prefix}command/`)) return false;
  if (name === 'media') return coveredMedia(payload);
  if (name === 'set-link' && payload.kind === 'set_reference_link') {
    return closed(payload, ['kind', 'reference_entity_id']) && isReferenceId(payload.reference_entity_id);
  }
  if (name === 'transform-block') {
    switch (payload.kind) {
      case 'set_paragraph_align':
        return closed(payload, ['kind', 'align']) && (payload.align === null || paragraphAlign(payload.align));
      case 'set_first_line_indent':
        return closed(payload, ['kind', 'enabled']) && typeof payload.enabled === 'boolean';
      case 'toggle_first_line_indent':
        return closed(payload, ['kind']);
    }
  }
  if (payload.kind !== name.replaceAll('-', '_')) return false;
  switch (name) {
    case 'increase-verse-indent': case 'decrease-verse-indent':
    case 'enter': case 'shift-enter': case 'delete-backward': case 'delete-forward': case 'unset-link': case 'toggle-quote': case 'dismiss-slash':
      return closed(payload, ['kind']);
    case 'delete-selection':
      return payload.scope === 'profile_body' ? closed(payload, ['kind', 'scope']) : closed(payload, ['kind']);
    case 'merge-cells': return closed(payload, ['kind', 'anchor', 'focus'])
      && smallString(payload.anchor, 128) && smallString(payload.focus, 128);
    case 'split-cell': return closed(payload, ['kind', 'cell']) && smallString(payload.cell, 128);
    case 'move-cell': return closed(payload, ['kind', 'cell', 'target'])
      && smallString(payload.cell, 128) && smallString(payload.target, 128);
    case 'insert-fragment': {
      if (!closed(payload, ['kind','fragment_json']) || payload.kind !== 'insert_fragment' || typeof payload.fragment_json !== 'string' || payload.fragment_json.length > 2_097_152) return false;
      try { return coveredClipboard(JSON.parse(payload.fragment_json), tableCaptions); } catch { return false; }
    }
    case 'replace-ranges': {
      const { edits } = payload;
      return closed(payload, ['kind', 'edits']) && Array.isArray(edits) && edits.length > 0 && edits.length <= 256
        && edits.every(edit => (closed(edit, ['node', 'from', 'to', 'text'])
          || closed(edit, ['node', 'from', 'to', 'text', 'hard_breaks_before'])
            && typeof edit.hard_breaks_before === 'number' && Number.isSafeInteger(edit.hard_breaks_before)
            && edit.hard_breaks_before >= 0 && edit.hard_breaks_before <= 0xffffffff)
          && smallString(edit.node, 128)
          && typeof edit.from === 'number' && Number.isSafeInteger(edit.from) && edit.from >= 0
          && typeof edit.to === 'number' && Number.isSafeInteger(edit.to) && edit.to > edit.from && edit.to <= 0xffffffff
          && typeof edit.text === 'string');
    }
    case 'insert-text': return closed(payload, ['kind', 'text']) && typeof payload.text === 'string';
    case 'wrap-literary-block': return closed(payload, ['kind', 'literary_kind']) && payload.literary_kind === 'author_note';
    case 'wrap-warning': return closed(payload, ['kind', 'warning_kind']) && warningKind(payload.warning_kind);
    case 'unwrap-literary-block': case 'unwrap-warning': return closed(payload, ['kind', 'node']) && typeof payload.node === 'string';
    case 'set-container-label': return closed(payload, ['kind', 'node', 'label']) && typeof payload.node === 'string' && smallString(payload.label);
    case 'toggle-mark': return closed(payload, ['kind', 'mark']) && coveredMark(payload.mark);
    case 'set-link': return closed(payload, ['kind', 'href', 'title']) && safeHref(payload.href) && (payload.title === null || smallString(payload.title));
    case 'transform-block': return closed(payload, ['kind', 'target']) && (coveredTarget(payload.target)
      || closed(payload.target, ['kind']) && payload.target.kind === 'poetry');
    case 'insert-block': return closed(payload, ['kind', 'target']) && (coveredInsertion(payload.target)
      || coveredTableTarget(payload.target, tableCaptions)
      || closed(payload.target, ['kind', 'locale'])
        && (payload.target.kind === 'spoiler' || payload.target.kind === 'disclosure')
        && (payload.target.locale === 'ru' || payload.target.locale === 'en'));
    case 'toggle-list': return closed(payload, ['kind', 'list']) && coveredList(payload.list);
    case 'insert-row-above': case 'insert-row-below': case 'delete-row':
      return closed(payload, ['kind','row']) && typeof payload.row==='string';
    case 'insert-column-left': case 'insert-column-right': case 'delete-column':
      return closed(payload, ['kind','table','column']) && typeof payload.table==='string'
        && typeof payload.column==='number' && Number.isSafeInteger(payload.column) && payload.column>=0 && payload.column<=0xffffffff;
    case 'set-table-caption':
      return tableCaptions && closed(payload, ['kind','node','caption']) && smallString(payload.node, 128)
        && (payload.caption === null || smallString(payload.caption));
    case 'set-table-cell-align':
      return closed(payload, ['kind','align']) && (payload.align==='left' || payload.align==='center' || payload.align==='right');
    case 'move': return closed(payload, ['kind', 'node', 'parent', 'before_index']);
    case 'duplicate': return closed(payload, ['kind', 'node', 'parent', 'index']);
    case 'remove': return closed(payload, ['kind', 'node']);
    case 'accept-slash': return closed(payload, ['kind', 'target', 'range', 'literal']) && coveredInsertion(payload.target);
    default: return false;
  }
}
// Match the native transform's root_owner. A structural edge after a
// verse belongs to the following block, except at the end of the document.
function rootIndex(view: RendererCommandView, point: NonNullable<RendererCommandView['selection']>['anchor']): number {
  const { root } = view;
  if (point.kind === 'child' && point.parent === root.id) return Math.min(point.index, root.children.length - 1);
  let id = point.kind === 'child' ? point.parent : point.node;
  for (let depth = 0; depth <= 128; depth++) {
    const row = view.node(id);
    if (!row || !row.parent) return -1;
    if (row.parent === root.id) {
      const index = root.children.indexOf(id);
      if (index >= 0 && depth === 0 && point.kind === 'edge' && point.side === 'after' && row.primitive !== 'text_block') {
        return Math.min(index + 1, root.children.length - 1);
      }
      return index;
    }
    id = row.parent;
  }
  return -1;
}

// The headless command follows the target grammar: it can discard line
// indents and turn both line boundaries and inline breaks into hard breaks.
// Refuse those conversions on the mounted writing surface before dispatch.
function paragraphGate(request: DeepReadonly<QueryRequestV2 | MountedMutationV2>, view: RendererCommandView | null): DomRefusal | null {
  if (!view) return commandRefusal(request);
  if (!view.selection) return null;
  const { anchor, focus } = view.selection;
  const index = Math.min(rootIndex(view, anchor), rootIndex(view, focus));
  const source = index < 0 ? null : view.node(view.root.children[index]!);
  if (!source) return commandRefusal(request);
  if (source.type_id !== prefix + 'verse') return null;
  const lossy = (node: DeepReadonly<NodeViewDto>): DomRefusal => ({
    status: 'dom_refused', diagnostic: { ...commandRefusal(request).diagnostic,
      reason: 'lossy_transform', typeId: node.type_id, node: node.id },
  });
  for (const id of source.children) {
    const line = view.node(id);
    if (!line) return commandRefusal(request);
    if (line.type_id !== prefix + 'verse_line') continue;
    if (Object.hasOwn(line.attributes, 'indent')) return lossy(line);
    for (const child of line.children) {
      const inline = view.node(child);
      if (!inline) return commandRefusal(request);
      if (inline.primitive === 'hard_break') return lossy(inline);
    }
  }
  return null;
}

/**
 * Closed output coverage: starting with admitted nodes/marks, insert/Enter/delete
 * preserve those kinds, structural targets are checked here, and native KWDJ
 * normalization creates only paragraph/text/hard_break/list primitives in this
 * subset. Move/duplicate/remove reuse admitted subtrees. History replays only
 * these admitted states; successful explicit replacement starts a new history.
 * This proves type/closed-attribute/target coverage, not all derived value domains:
 * for example native ordered-list splitting can produce start > signed32. Such a
 * real publication retains native Ok and enters explicit mounted recovery when
 * presentation refuses; this gate must not pretend that native publication failed.
 * Unknown recipes/compositions cannot enter this catalog even if IDs look similar.
 */
function commandGate(request: DeepReadonly<QueryRequestV2 | MountedMutationV2>, tableCaptions: boolean,
  inspect?: () => RendererCommandView | null): DomRefusal | null {
  if (request.kind === 'set_stored_marks') {
    return request.marks === null || Array.isArray(request.marks) && request.marks.length <= 128 && request.marks.every(coveredMark)
      ? null : commandRefusal(request);
  }
  if (request.kind !== 'command' && request.kind !== 'query_command') {
    return ['query_history', 'history', 'set_selection', 'barrier', 'snapshot', 'acknowledge_snapshot', 'reconcile_snapshot', 'release_snapshot'].includes(request.kind)
      ? null : commandRefusal(request);
  }
  const command = request.command;
  // Bound before JSON.parse; only a closed shallow payload is inspected afterwards.
  const commands: readonly string[] = (tableCaptions ? kwdj11DomInventory : kwdjDomInventory).inventory.commands;
  // The SDK2 endpoint also accepts a single isolated edit batch from Find.
  // Query checks the same isolated batch without publishing the transaction.
  const replaceRanges = command.id === prefix + 'command/replace-ranges'
    && (request.kind === 'query_command' || request.history_hint.kind === 'isolated');
  if ((!replaceRanges && !commands.includes(command.id))
    || typeof command.payload_json !== 'string' || command.payload_json.length > 2_097_152) return commandRefusal(request);
  try {
    const payload: unknown = JSON.parse(command.payload_json);
    if (!object(payload) || !coveredCommand(command.id, payload, tableCaptions)) return commandRefusal(request);
    if (inspect && payload.kind === 'transform_block' && object(payload.target) && payload.target.kind === 'paragraph') {
      return paragraphGate(request, inspect());
    }
    return null;
  } catch { return commandRefusal(request); }
}
function warningRenderer(english: boolean): NodeRendererDefinition {
  return node('container', ['kind', 'label'], n => {
    const kind = attrString(n.attributes.kind);
    const label = attrString(n.attributes.label);
    if (!warningKind(kind) || (Object.hasOwn(n.attributes, 'label') && !label)) return refused(n.type_id, n);
    const fallback = kind === 'general'
      ? (english ? 'Warning' : 'Предупреждение')
      : (english ? 'Content' : 'Контент');
    return { tag: 'section', attributes: { role: 'group', 'aria-label': label?.trim() ? label : fallback } };
  });
}
function rendererNodes(options: KwdjRendererOptions): typeof nodes {
  const english = options.locale === 'en';
  return {
    ...nodes,
    [`${prefix}warning`]: warningRenderer(english),
    [`${prefix}spoiler`]: labeledContainer(english ? 'Spoiler' : 'Спойлер'),
    [`${prefix}disclosure`]: labeledContainer(english ? 'Details' : 'Подробнее'),
    [`${prefix}table`]: options.profileVersion === '1.1.0' ? nodes[`${prefix}table`] : node('container', [], () => ({ tag: 'table' })),
    [`${prefix}media_image`]: mediaImageRenderer(options.resolveMediaImageUrl),
  };
}

export function createKwdjRenderers(options: KwdjRendererOptions = {}): RendererCatalog {
  const binding = options.profileVersion === '1.1.0' ? kwdj11DomInventory : kwdjDomInventory;
  const result = defineRendererCatalog({
    binding: { buildId: sdkBuildId, profile: binding.profile, registryDigest: binding.registryDigest },
    inventory: {
      nodes: binding.inventory.nodes.map(({ id, owner, primitive, attributes }) => ({ id, owner, primitive, attributes })),
      marks: binding.inventory.marks.map(({ id, owner, attributes }) => ({ id, owner, attributes })),
      commands: binding.inventory.commands,
    },
    nodes: rendererNodes(options), marks, commandGate: (request, inspect) => commandGate(request, binding.profile.profile_version === '1.1.0', inspect),
    input: {
      deleteSelection: () => kwdjCommand({ kind: 'delete_selection', scope: 'profile_body' }),
      insertText: text => kwdjCommand({ kind: 'insert_text', text }),
      enter: () => kwdjCommand({ kind: 'enter' }),
      lineBreak: () => kwdjCommand({ kind: 'shift_enter' }),
      deleteBackward: () => createCommand(`${prefix}command/delete-backward`, { kind: 'delete_backward' }),
      deleteForward: () => kwdjCommand({ kind: 'delete_forward' }),
    },
  });
  if ('status' in result) throw new Error('Invalid shipped KWDJ renderer catalog');
  return result;
}
export const kwdjBasicRenderers: RendererCatalog = createKwdjRenderers();

/** Explicit optional compiled typing inventory; typing rules and their locale remain native. */
export function createKwdjTypingRenderers(options: KwdjRendererOptions = {}):RendererCatalog {
  const typedId=`${prefix}command/insert-typed-text`,restoreId=`${prefix}command/restore-typed-text`;
  const gate: RendererCatalog['definition']['commandGate'] = (request, inspect) => {
    if(request.kind!=='input_command'&&request.kind!=='query_input_command')return commandGate(request,binding.profile.profile_version==='1.1.0',inspect);
    const {command}=request;
    if(![typedId,restoreId].includes(command.id)||typeof command.payload_json!=='string'||command.payload_json.length>2097152)return commandRefusal(request);
    try{
      const payload:unknown=JSON.parse(command.payload_json);
      if(command.id===typedId)return closed(payload,['kind','text','origin'])&&payload.kind==='insert_typed_text'
        &&typeof payload.text==='string'&&['ordinary_insert_text','composition_commit'].includes(payload.origin as string)?null:commandRefusal(request);
      return closed(payload,['kind','restore'])&&payload.kind==='restore_typed_text'&&object(payload.restore)
        &&payload.restore.format_id==='org.klenwriter.editor/raw-input-restore/1'
        &&new TextEncoder().encode(JSON.stringify(payload.restore)).byteLength<=4096?null:commandRefusal(request);
    }catch{return commandRefusal(request);}
  };
  const binding = options.profileVersion === '1.1.0' ? kwdjTyping11DomInventory : kwdjTypingDomInventory;
  const catalog=defineRendererCatalog({
    binding:{buildId:sdkBuildId,profile:binding.profile,registryDigest:binding.registryDigest},
    inventory:{nodes:binding.inventory.nodes.map(({id,owner,primitive,attributes})=>({id,owner,primitive,attributes})),
      marks:binding.inventory.marks.map(({id,owner,attributes})=>({id,owner,attributes})),commands:binding.inventory.commands},
    nodes:rendererNodes(options),marks,commandGate:gate,input:{...kwdjBasicRenderers.definition.input,insertTypedText:data=>kwdjTypedTextCommand(data.text,data.origin),restoreTypedText:kwdjRestoreTypedTextCommand},
  });
  if('status'in catalog)throw new Error('Invalid shipped KWDJ typing renderer catalog');
  return catalog;
}
