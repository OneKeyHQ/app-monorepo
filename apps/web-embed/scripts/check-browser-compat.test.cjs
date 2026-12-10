const assert = require('node:assert/strict');
const { test } = require('node:test');

const { CHROMIUM_BASELINE_VERSION } = require('./browser-compat-baseline');
const { inspectJavaScript } = require('./check-browser-compat');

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
