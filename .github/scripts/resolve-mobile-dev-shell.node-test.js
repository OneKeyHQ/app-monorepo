const assert = require('node:assert/strict');
const { test } = require('node:test');

const { resolveForCI } = require('./resolve-mobile-dev-shell');

const shellInputKey = 'a'.repeat(64);
const android = {
  platform: 'android',
  architecture: 'arm64-v8a',
  artifactFile: 'OneKeyWallet-DevShell-android-arm64-v8a.apk',
  resourcePlatform: 'android',
  shellInputKey,
  exactTag: `mobile-dev-shell-input-v3-android-arm64-v8a-${shellInputKey}`,
};

test('uses forwarded compatibility to detect a shell published while queued', async () => {
  const result = await resolveForCI({
    platform: 'android',
    expectedTag: android.exactTag,
    compatibilityJson: JSON.stringify(android),
    computeCompatibility: () => assert.fail('snapshot should not be required'),
    lookup: async ({ compatibility }) => {
      assert.deepEqual(compatibility, android);
      return { exists: true, tag: compatibility.exactTag };
    },
  });
  assert.equal(result.exists, true);
  assert.equal(result.tag, android.exactTag);
});

test('computes compatibility for manual requests and propagates a missing tag', async () => {
  const result = await resolveForCI({
    platform: 'android',
    computeCompatibility: ({ platform }) => {
      assert.equal(platform, 'android');
      return android;
    },
    lookup: async ({ compatibility }) => ({
      exists: false,
      tag: compatibility.exactTag,
    }),
  });
  assert.equal(result.exists, false);
  assert.deepEqual(result.compatibility, android);
});

test('rejects pre-resolved platform or tag mismatches before querying GHCR', async () => {
  for (const { platform, expectedTag } of [
    { platform: 'ios', expectedTag: android.exactTag },
    { platform: 'android', expectedTag: 'wrong-tag' },
    { platform: 'android', expectedTag: undefined },
  ]) {
    await assert.rejects(
      resolveForCI({
        platform,
        expectedTag,
        compatibilityJson: JSON.stringify(android),
        lookup: async () => assert.fail('mismatch must not reach GHCR'),
      }),
      /match|requires an expected exact tag/u,
    );
  }
});

test('rejects a previously valid exact tag after a shell input changes', async () => {
  const shellInputKeyAfterChange = 'b'.repeat(64);
  const updated = {
    ...android,
    shellInputKey: shellInputKeyAfterChange,
    exactTag: `mobile-dev-shell-input-v3-android-arm64-v8a-${shellInputKeyAfterChange}`,
  };
  await assert.rejects(
    resolveForCI({
      platform: 'android',
      expectedTag: android.exactTag,
      compatibilityJson: JSON.stringify(updated),
      lookup: async () => assert.fail('stale input must not reach GHCR'),
    }),
    /does not match/u,
  );
});

test('propagates registry errors so failures cannot be treated as misses', async () => {
  await assert.rejects(
    resolveForCI({
      platform: 'android',
      computeCompatibility: () => android,
      lookup: () => Promise.reject(new Error('registry unavailable')),
    }),
    /registry unavailable/u,
  );
});

test('rejects invalid existence or exact tag in lookup output', async () => {
  for (const result of [
    { exists: 'false', tag: android.exactTag },
    { exists: false, tag: 'wrong-tag' },
  ]) {
    await assert.rejects(
      resolveForCI({
        platform: 'android',
        computeCompatibility: () => android,
        lookup: async () => result,
      }),
      /Invalid exact shell lookup result/u,
    );
  }
});
