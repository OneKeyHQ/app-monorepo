import { renderHook } from '@testing-library/react-native';

import { usePerpsMidPrice } from './usePerpsMidPrice';

const mockUsePromiseResult = jest.fn((..._args: unknown[]) => ({
  result: undefined,
}));

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    ...jest.requireActual<{ default: Record<string, unknown> }>(
      '@onekeyhq/shared/src/platformEnv',
    ).default,
    isNative: true,
  },
}));
jest.mock('../../../hooks/usePromiseResult', () => ({
  usePromiseResult: (...args: unknown[]) => mockUsePromiseResult(...args),
}));
jest.mock('../../../states/jotai/contexts/hyperliquid', () => ({
  useHyperliquidActions: () => ({ current: {} }),
  usePerpsMidByCoin: () => '100',
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  perpsActiveAssetCtxAtom: { atom: jest.fn() },
  usePerpsActiveAssetAtom: () => [{ coin: 'BTC' }],
  usePerpsActiveAssetCtxMidPriceBySource: () => '100',
}));

const mockPlatformEnv = jest.requireMock<{
  default: { isNative: boolean };
}>('@onekeyhq/shared/src/platformEnv').default;

const lastCheckIsFocused = () =>
  (
    mockUsePromiseResult.mock.calls.at(-1)?.[2] as
      | { checkIsFocused?: boolean }
      | undefined
  )?.checkIsFocused;

describe('usePerpsMidPrice', () => {
  beforeEach(() => {
    mockUsePromiseResult.mockClear();
    mockPlatformEnv.isNative = true;
  });

  it('does not track route focus for native position rows', () => {
    renderHook(() => usePerpsMidPrice({ coin: 'ETH', source: 'display' }));
    expect(lastCheckIsFocused()).toBe(false);

    renderHook(() => usePerpsMidPrice({ coin: 'ETH' }));
    expect(lastCheckIsFocused()).toBe(true);

    mockPlatformEnv.isNative = false;
    renderHook(() => usePerpsMidPrice({ coin: 'ETH', source: 'display' }));
    expect(lastCheckIsFocused()).toBe(true);
  });
});
