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

test('mobile Harness excludes CreatePasscodePage bootRecovery and NativeStorageBootstrapRoot busyFeedback jsdom suites', () => {
  assert.match(
    '/repo/packages/kit/src/views/Onboardingv2/pages/CreatePasscodePage.bootRecovery.native.test.tsx',
    ignoredTestPath,
  );
  assert.match(
    '/repo/apps/mobile/src/backgroundThread/NativeStorageBootstrapRoot.busyFeedback.test.tsx',
    ignoredTestPath,
  );
});

test('mobile Harness keeps sibling onboarding and native harness suites eligible', () => {
  assert.doesNotMatch(
    '/repo/packages/kit/src/views/Onboardingv2/pages/CreatePasscodePage.native.test.tsx',
    ignoredTestPath,
  );
  assert.doesNotMatch(
    '/repo/apps/mobile/e2e/hermes-smoke.harness.ts',
    ignoredTestPath,
  );
});
