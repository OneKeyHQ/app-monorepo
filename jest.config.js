// https://jestjs.io/docs/configuration
const util = require('node:util');

const { defaults } = require('jest-config');

const {
  getWorktreeCacheSuffix,
} = require('./development/scripts/worktree-cache');

const exec = util.promisify(require('node:child_process').exec);

module.exports = async () => {
  const { stdout } = await exec('yarn config get cacheFolder');
  const cacheDirectory = stdout.trim().replace('\n', '');
  const isCI = Boolean(process.env.CI);
  const suffix = getWorktreeCacheSuffix(__dirname, isCI);
  const htmlReport = isCI || process.env.JEST_HTML_REPORTER === '1';
  return {
    // https://jestjs.io/docs/configuration#maxconcurrency-number
    maxConcurrency: 1,
    maxWorkers: 1,
    // Recycle workers after heavy suites so V8 coverage + module graphs do not
    // accumulate indefinitely across long sharded CI runs on 16 GB runners.
    workerIdleMemoryLimit: isCI
      ? '1536MB'
      : process.env.JEST_WORKER_IDLE_MEMORY_LIMIT || '1024MB',
    // @swc/jest, react-native, jest-expo, jest-expo/web,
    preset: 'jest-expo/web', // require *.web.ts, do not require *.native.ts
    coverageProvider: 'v8',
    collectCoverageFrom: [
      'packages/core/src/**/*.ts',
      'packages/shared/src/**/*.ts',
      'packages/kit-bg/src/**/*.ts',
      '!**/*.d.ts',
      '!**/index.ts',
      '!**/__mocks__/**',
      '!**/*.test.ts',
      '!**/*.test.tsx',
      '!**/__tests__/**',
    ],
    coverageReporters: ['text', 'lcov', 'json-summary'],
    coverageThreshold: {
      global: {
        statements: 10,
        branches: 35,
        functions: 10,
      },
    },
    cacheDirectory: `${cacheDirectory}/.app-mono-jest-cache${suffix}`,
    setupFilesAfterEnv: [
      './jest-setup.js',
      './node_modules/react-native-gesture-handler/jestSetup.js',
    ],
    // buffer type incorrect if use [jsdom] https://github.com/facebook/jest/issues/4422
    // jest-environment-node, node, jsdom
    testEnvironment: 'jest-environment-node',
    // jest-expo 58's web preset defaults to the `browser` export condition,
    // which resolves ESM-only browser builds under this node environment.
    testEnvironmentOptions: {
      customExportConditions: ['node', 'node-addons'],
    },
    verbose: true,
    moduleFileExtensions: [
      ...defaults.moduleFileExtensions,
      'd.ts',
      'jest.ts', // not working
      'jest.tsx',
      'ts',
      'tsx',
    ],
    // 'extensionsToTreatAsEsm': ['.wasm', '.ts'],
    moduleNameMapper: {
      '^react-native$': 'react-native-web',
      // Keep the TypeScript declaration alias from replacing executable code in Jest.
      '^react\\-native\\-webview/src/WebViewShared$':
        require.resolve('react-native-webview/src/WebViewShared.tsx'),
      // '^(\\.{1,2}/.*/cardano_message_signing_bg\\.wasm\\.js)$': '$1',
      '\\.(jpg|jpeg|png|gif|eot|otf|webp|svg|ttf|woff|woff2|mp4|webm|wav|mp3|m4a|aac|oga)$':
        '<rootDir>/__mocks__/fileMock.js',
      '\\.(css|less)$': '<rootDir>/__mocks__/styleMock.js',
      '^@onekeyhq/components/src/forms/AutoSizeInput/(amountEditor|useAmountEditor)$':
        '<rootDir>/packages/components/src/forms/AutoSizeInput/$1',
      '@onekeyhq/components': '<rootDir>/__mocks__/componentsMock.ts',
      '^@onekeyhq/shared/src/logger/logger$':
        '<rootDir>/packages/shared/src/logger/logger.ts',
      '@emurgo/cardano-serialization-lib-browser':
        '@emurgo/cardano-serialization-lib-nodejs',
      '@emurgo/cardano-message-signing-browser':
        '@emurgo/cardano-message-signing-nodejs',
      '\\./adaWebSdk$':
        '<rootDir>/packages/core/src/chains/ada/sdkAda/sdk/adaWebSdk.jest.ts',
      // jest-expo/web ignores .native.ts, but many suites mock platformEnv as
      // native and transitively construct native-owned storage singletons.
      // Resolve the native implementations so those singletons build under
      // jest; their platformEnv branches still honor each suite's mock.
      '^(.+)/nativeSyncStorageParts$': '$1/nativeSyncStorageParts.native',
      '^(.+)/jotaiStorageNativeMMKV$': '$1/jotaiStorageNativeMMKV.native',
      '^lodash-es$': 'lodash',
      // 'react-native-aes-crypto': '<rootDir>/__mocks__/emptyMock.js',
      // 'react-native-reanimated': '<rootDir>/__mocks__/emptyMock.js',
    },
    // TODO unify with transpile modules
    transformIgnorePatterns: [
      'node_modules/(?!(@onekeyfe/zcash-keys|react-native-reanimated|react-native-aes-crypto|@onekeyfe/react-native-device-utils|@onekeyfe/react-native-native-overlay|@onekeyfe/react-native-native-list|@onekeyfe/react-native-segment-slider|@react-navigation/(core|native|routers)|@keystonehq/bc-ur-registry-eth|@mysten/(sui|bcs|utils)|@noble/hashes|@scure/(base|bip32|bip39)|timeout-signal|p-limit|p-timeout|p-retry|is-network-error|yocto-queue|react-native-webview|react-native-web/dist/(exports|modules))/)',
    ],
    transform: {
      'node_modules/(@mysten/(sui|bcs|utils)|@noble/hashes|@scure/(base|bip32|bip39))/.+\\.m?js$':
        [
          '@swc/jest',
          {
            jsc: {
              target: 'es2022',
              parser: {
                syntax: 'typescript',
                tsx: true,
                decorators: true,
              },
              transform: {
                legacyDecorator: true,
                decoratorMetadata: true,
                react: {
                  runtime: 'automatic',
                },
              },
            },
          },
        ],
      '^.+\\.[jt]sx?$': [
        '@swc/jest',
        {
          jsc: {
            target: 'es2022',
            parser: {
              syntax: 'typescript',
              tsx: true,
              decorators: true,
            },
            transform: {
              legacyDecorator: true,
              decoratorMetadata: true,
              react: {
                runtime: 'automatic',
              },
            },
          },
        },
      ],
    },
    reporters: htmlReport
      ? [
          'default',
          [
            './node_modules/jest-html-reporter',
            { pageTitle: 'Jest UnitTest Report' },
          ],
        ]
      : ['default'],
    modulePathIgnorePatterns: [
      '<rootDir>/.claude/worktrees/',
      // Disposable repo clones created by the render-baseline e2e harness
      // (apps/web/e2e/render-baseline-compare.e2e.js). Each clone carries a
      // full packages/ tree, which collides with the real one in the Haste
      // module map and breaks every react-native-preset suite.
      '<rootDir>/.tmp/',
      '<rootDir>/.worktree/',
      '<rootDir>/.worktrees/',
      '<rootDir>/ignore/',
    ],
    testPathIgnorePatterns: [
      // Detox E2E tests have their own Jest config under apps/mobile/e2e and must not run in unit-test CI.
      'apps/mobile/e2e',
      // CLI integration/smoke tests require a built binary and must not run in unit-test CI.
      '\\.integration\\.test\\.ts$',
      '-smoke\\.test\\.ts$',
      // Node built-in test runner suites (*.node-test.js) run via `node --test` in lint CI.
      '\\.node-test\\.js$',
      // Browser benchmark self-tests use node:test through an explicit script.
      '<rootDir>/apps/web/e2e/.*\\.test\\.js$',
      '<rootDir>/\\.claude/worktrees/',
      '<rootDir>/\\.tmp/',
      '<rootDir>/\\.worktree/',
      '<rootDir>/\\.worktrees/',
      '<rootDir>/ignore/',
      'packages/core/src/chains/ada',
      'packages/core/src/chains/algo',
      'packages/core/src/chains/apt',
      'packages/core/src/chains/bch',
      'packages/core/src/chains/cfx',
      'packages/core/src/chains/doge',
      'packages/core/src/chains/dot',
      'packages/core/src/chains/fil',
      'packages/core/src/chains/kaspa',
      'packages/core/src/chains/ltc',
      'packages/core/src/chains/near',
      'packages/core/src/chains/nexa',
      'packages/core/src/chains/stc',
      'packages/core/src/chains/xrp',
    ],
  };
};
