// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { identity } from './package-identity.mjs';

// The workspace writes its SDK identity before compilation and native build info
// at the end. A standalone test:sdk in a clean checkout needs the same build.
if (!existsSync('artifacts/sdk-build-identity.json') || !existsSync('artifacts/native-build-info.json')) {
  if (!existsSync('.tools/bin/wasm-bindgen')) {
    execFileSync('cargo', ['install', 'wasm-bindgen-cli', '--version', identity.versions.wasmBindgenAbi,
      '--locked', '--root', '.tools'], { stdio: 'inherit' });
  }
  execFileSync(process.execPath, ['scripts/build-workspace.mjs'], { stdio: 'inherit' });
}

// Always verify the build identity and regenerate the packet before its first reader.
await import('./prepare-typography-fixture.mjs');
