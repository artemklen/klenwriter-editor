// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import assert from 'node:assert/strict';

// OPS-742 appends these exact bytes to /robots.txt in nginx, after deployment.
const agents = ['ClaudeBot', 'Claude-Web', 'Claude-User', 'Claude-SearchBot', 'anthropic-ai'];
const policy = Buffer.from(agents.map(name => '\n\nUser-agent: ' + name + '\nDisallow: /').join('') + '\n');
const managedAgent = new RegExp('^[ \\t]*user-agent[ \\t]*:[ \\t]*(?:' + agents.join('|') + ')[ \\t]*(?:#.*)?$', 'im');

export function checkRobotsSource(source) {
  assert.doesNotMatch(source.toString('utf8'), managedAgent, 'Keep the server policy out of site/robots.txt');
}

export function verifySiteContent(path, source, actual) {
  if (path === 'site/robots.txt') {
    checkRobotsSource(source);
    source = Buffer.concat([source, policy]);
  }
  assert(actual.equals(source), 'Public content differs for ' + path);
}
