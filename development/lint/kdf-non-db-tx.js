#!/usr/bin/env node
/* eslint-disable no-continue */

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const { parse } = require('@babel/parser');

const SOURCE_FILE_RE = /\.(?:js|jsx|ts|tsx)$/u;
const TYPESCRIPT_FILE_RE = /\.tsx?$/u;
const JSX_FILE_RE = /\.(?:jsx|tsx)$/u;

const SCOPED_PREFIXES = [
  'packages/kit-bg/src/services/',
  'packages/kit-bg/src/vaults/',
  'packages/kit-bg/src/migrations/',
  'packages/core/src/chains/',
];

// V4LocalDbBase intentionally runs legacy 5k PBKDF2 inside V4 IDB transactions.
const EXCLUDED_FILES = new Set([
  'packages/kit-bg/src/migrations/v4ToV5Migration/v4local/V4LocalDbBase.ts',
]);

// Object-argument KDF-sensitive crypto functions that default to sync JS PBKDF2
// on Web/Desktop/Extension when kdfBackend is omitted.
const OBJECT_ARG_KDF_FNS = new Set([
  'encryptAsync',
  'decryptAsync',
  'decryptAsyncWithMetadata',
  'encryptStringAsync',
  'decryptStringAsync',
  'encryptAsyncWithFormat',
  'encryptStringAsyncWithFormat',
  'encryptRevealableSeedWithFormat',
  'encryptImportedCredentialWithFormat',
  'encryptRevealableSeed',
  'decryptRevealableSeed',
  'decryptRevealableSeedWithMetadata',
  'encryptImportedCredential',
  'decryptImportedCredential',
  'decryptImportedCredentialWithMetadata',
  'encryptVerifyString',
  'decryptVerifyString',
  'decryptVerifyStringWithMetadata',
  'mnemonicFromEntropyAsync',
  'seedFromHdCredentialAsync',
]);

// Positional-argument KDF-sensitive crypto functions: fnName -> 1-based arg index
// where options/kdfParams/kdfBackend must be passed.
const POSITIONAL_ARG_KDF_FNS = new Map([
  ['mnemonicFromEntropy', 3],
  ['tonMnemonicFromEntropy', 3],
  ['revealableSeedFromTonMnemonic', 3],
  ['revealableSeedFromMnemonic', 4],
  ['rawEntropyFromHdCredential', 3],
  ['batchGetPrivateKeys', 7],
]);

const KDF_HELPER_NAMES = new Set([
  'getPbkdf2KdfParamsForNonDbTx',
  'getPbkdf2KdfParamsForNonDbTxNoCache',
  'getLocalPasswordKdfParams',
]);

const IGNORE_MARKER = 'kdf-non-db-tx-ignore:';

function isIgnoredSourceFile(filePath) {
  return (
    /(?:^|\/)(?:__mocks__|__tests__|__test-utils__|test-utils)(?:\/|$)/u.test(
      filePath,
    ) || /\.(?:spec|test)\.(?:js|jsx|ts|tsx)$/u.test(filePath)
  );
}

function isTargetFile(filePath) {
  if (!SOURCE_FILE_RE.test(filePath) || isIgnoredSourceFile(filePath)) {
    return false;
  }
  if (EXCLUDED_FILES.has(filePath)) {
    return false;
  }
  return SCOPED_PREFIXES.some((prefix) => filePath.startsWith(prefix));
}

function getRepositorySourceFiles(rootDir) {
  const result = spawnSync(
    'git',
    ['ls-files', '--cached', '--others', '--exclude-standard', '-z', '--'],
    {
      cwd: rootDir,
      encoding: 'utf8',
      maxBuffer: 1024 * 1024 * 50,
    },
  );
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(result.stderr || 'Unable to list repository files.');
  }
  return result.stdout
    .split('\0')
    .filter(
      (filePath) =>
        isTargetFile(filePath) && fs.existsSync(path.join(rootDir, filePath)),
    );
}

function parseSource(source, filePath) {
  const plugins = [
    'decorators-legacy',
    'classProperties',
    'classPrivateProperties',
    'classPrivateMethods',
    'dynamicImport',
    'topLevelAwait',
    'importAttributes',
  ];
  if (TYPESCRIPT_FILE_RE.test(filePath)) {
    plugins.push('typescript');
  }
  if (JSX_FILE_RE.test(filePath)) {
    plugins.push('jsx');
  }
  return parse(source, {
    sourceType: 'unambiguous',
    errorRecovery: true,
    plugins,
  });
}

function walkAst(node, visitor) {
  if (!node || typeof node !== 'object') {
    return;
  }
  if (Array.isArray(node)) {
    for (const item of node) {
      walkAst(item, visitor);
    }
    return;
  }
  if (typeof node.type === 'string') {
    visitor(node);
  }
  for (const key of Object.keys(node)) {
    if (key === 'loc' || key === 'start' || key === 'end' || key === 'tokens') {
      continue;
    }
    const child = node[key];
    if (child && typeof child === 'object') {
      walkAst(child, visitor);
    }
  }
}

function getCalleeName(callee) {
  if (!callee) {
    return null;
  }
  if (callee.type === 'Identifier') {
    return callee.name;
  }
  if (
    callee.type === 'MemberExpression' &&
    !callee.computed &&
    callee.property &&
    callee.property.type === 'Identifier'
  ) {
    return callee.property.name;
  }
  return null;
}

function isKdfHelperCall(node) {
  if (!node || node.type !== 'CallExpression') {
    return false;
  }
  const name = getCalleeName(node.callee);
  return Boolean(name && KDF_HELPER_NAMES.has(name));
}

function isKdfParamsExpression(node) {
  if (!node) {
    return false;
  }
  if (isKdfHelperCall(node)) {
    return true;
  }
  if (node.type === 'Identifier') {
    return /kdf/iu.test(node.name);
  }
  if (
    node.type === 'MemberExpression' &&
    !node.computed &&
    node.property &&
    node.property.type === 'Identifier'
  ) {
    return /kdf/iu.test(node.property.name);
  }
  if (node.type === 'ConditionalExpression') {
    return (
      isKdfParamsExpression(node.consequent) ||
      isKdfParamsExpression(node.alternate)
    );
  }
  if (node.type === 'LogicalExpression') {
    return (
      isKdfParamsExpression(node.left) || isKdfParamsExpression(node.right)
    );
  }
  return false;
}

function hasKdfStrategyInObjectArg(arg) {
  if (!arg) {
    return false;
  }
  if (arg.type !== 'ObjectExpression') {
    // Non-literal object (e.g. forwarding `params` / `options`) is allowed
    // when the identifier suggests params forwarding.
    return (
      arg.type === 'Identifier' && /^(params|options|query)$/u.test(arg.name)
    );
  }
  for (const prop of arg.properties) {
    if (prop.type === 'SpreadElement') {
      if (
        isKdfParamsExpression(prop.argument) ||
        (prop.argument.type === 'Identifier' &&
          /^(params|options|query)$/u.test(prop.argument.name))
      ) {
        return true;
      }
      continue;
    }
    if (prop.type === 'ObjectProperty' && !prop.computed) {
      let keyName = null;
      if (prop.key.type === 'Identifier') {
        keyName = prop.key.name;
      } else if (prop.key.type === 'StringLiteral') {
        keyName = prop.key.value;
      }
      if (keyName === 'kdfBackend' || keyName === 'iterations') {
        return true;
      }
    }
  }
  return false;
}

function hasIgnoreComment(sourceLines, lineNumber) {
  const startIdx = Math.max(0, lineNumber - 3);
  const endIdx = Math.min(sourceLines.length - 1, lineNumber - 1);
  for (let i = startIdx; i <= endIdx; i += 1) {
    if (sourceLines[i].includes(IGNORE_MARKER)) {
      return true;
    }
  }
  return false;
}

function lintSource({ filePath, source }) {
  const violations = [];
  const sourceLines = source.split('\n');
  const ast = parseSource(source, filePath);

  walkAst(ast.program, (node) => {
    if (node.type !== 'CallExpression') {
      return;
    }
    const line = node.loc?.start?.line ?? 1;
    if (hasIgnoreComment(sourceLines, line)) {
      return;
    }

    const fnName = getCalleeName(node.callee);
    if (!fnName) {
      return;
    }

    // Rule 1: forbid direct pbkdf2Sync calls in scoped directories.
    if (fnName === 'pbkdf2Sync') {
      violations.push({
        filePath,
        line,
        fnName,
        message:
          'Direct pbkdf2Sync() call is forbidden in services/vaults/migrations/chains. Use async crypto APIs with getPbkdf2KdfParamsForNonDbTx().',
      });
      return;
    }

    // Rule 2a: object-argument KDF-sensitive crypto functions.
    if (OBJECT_ARG_KDF_FNS.has(fnName)) {
      // Skip method calls on unrelated objects (e.g. this.encryptAsync) unless
      // direct identifier call or member on secret/aes256/webembedApiProxy.secret.
      if (node.callee.type === 'MemberExpression') {
        const obj = node.callee.object;
        const isKnownCryptoTarget =
          (obj.type === 'Identifier' &&
            /^(secret|aes256|appCrypto)$/u.test(obj.name)) ||
          (obj.type === 'MemberExpression' &&
            obj.property?.type === 'Identifier' &&
            obj.property.name === 'secret');
        if (!isKnownCryptoTarget) {
          return;
        }
      }
      const firstArg = node.arguments[0];
      if (!hasKdfStrategyInObjectArg(firstArg)) {
        violations.push({
          filePath,
          line,
          fnName,
          message: `${fnName}() is missing kdfBackend (e.g. ...getPbkdf2KdfParamsForNonDbTx() or ...getPbkdf2KdfParamsForNonDbTxNoCache()). Without it, Web/Desktop/Extension fall back to synchronous 600k JS PBKDF2.`,
        });
      }
      return;
    }

    // Rule 2b: positional-argument KDF-sensitive crypto functions.
    if (POSITIONAL_ARG_KDF_FNS.has(fnName)) {
      if (node.callee.type === 'MemberExpression') {
        return;
      }
      const requiredIndex = POSITIONAL_ARG_KDF_FNS.get(fnName);
      const arg = node.arguments[requiredIndex - 1];
      const isMissing =
        !arg || (arg.type === 'Identifier' && arg.name === 'undefined');
      if (isMissing) {
        violations.push({
          filePath,
          line,
          fnName,
          message: `${fnName}() is missing KDF options at argument #${requiredIndex} (e.g. getPbkdf2KdfParamsForNonDbTx() or getPbkdf2KdfParamsForNonDbTxNoCache()).`,
        });
      }
    }
  });

  return violations;
}

function runLint({ rootDir = process.cwd() } = {}) {
  const files = getRepositorySourceFiles(rootDir);
  const violations = [];
  for (const filePath of files) {
    const absPath = path.join(rootDir, filePath);
    const source = fs.readFileSync(absPath, 'utf8');
    violations.push(...lintSource({ filePath, source }));
  }
  return { filesScanned: files.length, violations };
}

function main() {
  const { filesScanned, violations } = runLint();
  if (violations.length > 0) {
    console.error(
      `[lint:kdf-non-db-tx] Found ${violations.length} violation(s) across ${filesScanned} files:\n`,
    );
    for (const v of violations) {
      console.error(`  ${v.filePath}:${v.line} [${v.fnName}] ${v.message}`);
    }
    console.error(
      `\nFix by passing ...getPbkdf2KdfParamsForNonDbTx() / ...getPbkdf2KdfParamsForNonDbTxNoCache() for non-IndexedDB-transaction callers, or annotate genuine IDB-transaction callers with "// ${IGNORE_MARKER} <reason>".`,
    );
    process.exit(1);
  }
  console.log(
    `[lint:kdf-non-db-tx] OK (${filesScanned} files checked, 0 violations).`,
  );
}

if (require.main === module) {
  main();
}

module.exports = {
  IGNORE_MARKER,
  OBJECT_ARG_KDF_FNS,
  POSITIONAL_ARG_KDF_FNS,
  isTargetFile,
  lintSource,
  runLint,
};
