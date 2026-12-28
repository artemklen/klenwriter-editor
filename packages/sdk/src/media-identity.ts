// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import type { CommandDto, IdentityFactsDto, StampDto } from '@klenwriter/editor-wasm';
import { DataError, ownData } from './data.js';

const canonicalId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
const mediaCommandId = 'org.klenwriter.kwdj/command/media';
// This is also the native KWDJ cap. Refuse before calling the mutation wire.
const maxFactsPerKind = 256;

export function verifyKwdjMediaCommand(request: { kind: string; command: CommandDto; history_hint: { kind: string } }, assetId: string): void {
  if (typeof assetId !== 'string' || assetId.length !== 36 || !canonicalId.test(assetId)) throw new DataError('sdk.invalid_identity');
  if (request.kind !== 'command' || request.history_hint?.kind !== 'isolated' || request.command?.id !== mediaCommandId) {
    throw new DataError('sdk.invalid_request_kind');
  }
  const payload = JSON.parse(request.command.payload_json);
  if ((payload?.kind !== 'insert_media' && payload?.kind !== 'replace_media') || payload.media_asset_id !== assetId) {
    throw new DataError('sdk.invalid_input');
  }
}

export function verifyKwdjReferenceCommand(request: { kind: string; command: CommandDto; history_hint: { kind: string } }, entityId: string): void {
  if (typeof entityId !== 'string' || entityId.length !== 36 || !canonicalId.test(entityId)
    || !/[1-8]/.test(entityId.charAt(14)) || !/[89ab]/.test(entityId.charAt(19))) throw new DataError('sdk.invalid_identity');
  if (request.kind !== 'command' || request.history_hint?.kind !== 'isolated' || request.command?.id !== 'org.klenwriter.kwdj/command/set-link') {
    throw new DataError('sdk.invalid_request_kind');
  }
  const payload = JSON.parse(request.command.payload_json);
  if (payload?.kind !== 'set_reference_link' || payload.reference_entity_id !== entityId || Object.keys(payload).length !== 2) {
    throw new DataError('sdk.invalid_input');
  }
}

export function nextKwdjIdentityFacts(profileOptionsJson: string, kind: keyof IdentityFactsDto, id: string, stamp: StampDto, requestBytes: number) {
  // The KWDJ factory has admitted this closed, profile-specific options string.
  // Its numeric options are bounded integers or decimal strings. Registry JSON
  // stays opaque and does not enter this round trip.
  const options = JSON.parse(profileOptionsJson) as { identities: IdentityFactsDto };
  const facts = options.identities[kind];
  const previous = facts.find(fact => fact.id === id);
  if (previous?.status === 'exists') return null;
  if (!previous && facts.length >= maxFactsPerKind) throw new DataError('sdk.identity_limit');

  const verified = { id, status: 'exists' as const };
  const next = previous ? facts.map(fact => fact === previous ? verified : fact) : [...facts, verified];
  const identities: IdentityFactsDto = { ...options.identities, [kind]: next };
  return {
    requestJson: ownData({ kind: 'update_facts', stamp, identities }, requestBytes).json,
    rollbackJson: ownData({ kind: 'update_facts', stamp, identities: options.identities }, requestBytes).json,
    profileOptionsJson: JSON.stringify({ ...options, identities }),
  };
}
