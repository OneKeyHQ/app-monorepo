const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const { buildTscInvocation } = require('./tsc-check');

test('keeps the CI build info path and isolates local worktrees by real path', () => {
  const rootDir = path.resolve(__dirname, '../..');
  const cacheFolder = path.join(rootDir, '.yarn/cache');
  const buildInfo = (env) => {
    const { args } = buildTscInvocation({ rootDir, cacheFolder, env });
    return args[args.indexOf('--tsBuildInfoFile') + 1];
  };
  const shared = path.join(cacheFolder, '.app-mono-ts-cache');
  const realRoot = fs.realpathSync(rootDir);
  const hash = createHash('sha256')
    .update(process.platform === 'win32' ? realRoot.toLowerCase() : realRoot)
    .digest('hex')
    .slice(0, 8);

  assert.equal(buildInfo({ CI: 'true' }), shared);
  assert.equal(buildInfo({}), `${shared}-${hash}`);
});
