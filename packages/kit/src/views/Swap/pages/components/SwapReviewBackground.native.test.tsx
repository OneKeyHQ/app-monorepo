/** @jest-environment jsdom */
// cspell:ignore skia

import * as React from 'react';

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

import { transformFileSync } from '@swc/core';
import { render, screen } from '@testing-library/react';
import jsxRuntime from 'react/jsx-runtime';

const metroRequireSource = fs.readFileSync(
  require.resolve('metro-runtime/src/polyfills/require.js'),
  'utf8',
);

const BACKGROUND_FILE = path.join(__dirname, 'SwapReviewBackground.native.tsx');
const LOADER_FILE = path.join(__dirname, 'loadSwapReviewSkia.native.ts');

const MODULE_IDS = {
  react: 1,
  'react/jsx-runtime': 2,
  'react-native': 3,
  'react-native-reanimated': 4,
  '@onekeyhq/shared/src/performance/deviceMemory': 5,
  '@onekeyhq/shared/src/platformEnv': 6,
  '@shopify/react-native-skia': 7,
  './SwapReviewBackground.native': 8,
  './loadSwapReviewSkia.native': 9,
} as const;

type TMetroRequire = (moduleId: number) => unknown;
type TMetroFactory = (
  globalObj: unknown,
  metroRequire: TMetroRequire,
  metroImportDefault: TMetroRequire,
  metroImportAll: TMetroRequire,
  moduleObj: { exports: unknown },
  exportsObj: unknown,
) => void;

interface IMetroContext {
  global?: IMetroContext;
  __DEV__: boolean;
  __METRO_GLOBAL_PREFIX__: string;
  ErrorUtils: { reportFatalError: jest.Mock<void, [unknown]> };
  console: Console;
  __r?: TMetroRequire;
  __d?: (factory: TMetroFactory, moduleId: number, deps: number[]) => void;
}

function compileCjs(filePath: string) {
  return transformFileSync(filePath, {
    jsc: {
      target: 'es2022',
      parser: { syntax: 'typescript', tsx: true },
      transform: { react: { runtime: 'automatic' } },
    },
    module: { type: 'commonjs' },
  }).code;
}

function createMetroHarness(skiaFactory: () => unknown) {
  const reportFatalError = jest.fn<void, [unknown]>();
  const context = vm.createContext({
    __DEV__: false,
    __METRO_GLOBAL_PREFIX__: '',
    ErrorUtils: { reportFatalError },
    console,
  } as IMetroContext) as IMetroContext;
  context.global = context;

  vm.runInContext(metroRequireSource, context, {
    filename: 'metro-runtime/src/polyfills/require.js',
  });

  const metroRequire = context.__r!;
  const metroDefine = context.__d!;

  const defineValue = (moduleId: number, factory: () => unknown) => {
    metroDefine(
      (_g, _r, _d, _a, moduleObj) => {
        moduleObj.exports = factory();
      },
      moduleId,
      [],
    );
  };

  const defineSource = (moduleId: number, filePath: string) => {
    const compiled = vm.runInContext(
      `(function(require, module, exports) {\n${compileCjs(filePath)}\n})`,
      context,
      { filename: filePath },
    ) as (
      localRequire: (dep: string) => unknown,
      moduleObj: { exports: unknown },
      exportsObj: unknown,
    ) => void;

    metroDefine(
      (_g, runtimeRequire, _d, _a, moduleObj, exportsObj) => {
        compiled(
          (dep) => runtimeRequire(MODULE_IDS[dep as keyof typeof MODULE_IDS]),
          moduleObj,
          exportsObj,
        );
      },
      moduleId,
      [],
    );
  };

  defineValue(MODULE_IDS.react, () => React);
  defineValue(MODULE_IDS['react/jsx-runtime'], () => jsxRuntime);
  defineValue(MODULE_IDS['react-native'], () => ({
    StyleSheet: { absoluteFill: {} },
    View: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
  }));
  defineValue(MODULE_IDS['react-native-reanimated'], () => ({
    useDerivedValue: (getValue: () => unknown) => ({ value: getValue() }),
    useFrameCallback: () => ({ setActive: jest.fn() }),
    useSharedValue: (initial: unknown) => ({ value: initial }),
  }));
  defineValue(
    MODULE_IDS['@onekeyhq/shared/src/performance/deviceMemory'],
    () => ({ IS_LOW_END_DEVICE: true }),
  );
  defineValue(MODULE_IDS['@onekeyhq/shared/src/platformEnv'], () => ({
    __esModule: true,
    default: { isNativeIOSMacCatalyst: false },
  }));
  defineValue(MODULE_IDS['@shopify/react-native-skia'], skiaFactory);
  defineSource(MODULE_IDS['./SwapReviewBackground.native'], BACKGROUND_FILE);
  if (fs.existsSync(LOADER_FILE)) {
    defineSource(MODULE_IDS['./loadSwapReviewSkia.native'], LOADER_FILE);
  }

  return {
    metroRequire,
    metroDefine,
    reportFatalError,
    loadComponent: () =>
      (
        metroRequire(MODULE_IDS['./SwapReviewBackground.native']) as {
          SwapReviewVeil: React.ComponentType<{ isDark: boolean }>;
        }
      ).SwapReviewVeil,
  };
}

describe('SwapReviewVeil Metro guardedLoadModule semantics', () => {
  it('does not call ErrorUtils.reportFatalError when first Skia init throws', () => {
    const skiaInitError = new Error('Native RNSkia Module cannot be found');
    let skiaFactoryCalls = 0;
    const harness = createMetroHarness(() => {
      skiaFactoryCalls += 1;
      throw skiaInitError;
    });

    const SwapReviewVeil = harness.loadComponent();
    expect(skiaFactoryCalls).toBe(0);
    expect(harness.reportFatalError).not.toHaveBeenCalled();

    const first = render(<SwapReviewVeil isDark={false} />);
    expect(first.container.innerHTML).toBe('');
    expect(skiaFactoryCalls).toBe(1);
    expect(harness.reportFatalError).not.toHaveBeenCalled();

    const second = render(<SwapReviewVeil isDark />);
    expect(second.container.innerHTML).toBe('');
    expect(skiaFactoryCalls).toBe(1);
    expect(harness.reportFatalError).not.toHaveBeenCalled();
  });

  it('does not call ErrorUtils.reportFatalError when Skia already failed earlier', () => {
    const priorSkiaError = new Error('Native Skia JSI bindings failed');
    let skiaFactoryCalls = 0;
    const harness = createMetroHarness(() => {
      skiaFactoryCalls += 1;
      throw priorSkiaError;
    });

    const earlierCallerId = 999;
    harness.metroDefine(
      (_g, runtimeRequire, _d, _a, moduleObj) => {
        try {
          runtimeRequire(MODULE_IDS['@shopify/react-native-skia']);
        } catch (error) {
          moduleObj.exports = { error };
        }
      },
      earlierCallerId,
      [],
    );
    expect(harness.metroRequire(earlierCallerId)).toEqual({
      error: priorSkiaError,
    });
    expect(skiaFactoryCalls).toBe(1);
    expect(harness.reportFatalError).not.toHaveBeenCalled();

    const SwapReviewVeil = harness.loadComponent();
    const view = render(<SwapReviewVeil isDark={false} />);
    expect(view.container.innerHTML).toBe('');
    expect(skiaFactoryCalls).toBe(1);
    expect(harness.reportFatalError).not.toHaveBeenCalled();
  });

  it('loads Skia lazily on first render and renders the veil when Skia succeeds', () => {
    const makeEffect = jest.fn(() => ({ id: 'veil-effect' }));
    let skiaFactoryCalls = 0;
    const harness = createMetroHarness(() => {
      skiaFactoryCalls += 1;
      return {
        Canvas: ({ children }: React.PropsWithChildren) => (
          <canvas data-testid="veil-canvas">{children}</canvas>
        ),
        Fill: ({ children }: React.PropsWithChildren) => <>{children}</>,
        Shader: () => <div data-testid="veil-shader" />,
        Skia: { RuntimeEffect: { Make: makeEffect } },
      };
    });

    const SwapReviewVeil = harness.loadComponent();
    expect(skiaFactoryCalls).toBe(0);

    render(<SwapReviewVeil isDark={false} />);
    expect(skiaFactoryCalls).toBe(1);
    expect(makeEffect).toHaveBeenCalledTimes(1);
    expect(harness.reportFatalError).not.toHaveBeenCalled();
    expect(screen.getByTestId('veil-canvas')).toBeTruthy();
    expect(screen.getByTestId('veil-shader')).toBeTruthy();
  });
});
