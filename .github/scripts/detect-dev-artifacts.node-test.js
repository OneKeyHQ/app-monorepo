/* cspell:words prebundle */
const assert = require('node:assert/strict');
const test = require('node:test');

const {
  TARGET_PATHS,
  classifyChangedFiles,
  detectFromEnv,
} = require('./detect-dev-artifacts');

test('classifyChangedFiles skips all targets for unrelated files', () => {
  assert.deepEqual(
    classifyChangedFiles([
      'README.md',
      'apps/cli/src/index.ts',
      'apps/desktop/app/main.js',
      'apps/ext/src/entry/ui.tsx',
      '.github/workflows/lint.yml',
    ]),
    {
      webEmbed: false,
      metroPrebundle: false,
      androidDevShell: false,
      iosDevShell: false,
      anyMatch: false,
    },
  );
});

test('classifyChangedFiles scopes business package changes to webEmbed only', () => {
  assert.deepEqual(classifyChangedFiles(['packages/kit/src/views/Home.tsx']), {
    webEmbed: true,
    metroPrebundle: false,
    androidDevShell: false,
    iosDevShell: false,
    anyMatch: true,
  });
});

test('classifyChangedFiles scopes android native changes to android and metro only', () => {
  assert.deepEqual(
    classifyChangedFiles([
      'apps/mobile/android/app/src/main/java/so/onekey/MainActivity.kt',
    ]),
    {
      webEmbed: false,
      metroPrebundle: true,
      androidDevShell: true,
      iosDevShell: false,
      anyMatch: true,
    },
  );
});

test('classifyChangedFiles scopes ios font changes to iosDevShell and webEmbed', () => {
  assert.deepEqual(
    classifyChangedFiles([
      'packages/components/src/hocs/Provider/fonts/GeistMono-Regular.ttf',
    ]),
    {
      webEmbed: true,
      metroPrebundle: false,
      androidDevShell: false,
      iosDevShell: true,
      anyMatch: true,
    },
  );
});

test('classifyChangedFiles scopes ios Podfile changes to iosDevShell only', () => {
  assert.deepEqual(classifyChangedFiles(['apps/mobile/ios/Podfile']), {
    webEmbed: false,
    metroPrebundle: false,
    androidDevShell: false,
    iosDevShell: true,
    anyMatch: true,
  });
});

test('classifyChangedFiles routes split shell build inputs to their consumers', () => {
  for (const file of [
    'apps/mobile/scripts/build-ios-dev-shell.js',
    'apps/mobile/scripts/inject-tiktok-config.rb',
    'apps/mobile/scripts/install-ios-dev-shell-pods.js',
    'apps/mobile/scripts/repair-ios-trunk-spec.py',
  ]) {
    assert.deepEqual(classifyChangedFiles([file]), {
      webEmbed: false,
      metroPrebundle: false,
      androidDevShell: false,
      iosDevShell: true,
      anyMatch: true,
    });
  }
  for (const file of [
    'apps/mobile/scripts/build-mobile-dev-shell.js',
    'apps/mobile/scripts/mobile-dev-shell-build-utils.js',
  ]) {
    const targets = classifyChangedFiles([file]);
    assert.equal(targets.androidDevShell, true);
    assert.equal(targets.iosDevShell, true);
  }
});

test('classifyChangedFiles scopes native dependency resolver changes to both dev shells', () => {
  for (const file of [
    'apps/mobile/plugins/nativeShellYarnLock.js',
    '.github/scripts/resolve-mobile-dev-shell.js',
  ]) {
    assert.deepEqual(classifyChangedFiles([file]), {
      webEmbed: false,
      metroPrebundle: false,
      androidDevShell: true,
      iosDevShell: true,
      anyMatch: true,
    });
  }
});

test('classifyChangedFiles matches all 4 targets on yarn.lock changes', () => {
  assert.deepEqual(classifyChangedFiles(['yarn.lock']), {
    webEmbed: true,
    metroPrebundle: true,
    androidDevShell: true,
    iosDevShell: true,
    anyMatch: true,
  });
});

test('detectFromEnv fails open on schedule and workflow_dispatch', () => {
  for (const eventName of ['schedule', 'workflow_dispatch']) {
    const result = detectFromEnv({ GITHUB_EVENT_NAME: eventName });
    assert.equal(result.webEmbed, true);
    assert.equal(result.metroPrebundle, true);
    assert.equal(result.androidDevShell, true);
    assert.equal(result.iosDevShell, true);
    assert.equal(result.anyMatch, true);
  }
});

test('TARGET_PATHS excludes web-embed and packages/kit from mobile dev shells', () => {
  for (const key of ['androidDevShell', 'iosDevShell']) {
    assert.ok(!TARGET_PATHS[key].includes('apps/web-embed/**'));
    assert.ok(!TARGET_PATHS[key].includes('packages/kit/**'));
  }
});
