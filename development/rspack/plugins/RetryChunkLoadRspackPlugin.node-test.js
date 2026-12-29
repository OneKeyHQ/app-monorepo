const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { after, before, test } = require('node:test');
const vm = require('node:vm');

const { rspack } = require('@rspack/core');
const { transformSync } = require('@swc/core');

const filename = path.join(__dirname, 'RetryChunkLoadRspackPlugin.ts');
const pluginModule = { exports: {} };
const source = transformSync(fs.readFileSync(filename, 'utf8'), {
  filename,
  jsc: { parser: { syntax: 'typescript' }, target: 'es2022' },
  module: { type: 'commonjs' },
}).code;
vm.runInNewContext(
  source,
  { exports: pluginModule.exports, require },
  { filename },
);
const { createRetryChunkLoadRspackPlugin } = pluginModule.exports;

const chunkLoadingGlobal = 'onekeyTestChunks';
let fixtureDir;
let outputDir;

before(async () => {
  fixtureDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onekey-chunk-retry-'));
  outputDir = path.join(fixtureDir, 'dist');
  fs.writeFileSync(
    path.join(fixtureDir, 'index.js'),
    "globalThis.loadFixture = () => import('./lazy.js').then(({ default: value, loadChild }) => { globalThis.loadChild = loadChild; return value; });",
  );
  fs.writeFileSync(
    path.join(fixtureDir, 'lazy.js'),
    "export default 'loaded'; export const loadChild = () => import(/* webpackPrefetch: true */ './leaf.js');",
  );
  fs.writeFileSync(path.join(fixtureDir, 'leaf.js'), "export default 'leaf';");

  const compiler = rspack({
    context: fixtureDir,
    mode: 'production',
    target: 'web',
    entry: './index.js',
    optimization: { runtimeChunk: 'single' },
    output: {
      path: outputDir,
      publicPath: '/assets/',
      chunkFilename: '[id].[contenthash].js',
      chunkLoadingGlobal,
    },
    plugins: [createRetryChunkLoadRspackPlugin({ maxRetries: 2 })],
  });
  try {
    const stats = await new Promise((resolve, reject) => {
      compiler.run((error, result) => {
        if (error) reject(error);
        else resolve(result);
      });
    });
    assert.equal(stats.hasErrors(), false, stats.toString('errors-warnings'));
  } finally {
    await new Promise((resolve, reject) => {
      compiler.close((error) => {
        if (error) reject(error);
        else resolve();
      });
    });
  }
});

after(() => {
  if (fixtureDir) fs.rmSync(fixtureDir, { recursive: true, force: true });
});

function loadBuiltFixture(failures) {
  const requests = [];
  const loaderErrors = [];
  const prefetches = [];
  const context = vm.createContext({ setTimeout: queueMicrotask });
  context.self = context;
  const evaluate = (asset) => {
    vm.runInContext(
      fs.readFileSync(path.join(outputDir, asset), 'utf8'),
      context,
      {
        filename: asset,
      },
    );
  };

  evaluate('runtime.js');
  context[chunkLoadingGlobal].push([
    ['test-runtime-hook'],
    {},
    (requireChunk) => {
      assert.equal(typeof requireChunk.f.prefetch, 'function');
      requireChunk.E = (chunkId) => prefetches.push(chunkId);
      requireChunk.l = (url, done) => {
        requests.push(url);
        if (requests.length <= failures) {
          done({ type: 'error', target: { src: url } });
          return;
        }
        evaluate(path.basename(url.split('?')[0]));
        done({ type: 'load', target: { src: url } });
      };
      const loadJs = requireChunk.f.j;
      requireChunk.f.j = (chunkId, promises, fetchPriority) => {
        loadJs(chunkId, promises, fetchPriority);
        for (const promise of promises) {
          void promise.catch((error) => {
            loaderErrors.push(error);
          });
        }
      };
    },
  ]);
  evaluate('main.js');
  return { load: context.loadFixture, requests, loaderErrors, prefetches };
}

test('returns the original loader error when all retries fail', async () => {
  const fixture = loadBuiltFixture(Infinity);
  await assert.rejects(fixture.load(), (error) => {
    assert.equal(error, fixture.loaderErrors.at(-1));
    assert.equal(error.name, 'ChunkLoadError');
    assert.equal(error.type, 'error');
    assert.equal(error.request, fixture.requests[2]);
    assert.match(error.message, /Loading chunk .* failed/);
    return true;
  });
  assert.equal(fixture.requests.length, 3);
  assert.deepEqual(fixture.prefetches, []);
  const [original, ...retries] = fixture.requests;
  assert.deepEqual(retries, [
    `${original}?cache-bust=true&retry-attempt=1`,
    `${original}?cache-bust=true&retry-attempt=2`,
  ]);

  await assert.rejects(fixture.load(), { name: 'ChunkLoadError' });
  assert.deepEqual(fixture.requests.slice(3), [original, ...retries]);
});

test('concurrent imports share retries and load the built chunk on recovery', async () => {
  const fixture = loadBuiltFixture(1);
  assert.deepEqual(await Promise.all([fixture.load(), fixture.load()]), [
    'loaded',
    'loaded',
  ]);
  assert.equal(fixture.requests.length, 2);
  assert.equal(
    fixture.requests[1],
    `${fixture.requests[0]}?cache-bust=true&retry-attempt=1`,
  );
  assert.equal(fixture.prefetches.length, 1);
  assert.equal(await fixture.load(), 'loaded');
  assert.equal(fixture.requests.length, 2);
});
