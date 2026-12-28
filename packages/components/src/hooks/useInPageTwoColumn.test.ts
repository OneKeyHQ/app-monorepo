/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { acquireTransientWindowRotation } from '@onekeyhq/shared/src/utils/transientWindowRotation';

import {
  getIsInPageTwoColumn,
  getIsTabletWindow,
  useIsInPageTwoColumn,
  useIsTabletWindow,
} from './useInPageTwoColumn';

let mockWindow = { width: 0, height: 0 };
const mockListeners = new Set<() => void>();
jest.mock('react-native', () => ({
  Dimensions: {
    get: () => mockWindow,
    addEventListener: (_event: string, listener: () => void) => {
      mockListeners.add(listener);
      return { remove: () => mockListeners.delete(listener) };
    },
  },
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNativeAndroid: false },
}));
let mockIsTablet = false;
jest.mock('./useIsTablet', () => ({ isNativeTablet: () => mockIsTablet }));

type IDevice = 'iPad' | 'android' | 'phone';
const setDevice = (device: IDevice, width: number, height: number) => {
  mockIsTablet = device !== 'phone';
  platformEnv.isNativeAndroid = device === 'android';
  mockWindow = { width, height };
};

const resizeTo = (width: number, height: number) =>
  act(() => {
    mockWindow = { width, height };
    mockListeners.forEach((listener) => listener());
  });

it.each([
  ['useIsInPageTwoColumn', useIsInPageTwoColumn],
  ['useIsTabletWindow', useIsTabletWindow],
])('%s renders only when its answer changes', (_, useAnswer) => {
  setDevice('iPad', 600, 1158);
  const answers: boolean[] = [];
  renderHook(() => answers.push(useAnswer()));
  resizeTo(620, 1158);
  resizeTo(1158, 756);
  resizeTo(1200, 756);
  expect(answers).toEqual([false, true]);
});

describe('useIsInPageTwoColumn', () => {
  it.each<[string, IDevice, number, number, boolean]>([
    ['iPad mini landscape', 'iPad', 1158, 756, true],
    ['iPad mini portrait', 'iPad', 756, 1158, false],
    ['13" iPad Pro portrait', 'iPad', 1032, 1376, false],
    ['the narrowest landscape', 'iPad', 1000, 700, true],
    ['a narrow Stage Manager window', 'iPad', 999, 700, false],
    ['Android tablet landscape', 'android', 1280, 800, true],
    ['Android tablet portrait', 'android', 800, 1280, false],
    ['unfolded foldable', 'android', 841, 673, false],
    ['phone', 'phone', 1200, 800, false],
  ])('%s (%s %ix%i) → %s', (_, device, width, height, expected) => {
    setDevice(device, width, height);
    expect(renderHook(() => useIsInPageTwoColumn()).result.current).toBe(
      expected,
    );
  });

  it.each<[string, IDevice, number, number, boolean]>([
    ['iPad mini landscape', 'iPad', 1158, 756, true],
    ['iPad mini portrait', 'iPad', 756, 1158, true],
    ['the narrowest iPad', 'iPad', 744, 1133, true],
    ['Split View / Stage Manager', 'iPad', 743, 1133, false],
    ['a low Stage Manager window', 'iPad', 743, 600, false],
    ['Android tablet portrait', 'android', 800, 1280, true],
    ['unfolded foldable', 'android', 673, 841, true],
    ['folded foldable', 'android', 411, 960, false],
    ['phone', 'phone', 800, 1200, false],
  ])(
    'with phone-wide columns: %s (%s %ix%i) → %s',
    (_, device, width, height, expected) => {
      setDevice(device, width, height);
      const { result } = renderHook(() =>
        useIsInPageTwoColumn({ allowPhoneWideColumns: true }),
      );
      expect(result.current).toBe(expected);
    },
  );

  // Android's chart full screen turns the window over a page that stays upright.
  it.each<[string, number, number, object | undefined]>([
    ['a tablet', 1280, 800, undefined],
    ['a folded foldable', 960, 411, { allowPhoneWideColumns: true }],
  ])(
    'keeps one column under a chart that turned %s',
    (_, width, height, options) => {
      setDevice('android', width, height);
      const release = acquireTransientWindowRotation();
      const { result } = renderHook(() => useIsInPageTwoColumn(options));
      expect(result.current).toBe(false);
      expect(getIsInPageTwoColumn(options)).toBe(false);
      release();
    },
  );

  it.each<[string, number, number, boolean[]]>([
    ['turns back', 800, 1280, [false]],
    // Android 16 lets large screens ignore the portrait lock.
    ['stays turned', 1280, 800, [false, true]],
  ])(
    'follows a window that %s after the chart full screen',
    (_, width, height, expected) => {
      setDevice('android', 800, 1280);
      const answers: boolean[] = [];
      renderHook(() => answers.push(useIsInPageTwoColumn()));
      let release: () => void = () => undefined;
      act(() => {
        release = acquireTransientWindowRotation();
      });
      resizeTo(1280, 800);
      resizeTo(width, height);
      act(() => release());
      expect(answers).toEqual(expected);
      expect(getIsInPageTwoColumn()).toBe(expected[expected.length - 1]);
    },
  );
});

describe('getIsInPageTwoColumn', () => {
  it('splits an upright tablet only for pages that fit phone-wide columns', () => {
    setDevice('iPad', 756, 1158);
    expect(getIsInPageTwoColumn()).toBe(false);
    expect(getIsInPageTwoColumn({ allowPhoneWideColumns: true })).toBe(true);
  });
});

describe('getIsTabletWindow', () => {
  it.each<[string, IDevice, number, boolean]>([
    ['iPad mini', 'iPad', 756, true],
    ['a narrow iPad window', 'iPad', 639, false],
    ['unfolded foldable', 'android', 673, true],
    ['folded foldable', 'android', 411, false],
    ['foldable iPhone', 'phone', 951, false],
  ])('%s (%s %i) → %s', (_, device, width, expected) => {
    setDevice(device, width, 800);
    expect(getIsTabletWindow(width)).toBe(expected);
    expect(renderHook(() => useIsTabletWindow()).result.current).toBe(expected);
  });
});
