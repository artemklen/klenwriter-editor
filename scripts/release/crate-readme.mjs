// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import assert from 'node:assert/strict';
import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { identity } from '../package-identity.mjs';

const docs = identity.repository + '/blob/main/';
const required = [
  'docs/versioning.md#rust-package-matrix',
  'docs/quickstart-rust.md#run-with-cratesio',
  'docs/quickstart-vanilla.md#start-with-npm',
];

function checkDestination(href, label) {
  if (!href.startsWith(docs)) {
    assert(/^https:\/\/(?:crates\.io|docs\.rs|www\.npmjs\.com)\//.test(href) && URL.canParse(href),
      label + ' expected a public HTTPS link: ' + href);
    return;
  }
  const path = href.slice(docs.length);
  assert(/^(?:docs|packages)\/(?:[\w-]+\/)*[\w.-]+\.md(?:#[\w-]+)?$/.test(path), label + ' invalid project link: ' + href);
  const [file, anchor] = path.split('#');
  const resource = new URL('../../' + file, import.meta.url);
  assert(lstatSync(resource, { throwIfNoEntry: false })?.isFile(), label + ' missing link target: ' + href);
  if (anchor) {
    const headings = readFileSync(resource, 'utf8').matchAll(/^#{1,6} (.+)$/gm);
    const slugs = Array.from(headings, ([, title]) => title.toLowerCase().replace(/[^\w -]/g, '').replaceAll(' ', '-'));
    assert(slugs.includes(anchor), label + ' missing link heading: ' + href);
  }
}

// Check both the workspace package and the unpacked Cargo archive. Cargo can
// include a README yet suppress its display in the registry via readme = false.
export function checkCrateReadme(pkg, directory) {
  const label = pkg.name + ' README.md';
  assert.equal(pkg.readme, 'README.md', label + ' must be selected by Cargo');
  const file = join(directory, 'README.md');
  assert(lstatSync(file, { throwIfNoEntry: false })?.isFile(), label + ' missing or not a regular file');
  const text = readFileSync(file, 'utf8');
  assert(text.startsWith('# ' + pkg.name + '\n'), label + ' must identify the crate');
  assert(text.includes('Stable Rust API'), label + ' must state API stability');

  // These short crate guides use inline Markdown links. Reject other link
  // forms so local reference definitions and HTML targets cannot go unchecked.
  const found = new Set();
  const plain = text.replace(/`[^`\n]*`/g, 'code')
    .replace(/(!?)\[([^\[\]\n]+)\]\(([^\s()<>]+)\)/g, (_, image, title, href) => {
      checkDestination(href, label);
      if (!image && title.trim()) found.add(href);
      return title;
    });
  assert(!/[\[\]<>]|\b(?:file|https?):\/\//i.test(plain), label + ' unsupported link markup');
  for (const route of required) assert(found.has(docs + route), label + ' missing link: ' + route);
}
