const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { once } = require('node:events');
const fs = require('node:fs');
const { createServer } = require('node:http');
const { createRequire } = require('node:module');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const ROOT = path.resolve(__dirname, '../..');
const requireEas = createRequire(
  path.join(ROOT, '.github/tools/eas-cli/node_modules/eas-cli/package.json'),
);

test('patched EAS dependencies validate every existing mobile release profile', async () => {
  const { EasJsonAccessor, EasJsonUtils } = requireEas('@expo/eas-json');
  const accessor = EasJsonAccessor.fromProjectPath(
    path.join(ROOT, 'apps/mobile'),
  );
  for (const platform of ['ios', 'android']) {
    for (const profile of [
      'production',
      'production-store',
      'qa-internal',
      'qa-internal-store',
      'qa-internal-startup-profile',
    ]) {
      assert.ok(
        await EasJsonUtils.getBuildProfileAsync(accessor, platform, profile),
      );
    }
  }
});

test('patched Forge imports a password-protected signing credential and rejects invalid MAC iterations', () => {
  const forge = requireEas('node-forge');
  const keys = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const key = forge.pki.privateKeyFromPem(
    keys.privateKey.export({ type: 'pkcs1', format: 'pem' }),
  );
  const cert = forge.pki.createCertificate();
  cert.publicKey = forge.pki.publicKeyFromPem(
    keys.publicKey.export({ type: 'pkcs1', format: 'pem' }),
  );
  cert.serialNumber = '01';
  cert.validity.notBefore = new Date('2020-01-01T00:00:00Z');
  cert.validity.notAfter = new Date('2030-01-01T00:00:00Z');
  cert.setSubject([{ name: 'commonName', value: 'CI credential fixture' }]);
  cert.setIssuer(cert.subject.attributes);
  cert.sign(key, forge.md.sha256.create());
  assert.ok(
    new crypto.X509Certificate(forge.pki.certificateToPem(cert)).verify(
      keys.publicKey,
    ),
  );

  const pfx = forge.pkcs12.toPkcs12Asn1(key, cert, 'fixture-password', {
    algorithm: 'aes256',
    count: 2048,
  });
  const imported = forge.pkcs12.pkcs12FromAsn1(pfx, 'fixture-password');
  // PKCS#12 identifier for a password-encrypted private key bag.
  const bagType = '1.2.840.113549.1.12.10.1.2';
  const bags = imported.getBags({ bagType });
  assert.equal(
    bags[bagType][0].key.n.toString(16),
    cert.publicKey.n.toString(16),
  );
  assert.throws(() =>
    forge.pkcs12.pkcs12FromAsn1(pfx, 'wrong-fixture-password'),
  );
  assert.throws(
    () =>
      forge.pkcs12.generateKey(
        'fixture-password',
        new forge.util.ByteBuffer('fixture-salt'),
        3,
        0,
        20,
      ),
    /iteration count/u,
  );
  const invalid = forge.asn1.fromDer(forge.asn1.toDer(pfx).getBytes());
  invalid.value[2].value[2].value = '\u0000';
  assert.throws(
    () => forge.pkcs12.pkcs12FromAsn1(invalid, 'fixture-password'),
    /iteration count/u,
  );
});

test('locked EAS CLI packs, lists and extracts project archives with tar 8', async () => {
  const tarPkg = requireEas('tar/package.json');
  const repository = requireEas('./build/build/utils/repository.js');
  const { downloadTemplateAsync } = requireEas(
    './build/commandUtils/new/commands.js',
  );

  assert.equal(tarPkg.version, '8.1.8');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eas-tar-compat-'));
  let tarballPath;
  let metadataPath;
  try {
    const vcsClient = {
      async makeShallowCopyAsync(dest) {
        fs.mkdirSync(path.join(dest, 'src'), { recursive: true });
        fs.mkdirSync(path.join(dest, '.git'), { recursive: true });
        fs.writeFileSync(
          path.join(dest, 'package.json'),
          '{"name":"eas-fixture"}\n',
        );
        fs.writeFileSync(path.join(dest, 'src/app.js'), 'export {};\n');
        fs.writeFileSync(path.join(dest, '.git/HEAD'), 'ref: refs/heads/x\n');
      },
    };
    const archive = await repository.makeProjectTarballAsync(vcsClient);
    tarballPath = archive.path;
    assert.ok(archive.size > 0 && fs.existsSync(tarballPath));

    const metadata = await repository.makeProjectMetadataFileAsync(tarballPath);
    metadataPath = metadata.path;
    const parsed = JSON.parse(fs.readFileSync(metadataPath, 'utf8'));
    assert.ok(parsed.archiveContent.includes('project/package.json'));
    assert.ok(parsed.archiveContent.includes('project/src/app.js'));
    assert.ok(!parsed.archiveContent.some((entry) => entry.includes('.git/')));

    // Exercise the actual EAS template download path with a local archive.
    const server = createServer((_request, response) => {
      response.setHeader('content-type', 'application/gzip');
      response.end(fs.readFileSync(tarballPath));
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
      const target = path.join(tmpDir, 'template');
      await downloadTemplateAsync(target, {
        tarballUrl: `http://127.0.0.1:${server.address().port}/template.tgz`,
        version: '1.0.0',
      });
      assert.equal(
        fs.readFileSync(path.join(target, 'src/app.js'), 'utf8'),
        'export {};\n',
      );
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  } finally {
    if (tarballPath) fs.rmSync(tarballPath, { force: true });
    if (metadataPath) fs.rmSync(metadataPath, { force: true });
    fs.rmSync(tmpDir, { force: true, recursive: true });
  }
});

test('EAS upload reads the fingerprint and binary Info.plist from an iOS archive', async (t) => {
  const { default: Upload } = requireEas('./build/commands/upload.js');
  const { FingerprintMutation } = requireEas(
    './build/graphql/mutations/FingerprintMutation.js',
  );
  const { LocalBuildMutation } = requireEas(
    './build/graphql/mutations/LocalBuildMutation.js',
  );
  const uploads = requireEas('./build/uploads.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eas-upload-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const app = path.join(dir, 'Fixture.app');
  fs.mkdirSync(path.join(app, 'EXUpdates.bundle'), { recursive: true });
  fs.writeFileSync(
    path.join(app, 'EXUpdates.bundle/fingerprint'),
    'fixture-hash',
  );
  fs.writeFileSync(
    path.join(app, 'Info.plist'),
    requireEas('bplist-creator')({
      CFBundleDisplayName: 'Fixture',
      CFBundleIdentifier: 'org.example.fixture',
      DTPlatformName: 'iphoneos',
    }),
  );
  const file = path.join(dir, 'fixture.tar.gz');
  await requireEas('tar').create({ cwd: dir, file, gzip: true }, [
    'Fixture.app',
  ]);

  // Run the installed command through metadata extraction, stubbing only CLI and network boundaries.
  const command = Object.create(Upload.prototype);
  t.mock.method(command, 'parse', async () => ({
    flags: { platform: 'ios', 'build-path': file, 'non-interactive': true },
  }));
  t.mock.method(command, 'getContextAsync', async () => ({
    projectId: 'fixture',
    loggedIn: { graphqlClient: {} },
  }));
  t.mock.method(FingerprintMutation, 'createFingerprintAsync', async () => {});
  t.mock.method(
    uploads,
    'uploadFileAtPathToGCSAsync',
    async () => 'fixture-bucket',
  );
  const createBuild = t.mock.method(
    LocalBuildMutation,
    'createLocalBuildAsync',
    async () => ({
      id: 'fixture',
      app: { slug: 'fixture', ownerAccount: { name: 'fixture' } },
    }),
  );
  await command.runAsync();
  assert.equal(createBuild.mock.callCount(), 1);
  const [, , target, , metadata] = createBuild.mock.calls[0].arguments;
  assert.equal(target.simulator, false);
  assert.equal(metadata.fingerprintHash, 'fixture-hash');
  assert.equal(metadata.appIdentifier, 'org.example.fixture');
  assert.equal(metadata.appName, 'Fixture');
});
