/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';

import { usePerpsTradingUiMode } from '../hooks/usePerpsTradingUiMode';

import { usePerpTokenUrlSync } from './usePerpTokenUrlSync';

const mockMedia = { gtMd: false };
const mockIsFocused = jest.fn(() => true);
const mockNavigation = { isFocused: mockIsFocused, pushModal: jest.fn() };
const mockSettings = {
  get: jest.fn(async () => ({ mobileTradingMode: 'simple' })),
  ready: jest.fn(),
  set: jest.fn(),
};
const mockUniverse = jest.fn(async () => ({
  universesByDex: [[{ name: 'ETH' }]],
}));
const mockRefreshMeta = jest.fn(async () => undefined);
const mockSwitch = jest.fn<
  Promise<boolean>,
  [{ coin: string; mode: string }]
>();
const mockInstrumentGuard = jest.fn(() => true);
const mockActions = { current: { switchTradeInstrument: mockSwitch } };
let mockCoin = 'BTC';

jest.mock('@react-navigation/native', () => ({
  useIsFocused: () => mockIsFocused(),
  useNavigation: () => mockNavigation,
}));
jest.mock('@onekeyhq/components', () => ({ useMedia: () => mockMedia }));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => mockNavigation,
}));
jest.mock('@onekeyhq/kit/src/hooks/useDebounce', () => ({
  useDebouncedCallback: () => Object.assign(jest.fn(), { cancel: jest.fn() }),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceHyperliquid: {
      getTradingUniverse: () => mockUniverse(),
      refreshTradingMeta: () => mockRefreshMeta(),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid', () => ({
  useHyperliquidActions: () => mockActions,
  useActiveTradeInstrumentAtom: () => [{ coin: mockCoin, mode: 'perp' }],
}));
jest.mock(
  '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/actions',
  () => ({
    capturePerpsInstrumentChangeGuard: () => mockInstrumentGuard,
  }),
);
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  usePerpsCustomSettingsAtom: () => [{ mobileTradingMode: 'simple' }],
  get perpsCustomSettingsAtom() {
    return mockSettings;
  },
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/spot', () => ({
  useSpotActiveAssetCtxAtom: () => [{}],
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isWeb: true },
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    app: { error: { log: jest.fn() } },
    perp: { common: { perpTradingModeSwitch: jest.fn() } },
  },
}));
jest.mock('../hooks/useActiveTradeDisplay', () => ({
  useActiveTradeDisplay: () => ({ displayName: mockCoin }),
}));
jest.mock('../hooks/usePerpsActiveAssetCtxDisplay', () => ({
  usePerpsActiveAssetCtxDisplay: () => ({ assetCtx: undefined }),
}));

async function settle() {
  await act(async () => {
    await jest.runAllTimersAsync();
  });
}
function visit(url: string) {
  globalThis.history.pushState({ id: url }, '', url);
  globalThis.dispatchEvent(new PopStateEvent('popstate'));
}

const originalAddEventListener = globalThis.addEventListener;
beforeAll(() => {
  // The shared Jest setup stubs browser listeners.
  globalThis.addEventListener =
    EventTarget.prototype.addEventListener.bind(globalThis);
});
afterAll(() => {
  globalThis.addEventListener = originalAddEventListener;
});

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  mockCoin = 'BTC';
  mockInstrumentGuard.mockReturnValue(true);
  mockMedia.gtMd = false;
  mockIsFocused.mockReturnValue(true);
  mockUniverse
    .mockReset()
    .mockResolvedValue({ universesByDex: [[{ name: 'ETH' }]] });
  mockRefreshMeta.mockReset().mockResolvedValue(undefined);
  mockSwitch.mockReset().mockResolvedValue(true);
  mockSettings.get.mockResolvedValue({ mobileTradingMode: 'simple' });
  globalThis.history.replaceState(null, '', '/perps');
});
afterEach(() => jest.useRealTimers());

it('opens a token URL in Pro on narrow Web with a saved Easy preference', async () => {
  globalThis.history.replaceState(null, '', '/perps?token=ETH');
  const { result } = renderHook(() => {
    usePerpTokenUrlSync();
    return usePerpsTradingUiMode();
  });
  await settle();
  expect(result.current).toBe('pro');
  expect(mockSwitch).toHaveBeenCalledWith({ coin: 'ETH', mode: 'perp' });
  expect(mockNavigation.pushModal).not.toHaveBeenCalled();
  expect(mockSettings.set).not.toHaveBeenCalled();
});

it('restores the traded market when going back from SOL to the ETH history entry', async () => {
  mockSwitch.mockImplementation(async ({ coin }) => {
    mockCoin = coin;
    return true;
  });
  globalThis.history.replaceState({ id: 'back-eth' }, '', '/perps?token=ETH');
  const hook = renderHook(usePerpTokenUrlSync);
  await settle();
  hook.rerender();
  act(() => visit('/perps?token=SOL'));
  await settle();
  hook.rerender();
  await settle();
  expect(mockCoin).toBe('SOL');
  globalThis.history.back();
  await settle();
  expect(globalThis.location.search).toBe('?token=ETH');
  expect(mockCoin).toBe('ETH');
});

it('keeps a manual SOL selection made while the initial ETH metadata is loading', async () => {
  mockMedia.gtMd = true;
  mockUniverse.mockResolvedValueOnce({ universesByDex: [] });
  let release!: () => void;
  mockRefreshMeta.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        release = () => resolve(undefined);
      }),
  );
  mockSwitch.mockImplementation(async ({ coin }) => {
    mockCoin = coin;
    return true;
  });
  globalThis.history.replaceState(null, '', '/perps?token=ETH');
  const hook = renderHook(usePerpTokenUrlSync);
  await settle();
  await act(async () => {
    await mockSwitch({ coin: 'SOL', mode: 'perp' });
    mockInstrumentGuard.mockReturnValue(false);
    hook.rerender();
  });
  await act(async () => release());
  await settle();
  expect(mockCoin).toBe('SOL');
  expect(globalThis.location.search).toBe('?token=SOL');
});
