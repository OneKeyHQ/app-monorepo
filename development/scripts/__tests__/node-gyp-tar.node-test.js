/* cspell:words devdir */

const assert = require('node:assert/strict');
const { execFile } = require('node:child_process');
const { createHash, randomBytes } = require('node:crypto');
const { once } = require('node:events');
const fs = require('node:fs');
const { createServer } = require('node:http');
const { createRequire } = require('node:module');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { promisify } = require('node:util');
const { gzipSync } = require('node:zlib');

const tar = require('tar');

const run = promisify(execFile);
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

test('native modules and Electron rebuild use the root node-gyp', () => {
  const cli = require.resolve('node-gyp/bin/node-gyp.js');
  assert.equal(
    require('node-gyp/package.json').version,
    require('../../../package.json').dependencies['node-gyp'],
  );
  for (const dependency of ['node-addon-api', '@electron/rebuild']) {
    const fromDependency = createRequire(require.resolve(dependency));
    assert.equal(fromDependency.resolve('node-gyp/bin/node-gyp.js'), cli);
  }
});

test('node-gyp installs headers and checks the entire download', async (t) => {
  const cli = require.resolve('node-gyp/bin/node-gyp.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'node-gyp-tar-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const target = process.versions.node;
  const name = `node-v${target}-headers.tar.gz`;
  const file = path.join(dir, 'headers.tar');
  fs.writeFileSync(path.join(dir, 'node.h'), 'fixture header');
  await tar.create({ cwd: dir, file, prefix: `node-v${target}/include/node` }, [
    'node.h',
  ]);
  // The extractor may finish at the tar terminator while the download still has data.
  const archive = fs.readFileSync(file);
  const body = gzipSync(Buffer.concat([archive, randomBytes(256 * 1024)]));
  let expected = sha256(body);
  const lib = Buffer.from('fixture node.lib');
  const server = createServer((req, res) => {
    if (req.url.endsWith('/SHASUMS256.txt')) {
      res.end(
        `${expected}  ${name}\n${sha256(lib)}  win-${process.arch}/node.lib\n`,
      );
    } else if (req.url.endsWith('/node.lib')) {
      res.end(lib);
    } else if (req.url.endsWith(`/${name}`)) {
      res.end(body);
    } else {
      res.writeHead(404).end();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((done) => server.close(done)));
  const install = (dest) =>
    run(
      process.execPath,
      [
        cli,
        'install',
        target,
        `--devdir=${path.join(dir, dest)}`,
        `--dist-url=http://127.0.0.1:${server.address().port}`,
        '--noproxy=127.0.0.1',
      ],
      { timeout: 15_000 },
    );
  await install('valid');
  assert.equal(
    fs.readFileSync(
      path.join(dir, 'valid', target, 'include/node/node.h'),
      'utf8',
    ),
    'fixture header',
  );
  expected = sha256(gzipSync(archive));
  await assert.rejects(install('mismatch'), (error) => {
    assert.ok(
      error.stderr.includes(
        `local checksum ${sha256(body)} not match remote ${expected}`,
      ),
      error.stderr,
    );
    return true;
  });
});
