// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// The sink validates the literal configured path before doing any output I/O.
// Keep the native macOS path there. On Linux back just this test's output with
// a fresh directory, without creating /private/tmp or redirecting other files.
export async function withReceiptOutput(t, run) {
  const scratch = await fs.mkdtemp(join(tmpdir(), 'a66-human-control-'));
  const parent = '/private/tmp';
  const name = 'osr66-human-synthetic-controls-' + randomUUID();
  const configuredOut = join(parent, name);
  const out = process.platform === 'darwin' ? configuredOut : join(scratch, name);
  try {
    await assert.rejects(fs.lstat(out), { code: 'ENOENT' });
    if (out !== configuredOut) {
      const { lstat, mkdir, writeFile, rename } = fs;
      const local = path => typeof path === 'string' && (path === configuredOut || path.startsWith(configuredOut + '/'))
        ? out + path.slice(configuredOut.length) : path;
      t.mock.method(fs, 'lstat', (path, ...args) => lstat(path === parent ? scratch : local(path), ...args));
      t.mock.method(fs, 'mkdir', (path, ...args) => mkdir(local(path), ...args));
      t.mock.method(fs, 'writeFile', (path, ...args) => writeFile(local(path), ...args));
      t.mock.method(fs, 'rename', (from, to) => rename(local(from), local(to)));
      syncBuiltinESMExports();
    }
    try {
      await run({ scratch, out, configuredOut });
    } finally {
      await fs.rm(out, { recursive: true, force: true });
    }
  } finally {
    if (out !== configuredOut) {
      t.mock.restoreAll();
      syncBuiltinESMExports();
    }
    await fs.rm(scratch, { recursive: true, force: true });
  }
}
