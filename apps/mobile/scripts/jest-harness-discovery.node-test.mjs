import assert from 'node:assert/strict';
import test from 'node:test';

import harnessConfig from '../jest.harness.config.mjs';

const primeHooksPath = '/repo/packages/kit/src/views/Prime/hooks';
const webEmbedTest = `${primeHooksPath}/usePrimePaymentMethods.web-embed.test.ts`;
const ignoredTestPath = new RegExp(
  harnessConfig.testPathIgnorePatterns.join('|'),
);

test('mobile Harness excludes the Prime Web Embed jsdom suite', () => {
  assert.match(webEmbedTest, ignoredTestPath);
});

test('mobile Harness keeps other Prime payment test paths eligible', () => {
  assert.doesNotMatch(
    `${primeHooksPath}/usePrimePaymentMethods.native.test.tsx`,
    ignoredTestPath,
  );
  assert.doesNotMatch(`${webEmbedTest}x`, ignoredTestPath);
});
