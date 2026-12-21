// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// Synthetic collector controls. These are not browser or product observations.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { assessInteraction, collectInteractions, interactionValidators } from '../scripts/mounted-corpus/collect-interactions.mjs';
import { ENGINES, RESOURCE_KEYS } from '../scripts/mounted-corpus/protocol.mjs';

const root = new URL('../', import.meta.url);
const raw = (path, max) => {
  const bytes = readFileSync(new URL(path, root));
  assert(bytes.length <= max, path);
  return bytes;
};
// Use the original v1 source bytes for these data-only controls. The collector
// checks every hash against interaction-literals.json before reading any receipt.
const archived = JSON.parse(raw('contracts/mounted-e2e/v1.1/source-continuation47.json', 65536));
const retained = new Map(archived.authorities.map(row => [row.path, row.retained.path]));
const literalPath = 'contracts/mounted-e2e/v1/interaction-literals.json';
const schemaPath = 'contracts/mounted-e2e/v1/observation.schema.json';
const contract = JSON.parse(raw(literalPath, 65536));
const route = contract.routes.find(value => value.routeId === 'slash-keyboard-accept');
const validators = interactionValidators(JSON.parse(raw(schemaPath, 262144)));
const pin = path => {
  const bytes = raw(path, 262144);
  return { path, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
};
const native = { sessions: 0, snapshot_handles: 0, snapshot_bytes: '0', protected_cursors: 0 };
const binding = {
  runId: 'synthetic-slash-control', acceptedSource: contract.acceptedSource, sourceSHA: 'a'.repeat(40),
  build: { buildId: 'synthetic', wasm: { sha256: 'b'.repeat(64) } },
  scenarioPins: [pin(literalPath), pin(schemaPath)],
  nativeBaselines: ENGINES.map(engine => ({ engine, sample: { value: native } })),
};

function owner(input, state, fresh) {
  const zero = group => Object.fromEntries(RESOURCE_KEYS[group].map(key => [key, 0]));
  const resources = lifecycle => {
    const mounted = Object.fromEntries(Object.keys(RESOURCE_KEYS).filter(group => !['native', 'ui'].includes(group))
      .map(group => [group, zero(group)]));
    mounted.sdk.lifecycle = lifecycle;
    return { mounted, ui: fresh ? null : zero('ui') };
  };
  const sample = { rawJson: JSON.stringify(native), value: native, validation: 'valid' };
  return {
    elementToken: state.stamp.session, mountOrdinal: fresh ? 2 : 0, destroyOrdinal: fresh ? 3 : 1,
    input, originalInputBeforeDestroy: null, originalInputAfterDestroy: null,
    ready: { status: 'ready', response: { status: 'ok', value: { kind: 'state', state } } },
    calls: [], events: [], snapshots: [], context: null,
    destroy: { status: 'destroy_requested', sdk: { status: 'completed', response: { status: 'ok', value: { kind: 'destroyed' } } },
      recovery: null, callbackFailure: null },
    resourcesBefore: resources('ready'), resourcesAfter: resources('destroyed'),
    nativeBefore: { ...sample, source: 'module.resourceCounts', timing: 'before_owner_construction' },
    nativeAfter: { ...sample, source: 'mounted.nativeResources', timing: 'after_destroy_settlement' },
  };
}

// Use distinct IDs so the control also checks substitution in the nested selection.
const ids = { R: 'root', P: 'paragraph', T: 'text', I: 'inserted', S: 'split', U: 'tail' };
const position = point => ({ ...point, node: ids[point.node] });
const range = ({ anchor, focus }) => ({ anchor: position(anchor), focus: position(focus) });

// Isolate a missing-node outcome while keeping the transport and command checks intact.
function receipt(engine, accepted) {
  const edited = accepted ? route.after : route.before;
  const checkpoints = ['prepared', 'before', 'after', 'undo', 'redo', 'reopen'].map((label, index) => {
    const fresh = label === 'reopen';
    const changed = ['after', 'redo', 'reopen'].includes(label) && accepted;
    const snapshot = label === 'prepared' ? route.input : changed ? edited : route.before;
    const revision = String(fresh ? 0 : index);
    const stamp = { session: fresh ? 'fresh' : 'original', generation: '0', revision, selection_epoch: revision, history_epoch: revision };
    const selected = label === 'prepared' ? route.selectionSetup : changed ? route.selectionAfter : route.selectionBefore;
    const state = { stamp, root: ids.R, selection: fresh ? null : range(selected),
      stored_marks: null, dirty: !fresh, saved_revision: '0',
      history: { undo_entries: changed && !fresh ? '1' : '0', redo_entries: label === 'undo' ? '1' : '0', retained_bytes: '0' } };
    const roles = Object.entries(changed ? route.rolesAfter : route.rolesBefore);
    const nodes = roles.map(([id, path]) => {
      const item = path.reduce((node, i) => node.content[i], JSON.parse(snapshot.utf8));
      const children = roles.filter(([, p]) => p.length === path.length + 1 && path.every((v, i) => p[i] === v));
      return { path, node: { stamp, id: ids[id], parent: path.length === 0 ? null : path.length === 1 ? ids.R : id === 'U' ? ids.S : ids.P,
        type_id: item.type ?? '', primitive: item.type === 'text' ? 'text' : id === 'R' ? 'root' : 'text_block',
        attributes: {}, marks: [], text: item.text ?? null, children: children.map(([role]) => ids[role]), changed_revision: revision,
        stats: { authored_nodes: '0', text_utf8: '0', text_utf16: '0', height: '0' } } };
    });
    return { label, state, nodes, snapshot, eventCount: Math.max(0, index - 1), nativeTraceEnd: index < 2 ? 0 : 1,
      ordinaryInputCount: 5, uiResultCount: 1, focus: { editor: true }, resources: null };
  });
  const [prepared, before, after, , , reopen] = checkpoints;
  const original = owner(route.input, prepared.state, false);
  for (const index of [2, 3, 4]) {
    const a = checkpoints[index - 1].state, b = checkpoints[index].state;
    original.events.push({ sequence: String(index - 1), before: a.stamp, after: b.stamp,
      selection_before: a.selection, selection_after: b.selection, stored_marks_before: null, stored_marks_after: null,
      dirty_before: a.dirty, dirty_after: b.dirty, history: b.history,
      change: { kind: 'document', from_revision: a.stamp.revision, to_revision: b.stamp.revision,
        impact: { upserted: [], removed: [], ancestors_before: [], ancestors_after: [], root_order_changed: true } } });
  }
  const requestJson = JSON.stringify({ kind: 'command', stamp: before.state.stamp, history_hint: { kind: 'isolated' },
    command: { id: route.commandId, payload_json: JSON.stringify({ ...route.intent, range: range(route.intent.range) }) } });
  const response = { status: 'ok', value: { kind: 'mutation', effect: 'changed', state: after.state, presentation: null } };
  const responseJson = JSON.stringify(response);
  const observation = {
    protocol: contract.protocol, runId: binding.runId, engine, routeId: route.routeId, scope: 'Synthetic collector control',
    binding: { sourceSHA: binding.sourceSHA, buildId: binding.build.buildId, wasmSha256: binding.build.wasm.sha256 },
    literalPin: binding.scenarioPins[0], stop: { status: 'completed', phase: 'complete', reason: null },
    original, fresh: owner(edited, reopen.state, true), checkpoints,
    nativeTrace: [{ ordinal: 0, method: 'call', requestJson, responseJson, error: null }],
    nativeTraceBytes: Buffer.byteLength(requestJson + responseJson), nativeTraceOverflow: false,
    ordinaryInputs: [...'/para'].map(dataHint => ({ dataHint, isTrusted: true })),
    uiReady: null, uiResults: [{ status: 'submitted', action: 'org.klenwriter.kwdj/slash/paragraph', submission: { status: 'completed', response } }],
    commands: [], browserEvents: [], focusSetup: null, errors: [], cspViolations: [],
  };
  const assessment = assessInteraction({ observation, route, binding, harnessError: null, contract, pin: observation.literalPin, validators });
  return { format: 'mounted-corpus-interaction-receipt/1', runId: binding.runId, engine, routeId: route.routeId,
    observation, assessment, harnessError: null, pageErrors: [], externalRequests: [] };
}

const check = (value, name) => value.checks.find(row => row.name === name);
const status = ({ integrity, requirement, cleanup, blocking }) => ({ integrity, requirement, cleanup, blocking });
const gap = { integrity: 'PASS', requirement: 'GAP', cleanup: 'MET', blocking: true };
const genuine = receipt('webkit', false);
const changed = receipt('chromium', false);
const complete = receipt('firefox', true);
const selection = 'selection after actual mutation';
const identities = 'Redo same final identities';
const artifacts = new Map();
for (const item of [genuine, changed, complete]) {
  const saved = JSON.parse(JSON.stringify(item));
  if (item === changed) {
    assert.equal(check(saved.assessment, selection).status, 'GAP');
    check(saved.assessment, selection).status = 'MET';
  }
  artifacts.set('interactions/' + item.engine + '/' + route.routeId + '.json', Buffer.from(JSON.stringify(saved)));
}
const readArtifact = (path, max) => {
  if (!path.startsWith('interactions/')) return raw(retained.get(path) ?? path, max);
  const bytes = artifacts.get(path);
  if (!bytes) throw new Error('Unrelated synthetic route');
  assert(bytes.length <= max);
  return bytes;
};
const report = await collectInteractions({ runBinding: binding, readArtifact });
const row = item => report.rows.find(value => value.engine === item.engine && value.routeId === item.routeId);

test('OSR-326 missing I, S and U survive JSON as a blocking behavior GAP', () => {
  assert.deepEqual(status(genuine.assessment), gap);
  const redo = check(genuine.assessment, identities);
  assert.deepEqual(JSON.parse(JSON.stringify(redo)), redo);
  for (const side of [redo.actual, redo.expected]) assert.deepEqual(side, { ...ids, I: null, S: null, U: null });
  assert.deepEqual(status(row(genuine)), gap);
  assert.deepEqual(row(genuine).checks, genuine.assessment.checks);
});

test('OSR-326 missing selection nodes remain explicit on both ends of a saved GAP', () => {
  const selected = check(genuine.assessment, selection);
  assert.equal(selected.status, 'GAP');
  assert.deepEqual(JSON.parse(JSON.stringify(selected)), selected);
  assert.equal(selected.expected.anchor.node, null);
  assert.equal(selected.expected.focus.node, null);
  assert.deepEqual(status(row(genuine)), gap);
  assert.deepEqual(check(row(genuine), selection), selected);
});

test('OSR-326 collector distinguishes a tampered check from an intact GAP in the same run', () => {
  assert.deepEqual(status(changed.assessment), gap);
  assert.deepEqual(status(row(changed)), { integrity: 'FAIL', requirement: 'OBSERVATION', cleanup: 'UNKNOWN', blocking: true });
  assert.match(row(changed).checks[0].actual.message, /Saved interaction assessment differs from independent recomputation/);
  assert.deepEqual(status(row(genuine)), gap);
});

test('OSR-326 complete slash observation keeps exact identities, selection and all passing checks', () => {
  assert.deepEqual(status(row(complete)), { integrity: 'PASS', requirement: 'MET', cleanup: 'MET', blocking: false });
  assert.deepEqual(row(complete).checks, complete.assessment.checks);
  assert.deepEqual(check(row(complete), identities).actual, ids);
  assert.deepEqual(check(row(complete), selection).expected, range(route.selectionAfter));
});
