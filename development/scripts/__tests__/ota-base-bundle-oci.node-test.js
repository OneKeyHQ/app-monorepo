/* cspell:words oras */
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const {
  MIN_BASE_VERSION,
  OCI_ARTIFACT_TYPE,
  OCI_REGISTRY,
  OCI_REPOSITORY,
  PINNED_MANIFESTS_DIR,
  checkOrPullBaseManifest,
  fetchTrustedPinnedBaseRecord,
  getImmutableOciTag,
  getOciDigestReference,
  getOciReference,
  getOciTag,
  getPinnedManifestRecordPath,
  isIncrementalSupported,
  pullPinnedBaseManifest,
  pushBaseManifest,
  runCli,
} = require('../ota-base-bundle-oci');

const SCRIPT_PATH = path.resolve(__dirname, '../ota-base-bundle-oci.js');

function withTempDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ota-base-oci-test-'));
  try {
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('exposes expected OCI constants', () => {
  assert.equal(OCI_REGISTRY, 'ghcr.io');
  assert.equal(OCI_REPOSITORY, 'onekeyhq/ota-base-bundle');
  assert.equal(OCI_ARTIFACT_TYPE, 'application/vnd.onekey.ota-base-bundle.v1');
  assert.equal(MIN_BASE_VERSION, '6.8.0');
});

test('isIncrementalSupported enforces >= 6.8.0 semver check', () => {
  assert.equal(isIncrementalSupported('6.8.0'), true);
  assert.equal(isIncrementalSupported('6.8.1'), true);
  assert.equal(isIncrementalSupported('6.9.0'), true);
  assert.equal(isIncrementalSupported('7.0.0'), true);
  assert.equal(isIncrementalSupported('v6.8.0'), true);

  assert.equal(isIncrementalSupported('6.7.99'), false);
  assert.equal(isIncrementalSupported('6.8.0-beta.1'), false);
  assert.equal(isIncrementalSupported(''), false);
  assert.equal(isIncrementalSupported('invalid'), false);
  assert.equal(isIncrementalSupported(null), false);
  assert.equal(isIncrementalSupported(undefined), false);
});

test('getOciTag and getOciReference format tags and references properly', () => {
  assert.equal(
    getOciTag({ appVersion: '6.8.0', platform: 'desktop' }),
    'v6.8.0-desktop',
  );
  assert.equal(
    getOciTag({ appVersion: 'v6.8.1', platform: 'ios' }),
    'v6.8.1-ios',
  );
  assert.equal(
    getOciTag({ appVersion: '6.9.0', platform: 'android' }),
    'v6.9.0-android',
  );

  assert.equal(
    getOciReference({ appVersion: '6.8.0', platform: 'desktop' }),
    'ghcr.io/onekeyhq/ota-base-bundle:v6.8.0-desktop',
  );
  assert.equal(
    getOciReference({
      appVersion: '6.8.0',
      platform: 'ios',
      registry: 'example.com',
      repository: 'org/repo',
    }),
    'example.com/org/repo:v6.8.0-ios',
  );

  assert.throws(
    () => getOciTag({ appVersion: '6.8.0', platform: 'electron' }),
    /Unsupported platform/,
  );
  assert.throws(
    () => getOciTag({ appVersion: 'bad', platform: 'ios' }),
    /Invalid semver/,
  );
});

function createBaseBundleTarFixture(tmpDir, platform, files) {
  const stage = fs.mkdtempSync(path.join(tmpDir, 'tar-stage-'));
  const hashAlg = platform === 'desktop' ? 'sha512' : 'sha256';
  const metadata = {};
  for (const [rel, content] of Object.entries(files)) {
    const buf = Buffer.isBuffer(content)
      ? content
      : Buffer.from(content, 'utf8');
    metadata[rel] = crypto.createHash(hashAlg).update(buf).digest('hex');
    const dest =
      platform === 'desktop'
        ? path.join(stage, 'build', rel)
        : path.join(stage, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, buf);
  }
  const metadataBytes = Buffer.from(JSON.stringify(metadata, null, 2), 'utf8');
  fs.writeFileSync(path.join(stage, 'metadata.json'), metadataBytes);
  const archivePath = path.join(
    tmpDir,
    `base-bundle-${platform}-${Math.random().toString(16).slice(2)}.tar.gz`,
  );
  execFileSync('tar', ['-czf', archivePath, '-C', stage, '.'], {
    env: { ...process.env, COPYFILE_DISABLE: '1' },
  });
  fs.rmSync(stage, { recursive: true, force: true });
  return {
    metadataBytes,
    metadataSha256: crypto
      .createHash('sha256')
      .update(metadataBytes)
      .digest('hex'),
    archivePath,
    archiveSha256: crypto
      .createHash('sha256')
      .update(fs.readFileSync(archivePath))
      .digest('hex'),
  };
}

test('checkOrPullBaseManifest returns found=true and extracts base-bundle when base-metadata.json, base-release.json, and base-bundle.tar.gz verify', () =>
  withTempDir((tmpDir) => {
    const outputDir = path.join(tmpDir, 'pull-out');
    const fixture = createBaseBundleTarFixture(tmpDir, 'ios', {
      'main.jsbundle.hbc': 'hermes-base-v680',
    });
    const calls = [];
    const execFileSyncImpl = (cmd, args) => {
      calls.push({ cmd, args });
      fs.writeFileSync(
        path.join(outputDir, 'base-metadata.json'),
        fixture.metadataBytes,
      );
      fs.writeFileSync(
        path.join(outputDir, 'base-release.json'),
        JSON.stringify({
          schemaVersion: 1,
          appVersion: '6.8.0',
          platform: 'ios',
          metadataSha256: fixture.metadataSha256,
          baseBundleSha256: fixture.archiveSha256,
        }),
      );
      fs.copyFileSync(
        fixture.archivePath,
        path.join(outputDir, 'base-bundle.tar.gz'),
      );
      return '';
    };

    const result = checkOrPullBaseManifest({
      appVersion: '6.8.0',
      platform: 'ios',
      outputDir,
      execFileSyncImpl,
    });

    assert.equal(calls.length, 1);
    assert.equal(calls[0].cmd, 'oras');
    assert.deepEqual(calls[0].args, [
      'pull',
      '--output',
      path.resolve(outputDir),
      'ghcr.io/onekeyhq/ota-base-bundle:v6.8.0-ios',
    ]);
    assert.equal(result.found, true);
    assert.equal(
      result.metadataPath,
      path.join(path.resolve(outputDir), 'base-metadata.json'),
    );
    assert.equal(
      result.baseBundleDir,
      path.join(path.resolve(outputDir), 'base-bundle'),
    );
    assert.equal(
      fs.readFileSync(
        path.join(result.baseBundleDir, 'main.jsbundle.hbc'),
        'utf8',
      ),
      'hermes-base-v680',
    );
  }));

test('checkOrPullBaseManifest returns found=false on manifest unknown / not found', () =>
  withTempDir((tmpDir) => {
    for (const errText of [
      'Error: ghcr.io/onekeyhq/ota-base-bundle:v6.8.0-desktop: manifest unknown',
      'Error: reference not found',
      'Error: 404 Not Found',
    ]) {
      const outputDir = path.join(tmpDir, 'missing');
      const result = checkOrPullBaseManifest({
        appVersion: '6.8.0',
        platform: 'desktop',
        outputDir,
        execFileSyncImpl: () => {
          const err = new Error('Command failed: oras pull');
          err.stderr = errText;
          throw err;
        },
      });
      assert.deepEqual(result, {
        found: false,
        reference: 'ghcr.io/onekeyhq/ota-base-bundle:v6.8.0-desktop',
      });
    }
  }));

test('checkOrPullBaseManifest returns found=false when pulled base-metadata.json is empty', () =>
  withTempDir((tmpDir) => {
    const outputDir = path.join(tmpDir, 'empty-out');
    const result = checkOrPullBaseManifest({
      appVersion: '6.8.0',
      platform: 'android',
      outputDir,
      execFileSyncImpl: () => {
        fs.writeFileSync(path.join(outputDir, 'base-metadata.json'), '');
        return '';
      },
    });
    assert.equal(result.found, false);
    assert.equal(result.invalid, true);
    assert.equal(
      result.reference,
      'ghcr.io/onekeyhq/ota-base-bundle:v6.8.0-android',
    );
    assert.match(result.reason, /missing or has empty base-metadata\.json/);
  }));

test('isManifestNotFoundError does not misclassify bare 404 in temp paths or digests', () =>
  withTempDir((tmpDir) => {
    const outputDir = path.join(tmpDir, 'pull-404-path');
    assert.throws(
      () =>
        checkOrPullBaseManifest({
          appVersion: '6.8.0',
          platform: 'ios',
          outputDir,
          execFileSyncImpl: () => {
            const err = new Error('Command failed');
            err.stderr =
              'Error: permission denied opening /tmp/run-404-abc/out';
            throw err;
          },
        }),
      /Failed to pull OTA base manifest/,
    );
  }));

test('checkOrPullBaseManifest throws on non-404 errors like authentication failures', () =>
  withTempDir((tmpDir) => {
    const outputDir = path.join(tmpDir, 'auth-err');
    assert.throws(
      () =>
        checkOrPullBaseManifest({
          appVersion: '6.8.0',
          platform: 'ios',
          outputDir,
          execFileSyncImpl: () => {
            const err = new Error('Command failed');
            err.stderr = '401 Unauthorized: invalid token';
            throw err;
          },
        }),
      /Failed to pull OTA base manifest/,
    );
  }));

test('pushBaseManifest stages base-metadata.json, base-release.json, and base-bundle.tar.gz, invokes oras push, and cleans up temp dir', () =>
  withTempDir((tmpDir) => {
    const fixture = createBaseBundleTarFixture(tmpDir, 'desktop', {
      'index.html': '<html>v680</html>',
    });
    const metadataPath = path.join(tmpDir, 'metadata.json');
    fs.writeFileSync(metadataPath, fixture.metadataBytes);

    let capturedCwd;
    let capturedArgs;
    let stagedMetadata;
    let stagedRelease;
    let stagedArchiveExists = false;

    const execFileSyncImpl = (cmd, args, opts) => {
      assert.equal(cmd, 'oras');
      if (args[0] === 'push') {
        capturedCwd = opts.cwd;
        capturedArgs = args;
        stagedMetadata = fs.readFileSync(
          path.join(opts.cwd, 'base-metadata.json'),
        );
        stagedRelease = JSON.parse(
          fs.readFileSync(path.join(opts.cwd, 'base-release.json'), 'utf8'),
        );
        stagedArchiveExists = fs.existsSync(
          path.join(opts.cwd, 'base-bundle.tar.gz'),
        );
        return `Digest: sha256:${'a'.repeat(64)}\n`;
      }
      return '';
    };

    const result = pushBaseManifest({
      appVersion: '6.8.0',
      platform: 'desktop',
      metadataPath,
      baseBundleArchivePath: fixture.archivePath,
      sourceCommit: '0123456789abcdef',
      createdAt: '2026-11-18T12:00:00.000Z',
      execFileSyncImpl,
    });

    assert.equal(result.pushed, true);
    assert.equal(
      result.reference,
      'ghcr.io/onekeyhq/ota-base-bundle:v6.8.0-desktop',
    );
    assert.equal(result.metadataSha256, fixture.metadataSha256);
    assert.equal(result.baseBundleSha256, fixture.archiveSha256);
    assert.equal(stagedMetadata.equals(fixture.metadataBytes), true);
    assert.equal(stagedArchiveExists, true);
    assert.deepEqual(stagedRelease, {
      schemaVersion: 1,
      appVersion: '6.8.0',
      platform: 'desktop',
      sourceCommit: '0123456789abcdef',
      metadataSha256: fixture.metadataSha256,
      baseBundleSha256: fixture.archiveSha256,
      createdAt: '2026-11-18T12:00:00.000Z',
    });

    assert.ok(capturedArgs.includes('--artifact-type'));
    assert.ok(capturedArgs.includes(OCI_ARTIFACT_TYPE));
    assert.ok(
      capturedArgs.includes(
        'org.opencontainers.image.revision=0123456789abcdef',
      ),
    );
    assert.ok(
      capturedArgs.includes('ghcr.io/onekeyhq/ota-base-bundle:v6.8.0-desktop'),
    );
    assert.ok(
      capturedArgs.some((arg) => arg.startsWith('base-metadata.json:')),
    );
    assert.ok(capturedArgs.some((arg) => arg.startsWith('base-release.json:')));
    assert.ok(
      capturedArgs.some((arg) => arg.startsWith('base-bundle.tar.gz:')),
    );
    assert.equal(
      fs.existsSync(capturedCwd),
      false,
      'temporary staging dir should be removed after push',
    );
  }));

test('pushBaseManifest rejects invalid or empty metadata files', () =>
  withTempDir((tmpDir) => {
    const dummyArchive = path.join(tmpDir, 'dummy.tar.gz');
    fs.writeFileSync(dummyArchive, 'non-empty');
    const emptyFile = path.join(tmpDir, 'empty.json');
    fs.writeFileSync(emptyFile, '');
    assert.throws(
      () =>
        pushBaseManifest({
          appVersion: '6.8.0',
          platform: 'ios',
          metadataPath: emptyFile,
          baseBundleArchivePath: dummyArchive,
          execFileSyncImpl: () => '',
        }),
      /empty/,
    );

    const badJsonFile = path.join(tmpDir, 'bad.json');
    fs.writeFileSync(badJsonFile, '{not-json');
    assert.throws(
      () =>
        pushBaseManifest({
          appVersion: '6.8.0',
          platform: 'ios',
          metadataPath: badJsonFile,
          baseBundleArchivePath: dummyArchive,
          execFileSyncImpl: () => '',
        }),
      /Invalid metadata JSON/,
    );
  }));

test('CLI subcommands work end-to-end', () => {
  const supported = execFileSync(
    process.execPath,
    [SCRIPT_PATH, 'is-supported', '--app-version', '6.8.0'],
    { encoding: 'utf8' },
  ).trim();
  assert.equal(supported, 'true');

  const unsupported = execFileSync(
    process.execPath,
    [SCRIPT_PATH, 'is-supported', '--app-version', '6.7.0'],
    { encoding: 'utf8' },
  ).trim();
  assert.equal(unsupported, 'false');

  const tag = execFileSync(
    process.execPath,
    [SCRIPT_PATH, 'tag', '--app-version', '6.8.0', '--platform', 'ios'],
    { encoding: 'utf8' },
  ).trim();
  assert.equal(tag, 'v6.8.0-ios');

  const ref = execFileSync(
    process.execPath,
    [
      SCRIPT_PATH,
      'reference',
      '--app-version',
      '6.8.0',
      '--platform',
      'android',
    ],
    { encoding: 'utf8' },
  ).trim();
  assert.equal(ref, 'ghcr.io/onekeyhq/ota-base-bundle:v6.8.0-android');

  const pullSkip = execFileSync(
    process.execPath,
    [
      SCRIPT_PATH,
      'pull',
      '--app-version',
      '6.7.5',
      '--platform',
      'desktop',
      '--output-dir',
      os.tmpdir(),
    ],
    { encoding: 'utf8' },
  );
  assert.equal(JSON.parse(pullSkip).skipped, true);

  assert.throws(
    () =>
      runCli([
        'push',
        '--app-version',
        '6.7.5',
        '--platform',
        'desktop',
        '--metadata-path',
        '/tmp/nonexistent',
      ]),
    /requires version >= 6\.8\.0/,
  );
});

test('checkOrPullBaseManifest validates base-release.json and base-bundle.tar.gz integrity and rejects mismatched or corrupted pulls', () =>
  withTempDir((tmpDir) => {
    const fixture = createBaseBundleTarFixture(tmpDir, 'ios', {
      'main.jsbundle.hbc': 'hermes-690-ios',
    });
    const validMetadata = fixture.metadataBytes;
    const validSha = fixture.metadataSha256;

    const okDir = path.join(tmpDir, 'ok');
    const ok = checkOrPullBaseManifest({
      appVersion: '6.9.0',
      platform: 'ios',
      outputDir: okDir,
      expectedDigest: `sha256:${'f'.repeat(64)}`,
      requireReleaseRecord: true,
      execFileSyncImpl: (_cmd, args) => {
        assert.equal(
          args[3],
          `ghcr.io/onekeyhq/ota-base-bundle@sha256:${'f'.repeat(64)}`,
        );
        fs.writeFileSync(path.join(okDir, 'base-metadata.json'), validMetadata);
        fs.writeFileSync(
          path.join(okDir, 'base-release.json'),
          JSON.stringify({
            schemaVersion: 1,
            appVersion: '6.9.0',
            platform: 'ios',
            metadataSha256: validSha,
            baseBundleSha256: fixture.archiveSha256,
            buildId: 'eas-123',
          }),
        );
        fs.copyFileSync(
          fixture.archivePath,
          path.join(okDir, 'base-bundle.tar.gz'),
        );
        return '';
      },
    });
    assert.equal(ok.found, true);
    assert.equal(ok.metadataSha256, validSha);
    assert.equal(ok.baseBundleSha256, fixture.archiveSha256);
    assert.equal(ok.baseRelease.buildId, 'eas-123');

    // Missing or tampered base-bundle.tar.gz fails closed
    const badTarDir = path.join(tmpDir, 'bad-tar');
    const badTar = checkOrPullBaseManifest({
      appVersion: '6.9.0',
      platform: 'ios',
      outputDir: badTarDir,
      execFileSyncImpl: () => {
        fs.writeFileSync(
          path.join(badTarDir, 'base-metadata.json'),
          validMetadata,
        );
        fs.writeFileSync(
          path.join(badTarDir, 'base-release.json'),
          JSON.stringify({
            schemaVersion: 1,
            appVersion: '6.9.0',
            platform: 'ios',
            metadataSha256: validSha,
            baseBundleSha256: fixture.archiveSha256,
          }),
        );
        fs.writeFileSync(
          path.join(badTarDir, 'base-bundle.tar.gz'),
          'tampered-bytes',
        );
        return '';
      },
    });
    assert.equal(badTar.found, false);
    assert.equal(badTar.invalid, true);
    assert.match(badTar.reason, /base-bundle\.tar\.gz sha256 mismatch/);
    assert.equal(fs.existsSync(path.join(badTarDir, 'base-bundle')), false);

    // Mismatched metadataSha256 invalidates and removes base-metadata.json
    const badShaDir = path.join(tmpDir, 'bad-sha');
    const badSha = checkOrPullBaseManifest({
      appVersion: '6.9.0',
      platform: 'ios',
      outputDir: badShaDir,
      execFileSyncImpl: () => {
        fs.writeFileSync(
          path.join(badShaDir, 'base-metadata.json'),
          validMetadata,
        );
        fs.writeFileSync(
          path.join(badShaDir, 'base-release.json'),
          JSON.stringify({
            schemaVersion: 1,
            appVersion: '6.9.0',
            platform: 'ios',
            metadataSha256: '0'.repeat(64),
            baseBundleSha256: fixture.archiveSha256,
          }),
        );
        return '';
      },
    });
    assert.equal(badSha.found, false);
    assert.equal(badSha.invalid, true);
    assert.match(badSha.reason, /metadataSha256 mismatch/);
    assert.equal(
      fs.existsSync(path.join(badShaDir, 'base-metadata.json')),
      false,
    );

    // Wrong platform in base-release.json invalidates pull
    const badPlatDir = path.join(tmpDir, 'bad-plat');
    const badPlat = checkOrPullBaseManifest({
      appVersion: '6.9.0',
      platform: 'android',
      outputDir: badPlatDir,
      execFileSyncImpl: () => {
        fs.writeFileSync(
          path.join(badPlatDir, 'base-metadata.json'),
          validMetadata,
        );
        fs.writeFileSync(
          path.join(badPlatDir, 'base-release.json'),
          JSON.stringify({
            schemaVersion: 1,
            appVersion: '6.9.0',
            platform: 'ios',
            metadataSha256: validSha,
            baseBundleSha256: fixture.archiveSha256,
          }),
        );
        return '';
      },
    });
    assert.equal(badPlat.found, false);
    assert.equal(badPlat.invalid, true);
    assert.match(badPlat.reason, /platform mismatch/);
  }));

test('pushBaseManifest enforces idempotency and fails closed on conflicting remote digest', () =>
  withTempDir((tmpDir) => {
    const fixture = createBaseBundleTarFixture(tmpDir, 'desktop', {
      'index.html': '<html>v1</html>',
    });
    const metadataPath = path.join(tmpDir, 'metadata.json');
    fs.writeFileSync(metadataPath, fixture.metadataBytes);
    const otherFixture = createBaseBundleTarFixture(tmpDir, 'desktop', {
      'index.html': '<html>v2</html>',
    });

    // Case 1: Remote does not exist → resolve misses, pushes with provenance and parses digest
    const pushResult = pushBaseManifest({
      appVersion: '6.9.0',
      platform: 'desktop',
      metadataPath,
      baseBundleArchivePath: fixture.archivePath,
      sourceCommit: '1'.repeat(40),
      buildId: 'run-42',
      buildNumber: '2026122001',
      profile: 'desktop-release',
      packageSha256: '2'.repeat(64),
      checkConflict: true,
      execFileSyncImpl: (_cmd, args) => {
        if (args[0] === 'resolve') {
          const err = new Error('not found');
          err.stderr = 'Error: failed to resolve digest: not found';
          throw err;
        }
        assert.equal(args[0], 'push');
        return `Pushed ghcr.io/onekeyhq/ota-base-bundle:v6.9.0-desktop\nDigest: sha256:${'c'.repeat(64)}\n`;
      },
    });
    assert.equal(pushResult.pushed, true);
    assert.equal(pushResult.digest, `sha256:${'c'.repeat(64)}`);
    assert.equal(pushResult.baseRelease.buildId, 'run-42');
    assert.equal(pushResult.baseRelease.profile, 'desktop-release');
    assert.equal(pushResult.baseRelease.packageSha256, '2'.repeat(64));

    // Case 2: Remote resolves and has identical metadataSha256, baseBundleSha256, and buildId → pulls by digest & idempotent skip
    const idempotentCalls = [];
    const idempotentResult = pushBaseManifest({
      appVersion: '6.9.0',
      platform: 'desktop',
      metadataPath,
      baseBundleArchivePath: fixture.archivePath,
      buildId: 'run-42',
      checkConflict: true,
      execFileSyncImpl: (_cmd, args) => {
        idempotentCalls.push(args);
        if (args[0] === 'resolve') {
          assert.equal(
            args[1],
            'ghcr.io/onekeyhq/ota-base-bundle:v6.9.0-desktop',
          );
          return `sha256:${'c'.repeat(64)}\n`;
        }
        assert.equal(args[0], 'pull');
        assert.equal(
          args[3],
          `ghcr.io/onekeyhq/ota-base-bundle@sha256:${'c'.repeat(64)}`,
        );
        const outDir = args[2];
        fs.writeFileSync(
          path.join(outDir, 'base-metadata.json'),
          fixture.metadataBytes,
        );
        fs.writeFileSync(
          path.join(outDir, 'base-release.json'),
          JSON.stringify({
            schemaVersion: 1,
            appVersion: '6.9.0',
            platform: 'desktop',
            metadataSha256: fixture.metadataSha256,
            baseBundleSha256: fixture.archiveSha256,
            buildId: 'run-42',
          }),
        );
        fs.copyFileSync(
          fixture.archivePath,
          path.join(outDir, 'base-bundle.tar.gz'),
        );
        return '';
      },
    });
    assert.equal(idempotentResult.pushed, false);
    assert.equal(idempotentResult.alreadyExists, true);
    assert.equal(idempotentResult.idempotent, true);
    assert.equal(idempotentResult.manifestDigest, `sha256:${'c'.repeat(64)}`);
    assert.deepEqual(
      idempotentCalls.map((a) => a[0]),
      ['resolve', 'pull'],
    );

    // Case 3: Remote has different metadataSha256 → fail closed
    assert.throws(
      () =>
        pushBaseManifest({
          appVersion: '6.9.0',
          platform: 'desktop',
          metadataPath,
          baseBundleArchivePath: fixture.archivePath,
          buildId: 'run-99',
          checkConflict: true,
          execFileSyncImpl: (_cmd, args) => {
            if (args[0] === 'resolve') {
              return `sha256:${'d'.repeat(64)}\n`;
            }
            assert.equal(args[0], 'pull');
            assert.equal(
              args[3],
              `ghcr.io/onekeyhq/ota-base-bundle@sha256:${'d'.repeat(64)}`,
            );
            const outDir = args[2];
            fs.writeFileSync(
              path.join(outDir, 'base-metadata.json'),
              otherFixture.metadataBytes,
            );
            fs.writeFileSync(
              path.join(outDir, 'base-release.json'),
              JSON.stringify({
                schemaVersion: 1,
                appVersion: '6.9.0',
                platform: 'desktop',
                metadataSha256: otherFixture.metadataSha256,
                baseBundleSha256: otherFixture.archiveSha256,
                buildId: 'run-42',
              }),
            );
            fs.copyFileSync(
              otherFixture.archivePath,
              path.join(outDir, 'base-bundle.tar.gz'),
            );
            return '';
          },
        }),
      /Conflict: existing OTA base manifest/,
    );
  }));

test('pushBaseManifest with uniqueTag resolves exact suffixed build tag, preserves digest on retry, and coexists with legacy bare tag and sibling same-version builds', () =>
  withTempDir((tmpDir) => {
    const legacyFixture = createBaseBundleTarFixture(tmpDir, 'android', {
      'main.jsbundle.hbc': 'legacy-bare-tag-content',
    });
    const buildAFixture = createBaseBundleTarFixture(tmpDir, 'android', {
      'main.jsbundle.hbc': 'official-build-A',
    });
    const buildBFixture = createBaseBundleTarFixture(tmpDir, 'android', {
      'main.jsbundle.hbc': 'official-build-B',
    });
    const metaAPath = path.join(tmpDir, 'meta-a.json');
    const metaBPath = path.join(tmpDir, 'meta-b.json');
    fs.writeFileSync(metaAPath, buildAFixture.metadataBytes);
    fs.writeFileSync(metaBPath, buildBFixture.metadataBytes);

    // Mock OCI store tracking tags -> digest and digest -> staged files.
    const tagToDigest = new Map();
    const digestToFiles = new Map();
    let pushCounter = 0;
    const ops = [];

    // Pre-populate legacy bare tag v6.9.0-android with DIFFERENT content.
    const legacyDigest = `sha256:${'0'.repeat(64)}`;
    tagToDigest.set(
      'ghcr.io/onekeyhq/ota-base-bundle:v6.9.0-android',
      legacyDigest,
    );
    digestToFiles.set(legacyDigest, {
      'base-metadata.json': legacyFixture.metadataBytes,
      'base-release.json': Buffer.from(
        JSON.stringify({
          schemaVersion: 1,
          appVersion: '6.9.0',
          platform: 'android',
          metadataSha256: legacyFixture.metadataSha256,
          baseBundleSha256: legacyFixture.archiveSha256,
          buildId: 'legacy-build',
        }),
      ),
      'base-bundle.tar.gz': fs.readFileSync(legacyFixture.archivePath),
    });

    const mockOras = (cmd, args, opts) => {
      assert.equal(cmd, 'oras');
      ops.push([args[0], args[args.length - 1]]);
      if (args[0] === 'resolve') {
        const ref = args[1];
        const digest = tagToDigest.get(ref);
        if (!digest) {
          const err = new Error('not found');
          err.stderr = 'Error: failed to resolve digest: not found';
          throw err;
        }
        return `${digest}\n`;
      }
      if (args[0] === 'pull') {
        const outDir = args[2];
        const ref = args[3];
        const digest = ref.includes('@')
          ? ref.split('@')[1]
          : tagToDigest.get(ref);
        const files = digest ? digestToFiles.get(digest) : null;
        if (!files) {
          const err = new Error('manifest unknown');
          err.stderr = 'manifest unknown';
          throw err;
        }
        for (const [name, buf] of Object.entries(files)) {
          fs.writeFileSync(path.join(outDir, name), buf);
        }
        return '';
      }
      if (args[0] === 'push') {
        pushCounter += 1;
        const ref = args.find((a) => a.startsWith('ghcr.io/'));
        const files = {};
        for (const f of fs.readdirSync(opts.cwd)) {
          files[f] = fs.readFileSync(path.join(opts.cwd, f));
        }
        const hash = crypto.createHash('sha256');
        for (const name of Object.keys(files).toSorted()) {
          hash.update(name);
          hash.update(files[name]);
        }
        const digest = `sha256:${hash.digest('hex')}`;
        tagToDigest.set(ref, digest);
        digestToFiles.set(digest, files);
        return `Pushed ${ref}\nDigest: ${digest}\n`;
      }
      throw new Error(`Unexpected oras subcommand: ${args[0]}`);
    };

    const expectedTagA = getImmutableOciTag({
      appVersion: '6.9.0',
      platform: 'android',
      metadataSha256: buildAFixture.metadataSha256,
      baseBundleSha256: buildAFixture.archiveSha256,
      buildId: 'eas-android-A',
    });

    // 1. Build A pushes to its suffixed tag despite legacy bare tag existing.
    const firstA = pushBaseManifest({
      appVersion: '6.9.0',
      platform: 'android',
      metadataPath: metaAPath,
      baseBundleArchivePath: buildAFixture.archivePath,
      sourceCommit: '1'.repeat(40),
      buildId: 'eas-android-A',
      buildNumber: '100',
      profile: 'production-store',
      packageSha256: 'a'.repeat(64),
      checkConflict: true,
      uniqueTag: true,
      createdAt: '2026-12-22T01:00:00.000Z',
      execFileSyncImpl: mockOras,
    });
    assert.equal(firstA.pushed, true);
    assert.equal(
      firstA.reference,
      `ghcr.io/onekeyhq/ota-base-bundle:${expectedTagA}`,
    );
    assert.equal(
      firstA.pinnedRecordPath,
      `${PINNED_MANIFESTS_DIR}/v6.9.0-android.json`,
    );
    assert.equal(firstA.pinnedRecord.manifestDigest, firstA.manifestDigest);
    assert.equal(pushCounter, 1);

    // 2. Retrying identical Build A (even with a newer createdAt) resolves exact suffixed tag,
    //    pulls by resolved digest, does NOT re-push, and preserves exact manifestDigest.
    const retryA = pushBaseManifest({
      appVersion: '6.9.0',
      platform: 'android',
      metadataPath: metaAPath,
      baseBundleArchivePath: buildAFixture.archivePath,
      sourceCommit: '1'.repeat(40),
      buildId: 'eas-android-A',
      buildNumber: '100',
      profile: 'production-store',
      packageSha256: 'a'.repeat(64),
      checkConflict: true,
      uniqueTag: true,
      createdAt: '2026-12-22T02:00:00.000Z',
      execFileSyncImpl: mockOras,
    });
    assert.equal(retryA.pushed, false);
    assert.equal(retryA.alreadyExists, true);
    assert.equal(retryA.idempotent, true);
    assert.equal(retryA.manifestDigest, firstA.manifestDigest);
    assert.deepEqual(retryA.pinnedRecord, firstA.pinnedRecord);
    assert.equal(pushCounter, 1);

    // 3. Different Build B for the same version + platform coexists without blocking or clobbering Build A or bare tag.
    const firstB = pushBaseManifest({
      appVersion: '6.9.0',
      platform: 'android',
      metadataPath: metaBPath,
      baseBundleArchivePath: buildBFixture.archivePath,
      sourceCommit: '2'.repeat(40),
      buildId: 'eas-android-B',
      buildNumber: '101',
      profile: 'production-store',
      packageSha256: 'b'.repeat(64),
      checkConflict: true,
      uniqueTag: true,
      createdAt: '2026-12-22T03:00:00.000Z',
      execFileSyncImpl: mockOras,
    });
    assert.equal(firstB.pushed, true);
    assert.notEqual(firstB.reference, firstA.reference);
    assert.notEqual(firstB.manifestDigest, firstA.manifestDigest);
    assert.equal(
      tagToDigest.get('ghcr.io/onekeyhq/ota-base-bundle:v6.9.0-android'),
      legacyDigest,
    );
    assert.equal(pushCounter, 2);
  }));

test('real ORAS OCI layout: uniqueTag retry keeps identical digest and coexists with legacy bare tag and sibling build', (t) => {
  try {
    execFileSync('oras', ['version'], { stdio: 'ignore' });
  } catch {
    t.skip('oras CLI not installed on host');
    return;
  }

  withTempDir((tmpDir) => {
    const layoutDir = path.join(tmpDir, 'oci-layout');
    fs.mkdirSync(layoutDir, { recursive: true });
    const buildA = createBaseBundleTarFixture(tmpDir, 'ios', {
      'main.jsbundle.hbc': 'real-oras-ios-build-a',
    });
    const buildB = createBaseBundleTarFixture(tmpDir, 'ios', {
      'main.jsbundle.hbc': 'real-oras-ios-build-b',
    });
    const metaA = path.join(tmpDir, 'meta-a.json');
    const metaB = path.join(tmpDir, 'meta-b.json');
    fs.writeFileSync(metaA, buildA.metadataBytes);
    fs.writeFileSync(metaB, buildB.metadataBytes);

    // Seed legacy bare tag v6.9.0-ios directly into the real OCI layout.
    const legacySeedDir = path.join(tmpDir, 'legacy-seed');
    fs.mkdirSync(legacySeedDir, { recursive: true });
    fs.writeFileSync(path.join(legacySeedDir, 'legacy.txt'), 'legacy-bare-tag');
    execFileSync(
      'oras',
      [
        'push',
        '--oci-layout',
        `${layoutDir}:v6.9.0-ios`,
        'legacy.txt:text/plain',
      ],
      { cwd: legacySeedDir, stdio: 'pipe' },
    );

    const ociLayoutOras = (cmd, args, opts) => {
      assert.equal(cmd, 'oras');
      const translated = [args[0], '--oci-layout'];
      for (const arg of args.slice(1)) {
        if (arg.startsWith('ghcr.io/onekeyhq/ota-base-bundle:')) {
          translated.push(
            `${layoutDir}:${arg.slice('ghcr.io/onekeyhq/ota-base-bundle:'.length)}`,
          );
        } else if (arg.startsWith('ghcr.io/onekeyhq/ota-base-bundle@')) {
          translated.push(
            `${layoutDir}@${arg.slice('ghcr.io/onekeyhq/ota-base-bundle@'.length)}`,
          );
        } else {
          translated.push(arg);
        }
      }
      return execFileSync('oras', translated, opts);
    };

    const run1 = pushBaseManifest({
      appVersion: '6.9.0',
      platform: 'ios',
      metadataPath: metaA,
      baseBundleArchivePath: buildA.archivePath,
      sourceCommit: 'a'.repeat(40),
      buildId: 'eas-ios-real-1',
      packageSha256: '1'.repeat(64),
      checkConflict: true,
      uniqueTag: true,
      execFileSyncImpl: ociLayoutOras,
    });
    assert.equal(run1.pushed, true);
    assert.match(run1.manifestDigest, /^sha256:[0-9a-f]{64}$/);

    // Same build retried immediately -> must NOT re-push and must keep identical digest.
    const run2 = pushBaseManifest({
      appVersion: '6.9.0',
      platform: 'ios',
      metadataPath: metaA,
      baseBundleArchivePath: buildA.archivePath,
      sourceCommit: 'a'.repeat(40),
      buildId: 'eas-ios-real-1',
      packageSha256: '1'.repeat(64),
      checkConflict: true,
      uniqueTag: true,
      execFileSyncImpl: ociLayoutOras,
    });
    assert.equal(run2.pushed, false);
    assert.equal(run2.idempotent, true);
    assert.equal(run2.manifestDigest, run1.manifestDigest);

    // Different build for the same 6.9.0-ios coexists cleanly.
    const runB = pushBaseManifest({
      appVersion: '6.9.0',
      platform: 'ios',
      metadataPath: metaB,
      baseBundleArchivePath: buildB.archivePath,
      sourceCommit: 'b'.repeat(40),
      buildId: 'eas-ios-real-2',
      packageSha256: '2'.repeat(64),
      checkConflict: true,
      uniqueTag: true,
      execFileSyncImpl: ociLayoutOras,
    });
    assert.equal(runB.pushed, true);
    assert.notEqual(runB.manifestDigest, run1.manifestDigest);
  });
});

test('pullPinnedBaseManifest reads strictly from trusted ref x, pulls only by immutable digest, and fails closed on missing/untrusted/mismatched records', () =>
  withTempDir((tmpDir) => {
    const fixture = createBaseBundleTarFixture(tmpDir, 'ios', {
      'main.jsbundle.hbc': 'pinned-ios-690',
    });
    const digest = `sha256:${'e'.repeat(64)}`;
    const recordPath = getPinnedManifestRecordPath({
      appVersion: '6.9.0',
      platform: 'ios',
    });
    const validRecord = {
      schemaVersion: 1,
      appVersion: '6.9.0',
      platform: 'ios',
      registry: OCI_REGISTRY,
      repository: OCI_REPOSITORY,
      manifestDigest: digest,
      publishedReference: getOciDigestReference({ digest }),
      metadataSha256: fixture.metadataSha256,
      baseBundleSha256: fixture.archiveSha256,
      sourceCommit: 'a'.repeat(40),
      buildId: 'eas-ios-pinned-1',
      packageSha256: '9'.repeat(64),
    };

    const makeContentsPayload = (obj) =>
      JSON.stringify({
        type: 'file',
        path: recordPath,
        encoding: 'base64',
        content: Buffer.from(JSON.stringify(obj), 'utf8').toString('base64'),
      });

    // 1. Valid record on x -> pulls ONLY by @sha256:... digest and validates provenance.
    const orasRefs = [];
    const okOut = path.join(tmpDir, 'pinned-ok');
    const ok = pullPinnedBaseManifest({
      repo: 'OneKeyHQ/app-monorepo',
      trustedRef: 'x',
      appVersion: '6.9.0',
      platform: 'ios',
      outputDir: okOut,
      execFileSyncImpl: (cmd, args) => {
        if (cmd === 'gh') {
          assert.equal(
            args[1],
            `repos/OneKeyHQ/app-monorepo/contents/${recordPath}?ref=x`,
          );
          return makeContentsPayload(validRecord);
        }
        assert.equal(cmd, 'oras');
        assert.equal(args[0], 'pull');
        orasRefs.push(args[3]);
        assert.equal(args[3], `ghcr.io/onekeyhq/ota-base-bundle@${digest}`);
        fs.writeFileSync(
          path.join(okOut, 'base-metadata.json'),
          fixture.metadataBytes,
        );
        fs.writeFileSync(
          path.join(okOut, 'base-release.json'),
          JSON.stringify({
            schemaVersion: 1,
            appVersion: '6.9.0',
            platform: 'ios',
            metadataSha256: fixture.metadataSha256,
            baseBundleSha256: fixture.archiveSha256,
            sourceCommit: 'a'.repeat(40),
            buildId: 'eas-ios-pinned-1',
            packageSha256: '9'.repeat(64),
          }),
        );
        fs.copyFileSync(
          fixture.archivePath,
          path.join(okOut, 'base-bundle.tar.gz'),
        );
        return '';
      },
    });
    assert.equal(ok.found, true);
    assert.equal(ok.manifestDigest, digest);
    assert.deepEqual(orasRefs, [`ghcr.io/onekeyhq/ota-base-bundle@${digest}`]);

    // 2. Missing record (404 on x) -> missingRecord=true, never calls oras pull.
    let orasCalled = false;
    const missing = pullPinnedBaseManifest({
      repo: 'OneKeyHQ/app-monorepo',
      trustedRef: 'x',
      appVersion: '6.9.0',
      platform: 'ios',
      outputDir: path.join(tmpDir, 'pinned-missing'),
      execFileSyncImpl: (cmd) => {
        if (cmd === 'oras') {
          orasCalled = true;
        }
        const err = new Error('HTTP 404');
        err.stderr = 'gh: Not Found (HTTP 404)';
        throw err;
      },
    });
    assert.equal(missing.found, false);
    assert.equal(missing.missingRecord, true);
    assert.equal(orasCalled, false);

    // 3. Untrusted ref (PR branch or tag) -> throws fail-closed.
    for (const badRef of [
      'feat/pr-branch',
      'refs/tags/v6.9.0',
      'release/6.9.0',
    ]) {
      assert.throws(
        () =>
          fetchTrustedPinnedBaseRecord({
            repo: 'OneKeyHQ/app-monorepo',
            trustedRef: badRef,
            appVersion: '6.9.0',
            platform: 'ios',
            execFileSyncImpl: () => {
              throw new Error('must not call gh');
            },
          }),
        /only protected branch "x" is allowed/,
      );
    }

    // 4. Pulled artifact buildId mismatch against pinned record -> invalid & removes staged files.
    const mismatchOut = path.join(tmpDir, 'pinned-mismatch');
    const mismatch = pullPinnedBaseManifest({
      repo: 'OneKeyHQ/app-monorepo',
      trustedRef: 'x',
      appVersion: '6.9.0',
      platform: 'ios',
      outputDir: mismatchOut,
      execFileSyncImpl: (cmd) => {
        if (cmd === 'gh') {
          return makeContentsPayload(validRecord);
        }
        fs.writeFileSync(
          path.join(mismatchOut, 'base-metadata.json'),
          fixture.metadataBytes,
        );
        fs.writeFileSync(
          path.join(mismatchOut, 'base-release.json'),
          JSON.stringify({
            schemaVersion: 1,
            appVersion: '6.9.0',
            platform: 'ios',
            metadataSha256: fixture.metadataSha256,
            baseBundleSha256: fixture.archiveSha256,
            sourceCommit: 'a'.repeat(40),
            buildId: 'wrong-build-id',
            packageSha256: '9'.repeat(64),
          }),
        );
        fs.copyFileSync(
          fixture.archivePath,
          path.join(mismatchOut, 'base-bundle.tar.gz'),
        );
        return '';
      },
    });
    assert.equal(mismatch.found, false);
    assert.equal(mismatch.invalid, true);
    assert.match(mismatch.reason, /buildId mismatch against pinned record/);
    assert.equal(
      fs.existsSync(path.join(mismatchOut, 'base-metadata.json')),
      false,
    );
  }));

test('pushBaseManifest rejects incomplete remote provenance (missing packageSha256 or sourceCommit) instead of returning an invalid idempotent pin', () =>
  withTempDir((tmpDir) => {
    const fixture = createBaseBundleTarFixture(tmpDir, 'ios', {
      'main.jsbundle.hbc': 'incomplete-remote-provenance-test',
    });
    const metaPath = path.join(tmpDir, 'meta.json');
    fs.writeFileSync(metaPath, fixture.metadataBytes);
    const digest = `sha256:${'d'.repeat(64)}`;

    const makeIncompleteRemoteOras = (remoteRelease) => (cmd, args) => {
      assert.equal(cmd, 'oras');
      if (args[0] === 'resolve') {
        return `${digest}\n`;
      }
      assert.equal(args[0], 'pull');
      const outDir = args[2];
      fs.writeFileSync(
        path.join(outDir, 'base-metadata.json'),
        fixture.metadataBytes,
      );
      fs.writeFileSync(
        path.join(outDir, 'base-release.json'),
        JSON.stringify(remoteRelease),
      );
      fs.copyFileSync(
        fixture.archivePath,
        path.join(outDir, 'base-bundle.tar.gz'),
      );
      return '';
    };

    // Remote has matching metadataSha256, baseBundleSha256, buildId, sourceCommit, but OMITS packageSha256.
    assert.throws(
      () =>
        pushBaseManifest({
          appVersion: '6.9.0',
          platform: 'ios',
          metadataPath: metaPath,
          baseBundleArchivePath: fixture.archivePath,
          sourceCommit: 'a'.repeat(40),
          buildId: 'eas-ios-1',
          packageSha256: '1'.repeat(64),
          checkConflict: true,
          uniqueTag: true,
          execFileSyncImpl: makeIncompleteRemoteOras({
            schemaVersion: 1,
            appVersion: '6.9.0',
            platform: 'ios',
            metadataSha256: fixture.metadataSha256,
            baseBundleSha256: fixture.archiveSha256,
            sourceCommit: 'a'.repeat(40),
            buildId: 'eas-ios-1',
          }),
        }),
      /Conflict:.*packageSha256=\(missing\)/,
    );

    // Remote omits sourceCommit while local archival provides it.
    assert.throws(
      () =>
        pushBaseManifest({
          appVersion: '6.9.0',
          platform: 'ios',
          metadataPath: metaPath,
          baseBundleArchivePath: fixture.archivePath,
          sourceCommit: 'a'.repeat(40),
          buildId: 'eas-ios-1',
          packageSha256: '1'.repeat(64),
          checkConflict: true,
          uniqueTag: true,
          execFileSyncImpl: makeIncompleteRemoteOras({
            schemaVersion: 1,
            appVersion: '6.9.0',
            platform: 'ios',
            metadataSha256: fixture.metadataSha256,
            baseBundleSha256: fixture.archiveSha256,
            buildId: 'eas-ios-1',
            packageSha256: '1'.repeat(64),
          }),
        }),
      /Conflict:.*sourceCommit=\(missing\)/,
    );
  }));
