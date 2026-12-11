// cspell:ignore lavamoat
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const { CHROMIUM_BASELINE_VERSION } = require('./browser-compat-baseline');
const { inspectJavaScript } = require('./check-browser-compat');

const scriptPath = path.join(__dirname, 'check-browser-compat.js');

function withTempBuildDir(callback) {
  const dir = fs.mkdtempSync(
    path.join(os.tmpdir(), 'onekey-web-embed-compat-'),
  );
  try {
    callback(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function runCli(args) {
  return spawnSync(process.execPath, [scriptPath, ...args], {
    encoding: 'utf8',
  });
}

test('default Chromium 67 gate rejects optional chaining and nullish coalescing', () => {
  const failures = [];
  inspectJavaScript(
    'const ready = ({ ready: true })?.ready ?? false; void ready;',
    'default-chromium-67.js',
    failures,
  );
  assert.deepEqual(
    failures.map(({ reason }) => reason),
    ['nullish coalescing', 'OptionalMemberExpression'],
  );
});

test('accepts syntax supported by the explicit Chromium 80 baseline', () => {
  const failures = [];
  inspectJavaScript(
    `
      const nested = value?.nested?.[0] ?? 1;
      class Example {
        static field = 1_000;
        #private = 2;
      }
      export * as namespace from './namespace.js';
      void new Example();
      void nested;
    `,
    'chromium-80-supported.js',
    failures,
    { baseline: CHROMIUM_BASELINE_VERSION },
  );
  assert.deepEqual(failures, []);
});

test('rejects syntax introduced after the explicit Chromium 80 baseline', () => {
  const failures = [];
  inspectJavaScript(
    'let value; value ??= 1; /value/d; class Future { #method() {} }',
    'post-chromium-80.js',
    failures,
    { baseline: CHROMIUM_BASELINE_VERSION },
  );
  assert.deepEqual(
    failures.map(({ reason }) => reason),
    [
      'assignment operator ??=',
      'regular expression flag d',
      'ClassPrivateMethod',
    ],
  );
});

test('CLI default mode verifies 5-entry Rspack layout with Chromium 67 syntax', () => {
  withTempBuildDir((dir) => {
    const entries = [
      'release-meta.js',
      'web-embed.runtime.0123456789.js',
      'web-embed.vendor.0123456789.js',
      'web-embed.sentry.0123456789.js',
      'web-embed.main.0123456789.js',
    ];
    for (const file of entries) {
      fs.writeFileSync(path.join(dir, file), 'var ok = true;');
    }
    fs.writeFileSync(
      path.join(dir, 'index.html'),
      `<!doctype html><html><head>${entries
        .map((file) => `<script src="./${file}"></script>`)
        .join('')}</head></html>`,
    );

    const pass = runCli([`--build-dir=${dir}`]);
    assert.equal(pass.status, 0, pass.stderr);
    assert.match(pass.stdout, /Chromium 67 syntax compatibility/);

    fs.writeFileSync(
      path.join(dir, 'web-embed.main.0123456789.js'),
      'const ready = ({ ready: true })?.ready ?? false; void ready;',
    );
    const fail = runCli([`--build-dir=${dir}`]);
    assert.equal(fail.status, 1);
    assert.match(fail.stderr, /uses unsupported Chromium 67 syntax/);
  });
});

test('CLI --baseline=80 and --lavamoat verify 3-entry protected candidate layout with SRI and Chromium 80 syntax', () => {
  withTempBuildDir((dir) => {
    const entries = [
      'lavamoat-runtime.0123456789.bundle.js',
      'web-embed-sentry.abcdef0123.bundle.js',
      'main.9876543210.bundle.js',
    ];
    const sri = (content) =>
      `sha384-${crypto.createHash('sha384').update(content).digest('base64')}`;
    const validScript =
      'const ready = ({ ready: true })?.ready ?? false; void ready;';
    for (const file of entries) {
      fs.writeFileSync(path.join(dir, file), validScript);
    }
    fs.writeFileSync(
      path.join(dir, 'index.html'),
      `<!doctype html><html><head>${entries
        .map(
          (file) =>
            `<script src="./${file}" integrity="${sri(validScript)}"></script>`,
        )
        .join('')}</head></html>`,
    );

    for (const flag of ['--baseline=80', '--lavamoat']) {
      const pass = runCli([flag, `--build-dir=${dir}`]);
      assert.equal(pass.status, 0, pass.stderr);
      assert.match(pass.stdout, /Chromium 80 syntax compatibility/);
    }

    // Stale SRI hash after script content change must fail
    fs.writeFileSync(path.join(dir, 'main.9876543210.bundle.js'), 'void 1;');
    const failStaleSri = runCli(['--baseline=80', `--build-dir=${dir}`]);
    assert.equal(failStaleSri.status, 1);
    assert.match(failStaleSri.stderr, /SRI mismatch/);

    const badSyntaxScript = 'let value; value ??= 1;';
    fs.writeFileSync(
      path.join(dir, 'main.9876543210.bundle.js'),
      badSyntaxScript,
    );
    fs.writeFileSync(
      path.join(dir, 'index.html'),
      `<!doctype html><html><head>${entries
        .map(
          (file) =>
            `<script src="./${file}" integrity="${sri(
              file === 'main.9876543210.bundle.js'
                ? badSyntaxScript
                : validScript,
            )}"></script>`,
        )
        .join('')}</head></html>`,
    );
    const failSyntax = runCli(['--baseline=80', `--build-dir=${dir}`]);
    assert.equal(failSyntax.status, 1);
    assert.match(failSyntax.stderr, /uses unsupported Chromium 80 syntax/);

    fs.writeFileSync(
      path.join(dir, 'main.9876543210.bundle.js'),
      'const ok = true; void ok;',
    );
    fs.writeFileSync(
      path.join(dir, 'index.html'),
      `<!doctype html><html><head>${entries
        .map((file) => `<script src="./${file}"></script>`)
        .join('')}</head></html>`,
    );
    const failSri = runCli(['--baseline=80', `--build-dir=${dir}`]);
    assert.equal(failSri.status, 1);
    assert.match(failSri.stderr, /SRI integrity/);
  });
});
