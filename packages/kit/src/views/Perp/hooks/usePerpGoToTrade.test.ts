/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EModalPerpRoutes } from '@onekeyhq/shared/src/routes/perp';

import { usePerpGoToTrade } from './usePerpGoToTrade';
import { usePerpsTradingUiMode } from './usePerpsTradingUiMode';

const mockNavigation = {
  isFocused: jest.fn(() => true),
  popStack: jest.fn(),
  replace: jest.fn(),
};
const mockSettings = { mobileTradingMode: 'simple' };
const mockSetSettings = jest.fn();
const mockPlatform = platformEnv;
const mockMedia = { gtMd: false };
const mockProof = { source: 'trade-history-details' };
const mockActions = {
  captureInstrumentSwitchSubscriptionProof: jest.fn(async () => mockProof),
  switchTradeInstrument: jest.fn(async () => true),
};
const mockToast = jest.fn();

const mockTradingModeSwitch = jest.fn<void, [unknown]>();
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    perp: {
      common: {
        perpTradingModeSwitch: (params: unknown) =>
          mockTradingModeSwitch(params),
      },
    },
  },
}));

jest.mock('@react-navigation/core', () => ({
  useNavigation: () => mockNavigation,
}));

jest.mock('@onekeyhq/components', () => ({ useMedia: () => mockMedia }));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: true },
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => mockNavigation,
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid', () => ({
  useHyperliquidActions: () => ({ current: mockActions }),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  usePerpsCustomSettingsAtom: () => [mockSettings, mockSetSettings],
}));
jest.mock('@onekeyhq/shared/src/errors/utils/errorToastUtils', () => ({
  __esModule: true,
  default: {
    toastIfError: (error: unknown) => {
      mockToast(error);
    },
  },
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockNavigation.isFocused.mockReturnValue(true);
  mockSettings.mobileTradingMode = 'simple';
  mockPlatform.isNative = true;
  mockPlatform.isWeb = true;
  mockPlatform.isExtension = false;
  mockPlatform.isDesktop = false;
  mockMedia.gtMd = false;
  mockActions.switchTradeInstrument.mockResolvedValue(true);
  mockActions.captureInstrumentSwitchSubscriptionProof.mockResolvedValue(
    mockProof,
  );
});

it.each([true, false])(
  'opens the exact contract in simple mode (native: %s)',
  async (isNative) => {
    mockPlatform.isNative = isNative;
    const { result } = renderHook(usePerpGoToTrade);
    await act(async () => {
      await result.current.goToTrade('xyz:CRWV');
    });
    expect(mockActions.switchTradeInstrument).toHaveBeenCalledWith({
      mode: 'perp',
      coin: 'xyz:CRWV',
      subscriptionRecoveryProof: mockProof,
    });
    expect(mockNavigation.replace).toHaveBeenCalledWith(
      EModalPerpRoutes.MobilePerpSimpleMarket,
      { coin: 'xyz:CRWV' },
    );
    expect(mockNavigation.popStack).not.toHaveBeenCalled();
  },
);

it.each(['isExtension', 'isDesktop'] as const)(
  'keeps a narrow %s window in professional mode despite the Easy preference',
  async (target) => {
    mockPlatform.isNative = false;
    mockPlatform.isWeb = false;
    mockPlatform[target] = true;
    const { result } = renderHook(() => ({
      mode: usePerpsTradingUiMode(),
      ...usePerpGoToTrade(),
    }));
    expect(result.current.mode).toBe('pro');
    await act(async () => result.current.goToTrade('BTC'));
    expect(mockNavigation.popStack).toHaveBeenCalledTimes(1);
    expect(mockNavigation.replace).not.toHaveBeenCalled();
  },
);

it('waits for the switch and ignores repeated taps', async () => {
  let finish: (value: boolean) => void = () => {};
  mockActions.switchTradeInstrument.mockReturnValueOnce(
    new Promise<boolean>((resolve) => {
      finish = resolve;
    }),
  );
  const { result } = renderHook(usePerpGoToTrade);
  let pending: Promise<void>;
  await act(async () => {
    pending = result.current.goToTrade('BTC');
    await result.current.goToTrade('ETH');
  });
  expect(result.current.switchingAsset).toBe(true);
  expect(mockNavigation.replace).not.toHaveBeenCalled();
  expect(mockActions.switchTradeInstrument).toHaveBeenCalledTimes(1);
  await act(async () => {
    finish(true);
    await pending;
  });
  expect(mockNavigation.replace).toHaveBeenCalledTimes(1);
  expect(result.current.switchingAsset).toBe(false);
});

it('does not navigate after a superseded switch', async () => {
  mockActions.switchTradeInstrument.mockResolvedValueOnce(false);
  const { result } = renderHook(usePerpGoToTrade);
  await act(async () => {
    await result.current.goToTrade('BTC');
  });
  expect(mockNavigation.replace).not.toHaveBeenCalled();
  expect(mockNavigation.popStack).not.toHaveBeenCalled();
});

it('does not reopen a page after leaving the detail', async () => {
  mockActions.switchTradeInstrument.mockImplementationOnce(async () => {
    mockNavigation.isFocused.mockReturnValue(false);
    return true;
  });
  const { result } = renderHook(usePerpGoToTrade);
  await act(async () => {
    await result.current.goToTrade('BTC');
  });
  expect(mockNavigation.replace).not.toHaveBeenCalled();
});

it('keeps errors visible and allows a retry', async () => {
  const error = new Error('switch failed');
  mockActions.switchTradeInstrument.mockRejectedValueOnce(error);
  const { result } = renderHook(usePerpGoToTrade);
  await act(async () => {
    await result.current.goToTrade('BTC');
  });
  expect(mockToast).toHaveBeenCalledWith(error);
  expect(mockNavigation.replace).not.toHaveBeenCalled();
  expect(mockNavigation.popStack).not.toHaveBeenCalled();
  expect(result.current.switchingAsset).toBe(false);
  await act(async () => {
    await result.current.goToTrade('BTC');
  });
  expect(mockNavigation.replace).toHaveBeenCalledTimes(1);
});

it.each(['pro', 'desktop'])(
  'preserves %s close-and-switch behavior',
  async (mode) => {
    if (mode === 'pro') mockSettings.mobileTradingMode = 'pro';
    else {
      mockPlatform.isNative = false;
      mockMedia.gtMd = true;
    }
    const { result } = renderHook(usePerpGoToTrade);
    await act(async () => {
      await result.current.goToTrade('BTC');
    });
    expect(mockNavigation.popStack).toHaveBeenCalledTimes(1);
    expect(mockActions.switchTradeInstrument).toHaveBeenCalledTimes(1);
    expect(mockNavigation.replace).not.toHaveBeenCalled();
  },
);

it('routes historical spot trades to professional mode', async () => {
  const { result } = renderHook(usePerpGoToTrade);
  await act(async () => {
    await result.current.goToTrade('@107');
  });
  expect(mockActions.switchTradeInstrument).toHaveBeenCalledWith({
    mode: 'spot',
    coin: '@107',
    subscriptionRecoveryProof: mockProof,
  });
  expect(mockTradingModeSwitch).toHaveBeenCalledWith({
    fromMode: 'simple',
    toMode: 'pro',
    source: 'spotEntry',
  });
  const update = mockSetSettings.mock.calls[0][0] as (settings: {
    mobileTradingMode: string;
    other: boolean;
  }) => { mobileTradingMode: string; other: boolean };
  expect(update({ mobileTradingMode: 'simple', other: true })).toEqual({
    mobileTradingMode: 'pro',
    other: true,
  });
  expect(mockNavigation.popStack).toHaveBeenCalledTimes(1);
  expect(mockNavigation.replace).not.toHaveBeenCalled();
});

it.each(['simple', 'pro'])(
  'returns a spot slice from nested history to the Pro tab (preference %s)',
  async (mode) => {
    mockSettings.mobileTradingMode = mode;
    const returnToPerps = jest.fn();
    const { result } = renderHook(() =>
      usePerpGoToTrade(undefined, returnToPerps),
    );
    await act(async () => result.current.goToTrade('@107'));
    expect(mockActions.switchTradeInstrument).toHaveBeenCalledWith(
      expect.objectContaining({ mode: 'spot', coin: '@107' }),
    );
    expect(returnToPerps).toHaveBeenCalledTimes(1);
    expect(mockNavigation.popStack).not.toHaveBeenCalled();
    expect(mockNavigation.replace).not.toHaveBeenCalled();
  },
);

it('opens the selector for a simple portfolio entry without a specified contract', async () => {
  const { result } = renderHook(usePerpGoToTrade);
  await act(async () => {
    await result.current.goToTrade();
  });
  expect(mockNavigation.replace).toHaveBeenCalledWith(
    EModalPerpRoutes.MobileTokenSelector,
  );
  expect(mockActions.switchTradeInstrument).not.toHaveBeenCalled();
});

it('returns to the professional panel from portfolio', async () => {
  mockSettings.mobileTradingMode = 'pro';
  const { result } = renderHook(usePerpGoToTrade);
  await act(async () => {
    await result.current.goToTrade();
  });
  expect(mockNavigation.popStack).toHaveBeenCalledTimes(1);
  expect(mockNavigation.replace).not.toHaveBeenCalled();
});

it.each([true, false])(
  'returns to an existing simple market for the same coin (native: %s)',
  async (isNative) => {
    mockPlatform.isNative = isNative;
    const { result } = renderHook(() => usePerpGoToTrade('BTC'));
    await act(async () => result.current.goToTrade('BTC'));
    expect(mockNavigation.popStack).toHaveBeenCalledTimes(1);
    expect(mockNavigation.replace).not.toHaveBeenCalled();
  },
);

it('opens a different contract instead of returning to the source market', async () => {
  const { result } = renderHook(() => usePerpGoToTrade('BTC'));
  await act(async () => result.current.goToTrade('ETH'));
  expect(mockNavigation.popStack).not.toHaveBeenCalled();
  expect(mockNavigation.replace).toHaveBeenCalledWith(
    EModalPerpRoutes.MobilePerpSimpleMarket,
    { coin: 'ETH' },
  );
});

it.each([
  [true, false, 'simple', 'simple'],
  [true, true, 'simple', 'simple'],
  [false, false, 'simple', 'simple'],
  [false, true, 'simple', 'pro'],
  [true, false, 'pro', 'pro'],
  [false, false, 'pro', 'pro'],
] as const)(
  'resolves analytics mode for native=%s wide=%s preference=%s',
  (isNative, gtMd, preference, expected) => {
    mockPlatform.isNative = isNative;
    mockMedia.gtMd = gtMd;
    mockSettings.mobileTradingMode = preference;
    const { result } = renderHook(usePerpsTradingUiMode);
    expect(result.current).toBe(expected);
  },
);
