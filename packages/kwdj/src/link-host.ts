// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import { runMountedHostService, runMountedReferenceHostService } from '@klenwriter/editor-dom';
import type { MountedHostRequests, MountedHostServiceStart } from '@klenwriter/editor-dom';
import type { HostLinkChoice, HostLinkRequest, HostReferenceIdentity, HostReferencePickerRequest, HostServices } from '@klenwriter/editor-sdk';
import { kwdjCommand } from './index.js';

export function isReferenceId(value: unknown): value is string {
  return typeof value === 'string' && value.length === 36
    && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(value);
}

export interface KwdjReferencePickerOptions {
  readonly services: Pick<HostServices, 'pickReference'>;
  readonly focusScope?: HTMLElement;
}

/** Mark the original selected text. Search, permissions and display names belong to the host. */
export function runKwdjReferencePicker(requests: MountedHostRequests, options: KwdjReferencePickerOptions): MountedHostServiceStart {
  const {services: {pickReference}, focusScope} = options;
  return runMountedReferenceHostService<HostReferencePickerRequest, HostReferenceIdentity>(requests, {
    request: {kind:'create'},
    service: (request,context) => pickReference ? pickReference(request,context) : Promise.resolve({status:'unavailable'}),
    ...(focusScope === undefined ? {} : {focusScope}),
    restoreRefusalFocus: true,
    command(value) {
      if (!isReferenceId(value?.entityId) || Object.keys(value).length !== 1) throw new TypeError('Invalid reference choice');
      return kwdjCommand({kind:'set_reference_link',reference_entity_id:value.entityId});
    },
  });
}

export interface KwdjLinkDialogOptions {
  readonly request: HostLinkRequest;
  readonly services: Pick<HostServices, 'editLink'>;
  readonly focusScope?: HTMLElement;
}

/** Apply a host dialog’s result to the original selected range. */
export function runKwdjLinkDialog(requests: MountedHostRequests, options: KwdjLinkDialogOptions): MountedHostServiceStart {
  const {request, services: {editLink}, focusScope} = options;
  const editing = request.kind === 'edit';
  return runMountedHostService<HostLinkRequest, HostLinkChoice>(requests, {
    request,
    service: (request,context) => editLink ? editLink(request,context) : Promise.resolve({status:'unavailable'}),
    ...(focusScope === undefined ? {} : {focusScope}),
    restoreRefusalFocus: true,
    command(choice) {
      if (choice.kind === 'set' && typeof choice.link?.href === 'string'
        && (choice.link.title === undefined || typeof choice.link.title === 'string')) {
        return kwdjCommand({kind:'set_link',href:choice.link.href,title:choice.link.title ?? null});
      }
      if (choice.kind === 'remove' && editing) return kwdjCommand({kind:'unset_link'});
      throw new TypeError('Invalid link dialog result');
    },
  });
}
