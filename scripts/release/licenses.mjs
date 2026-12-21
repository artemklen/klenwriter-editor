// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import assert from 'node:assert/strict';

// npm and Cargo point at the bundled file. Only SPDX documents use a LicenseRef.
export const projectLicenseRef = 'LicenseRef-MITNC-1.0';
export const npmLicense = 'SEE LICENSE IN LICENSE';

export function checkCrateLicense(pkg) {
  assert.equal(pkg.license, null, `${pkg.name}: expected a file-only Cargo license`);
  assert.equal(pkg.license_file, 'LICENSE', `${pkg.name}: expected a package-local license file`);
}

// The versioned KWDJ corpus retains its own grants and byte-pinned file list.
export function readArtifactLicenses(artifact, read, input, directory) {
  const corpus = artifact.kind === 'corpus';
  const files = corpus ? ['LICENSE-APACHE', 'LICENSE-MIT', 'NOTICE'] : ['LICENSE', 'NOTICE'];
  const notices = new Map();
  for (const file of files) {
    const bytes = read(file);
    assert(bytes.length > 0);
    assert(bytes.equals(input(`${directory}/${file}`)), `${artifact.name}: packaged ${file} drift`);
    notices.set(file, bytes);
  }
  if (corpus) return { license: 'MIT OR Apache-2.0', notices };

  const bytes = notices.get('LICENSE');
  assert(bytes.equals(input('LICENSE')), `${artifact.name}: LICENSE differs from the project license`);
  const extractedText = bytes.toString('utf8');
  assert(extractedText.includes(`SPDX-License-Identifier: ${projectLicenseRef}`));
  return {
    license: projectLicenseRef,
    notices,
    extracted: { licenseId: projectLicenseRef, name: 'MIT + NO CLAUDE License', extractedText },
  };
}
