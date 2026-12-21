// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, posix, relative, resolve, sep } from 'node:path';

export default {
  plugins: [{
    name: 'klenwriter-snippets',
    apply: 'build',
    generateBundle(_, bundle) {
      // Vite emits the WASM and glue from the SDK's new URL() calls.
      // The glue still imports ./snippets/… relative to its own output file.
      const glue = Object.values(bundle).find(file =>
        file.type === 'asset' && file.names.includes('editor_wasm.js'));
      if (!glue) throw new Error('Expected Vite to emit editor_wasm.js');

      const source = dirname(resolve(import.meta.dirname, glue.originalFileNames[0]));
      const snippets = readdirSync(join(source, 'snippets'), { recursive: true, withFileTypes: true });
      for (const entry of snippets) {
        if (!entry.isFile()) continue;
        const path = join(entry.parentPath, entry.name);
        const name = relative(source, path).split(sep).join('/');
        this.emitFile({
          type: 'asset',
          fileName: posix.join(posix.dirname(glue.fileName), name),
          source: readFileSync(path),
        });
      }
    },
  }],
};
