// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// Resolve the single setting with the pinned npm's own loader. The "config"
// subcommand rejects workspaces, and forcing --prefix changes globalconfig.
// A fresh process preserves the actual cwd, relative npmrc paths and env.
import { createRequire } from 'node:module';
import { dirname } from 'node:path';

const cli = process.argv[2];
const require = createRequire(cli);
const Config = require('@npmcli/config');
const { definitions, flatten, nerfDarts, shorthands } = require('@npmcli/config/lib/definitions');
const config = new Config({
  npmPath: dirname(dirname(cli)), definitions, flatten, nerfDarts, shorthands,
  argv: [process.execPath, cli], warn: false,
});
await config.load();
process.stdout.write(config.get('dry-run') === false ? 'off' : 'blocked');
