const assert = require('node:assert/strict');
const test = require('node:test');

const { lintSource } = require('./kdf-non-db-tx');

test('flags missing kdfBackend in object-arg crypto calls including decrypt with iterations', () => {
  const violations = lintSource({
    filePath: 'packages/kit-bg/src/services/ServiceFoo.ts',
    source: `
      async function run(password: string, data: Buffer) {
        await decryptAsync({ password, data });
        await decryptAsync({ password, data, iterations: 1 });
        await encryptRevealableSeed({ rs, password });
        await decryptStringAsync({ password, data: 'x', iterations: 5000 });
        await encryptAsync({ password, data, iterations: 600000 });
      }
    `,
  });
  assert.equal(violations.length, 5);
  assert.deepEqual(
    violations.map((v) => v.fnName),
    [
      'decryptAsync',
      'decryptAsync',
      'encryptRevealableSeed',
      'decryptStringAsync',
      'encryptAsync',
    ],
  );
});

test('rejects explicit undefined or void kdfBackend including overrides after helper spread', () => {
  const violations = lintSource({
    filePath: 'packages/kit-bg/src/services/ServiceFoo.ts',
    source: `
      async function run(password: string, data: Buffer) {
        await decryptAsync({ password, data, kdfBackend: undefined });
        await decryptAsync({ password, data, kdfBackend: void 0 });
        await decryptAsync({
          password,
          data,
          ...getPbkdf2KdfParamsForNonDbTx(),
          kdfBackend: undefined,
        });
        await decryptAsync({
          password,
          data,
          kdfBackend: undefined,
          ...getPbkdf2KdfParamsForNonDbTx(),
        });
      }
    `,
  });
  assert.equal(violations.length, 3);
});

test('passes when kdfBackend or getPbkdf2KdfParamsForNonDbTx is provided', () => {
  const violations = lintSource({
    filePath: 'packages/kit-bg/src/services/ServiceFoo.ts',
    source: `
      async function run(password: string, data: Buffer) {
        const kdfParams = getPbkdf2KdfParamsForNonDbTx();
        await decryptAsync({ password, data, ...kdfParams });
        await encryptAsync({ password, data, ...getPbkdf2KdfParamsForNonDbTx() });
        await encryptStringAsync({ password, data: 'x', kdfBackend: 'webcrypto' });
        await decryptStringAsync({ password, data: 'x', iterations: 1, ...kdfParams });
      }
    `,
  });
  assert.equal(violations.length, 0);
});

test('flags missing or empty KDF options in positional-arg mnemonic/seed functions', () => {
  const violations = lintSource({
    filePath: 'packages/kit-bg/src/services/ServiceAccount/ServiceAccount.ts',
    source: `
      async function run(cred: string, mnemonic: string, password: string) {
        await mnemonicFromEntropy(cred, password);
        await mnemonicFromEntropy(cred, password, { hdCredentialCacheScopeId: 's1' });
        await tonMnemonicFromEntropy(cred, password);
        await revealableSeedFromMnemonic(mnemonic, password);
        await revealableSeedFromTonMnemonic(mnemonic, password);
      }
    `,
  });
  assert.equal(violations.length, 5);
});

test('passes positional-arg mnemonic/seed functions when KDF options are provided', () => {
  const violations = lintSource({
    filePath: 'packages/kit-bg/src/services/ServiceAccount/ServiceAccount.ts',
    source: `
      async function run(cred: string, mnemonic: string, password: string) {
        await mnemonicFromEntropy(cred, password, getPbkdf2KdfParamsForNonDbTxNoCache());
        await mnemonicFromEntropy(cred, password, { kdfBackend: 'webcrypto' });
        await tonMnemonicFromEntropy(cred, password, getPbkdf2KdfParamsForNonDbTxNoCache());
        await revealableSeedFromMnemonic(mnemonic, password, undefined, getPbkdf2KdfParamsForNonDbTx());
        await revealableSeedFromTonMnemonic(mnemonic, password, getPbkdf2KdfParamsForNonDbTx());
      }
    `,
  });
  assert.equal(violations.length, 0);
});

test('flags direct pbkdf2Sync calls', () => {
  const violations = lintSource({
    filePath: 'packages/kit-bg/src/services/ServiceFoo.ts',
    source: `
      function run(password: Buffer, salt: Buffer) {
        return pbkdf2Sync({ password, salt });
      }
    `,
  });
  assert.equal(violations.length, 1);
  assert.equal(violations[0].fnName, 'pbkdf2Sync');
});

test('respects explicit kdf-non-db-tx-ignore comment', () => {
  const violations = lintSource({
    filePath: 'packages/kit-bg/src/services/ServiceFoo.ts',
    source: `
      async function run(password: string, data: Buffer) {
        // kdf-non-db-tx-ignore: inside active IDBTransaction
        await decryptAsync({ password, data });
      }
    `,
  });
  assert.equal(violations.length, 0);
});
