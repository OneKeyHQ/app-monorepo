// PROTO(wide-sidebar) — the web app's own build, with the page of components as its only entry.
import path from 'path';

import { rspack } from '@rspack/core';

const ROOT = path.resolve(__dirname, '../../../../../../..');
const at = (file: string) => path.join(ROOT, file);

require(at('development/env'));

const { createWebConfig } = require(
  at('development/rspack/rspack.web.config'),
) as typeof import('../../../../../../../development/rspack/rspack.web.config');

const config = createWebConfig({ basePath: at('apps/web') });
config.entry = path.join(__dirname, 'index.tsx');
config.plugins?.push(
  new rspack.NormalModuleReplacementPlugin(
    /background\/instance\/backgroundApiProxy$/,
    path.join(__dirname, 'background.ts'),
  ),
);
config.devServer = { ...config.devServer, open: false, host: '127.0.0.1' };

export default config;
