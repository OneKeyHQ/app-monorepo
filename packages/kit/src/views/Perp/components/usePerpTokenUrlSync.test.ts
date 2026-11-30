/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { EModalRoutes } from '@onekeyhq/shared/src/routes';
import { EModalPerpRoutes } from '@onekeyhq/shared/src/routes/perp';

import { usePerpTokenUrlSync } from './usePerpTokenUrlSync';

const mockMedia = { gtMd: false };
const mockIsFocused = jest.fn(() => true);
const mockNavigation = { isFocused: mockIsFocused, pushModal: jest.fn() };
const mockSettings = {
  get: jest.fn(async () => ({ mobileTradingMode: 'simple' })),
  ready: jest.fn(),
  set: jest.fn(),
};
const mockSpotUniverse = { name: '@107', baseName: 'HYPE', quoteName: 'USDC' };
const mockUniverse = jest.fn(async () => ({
  universesByDex: [[{ name: 'ETH' }]],
}));
const mockRefreshMeta = jest.fn(async () => undefined);
const mockSpotMeta = jest.fn(async () => ({ universes: [mockSpotUniverse] }));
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
      getSpotMeta: () => mockSpotMeta(),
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

it('opens the cold ETH link once and keeps the list on return or remount', async () => {
  globalThis.history.replaceState({ id: 'perps' }, '', '/perps?token=ETH');
  const hook = renderHook(usePerpTokenUrlSync);
  await settle();
  expect(mockNavigation.pushModal).toHaveBeenCalledWith(
    EModalRoutes.PerpModal,
    {
      screen: EModalPerpRoutes.MobilePerpSimpleMarket,
      params: { coin: 'ETH' },
    },
  );
  mockCoin = 'ETH';
  mockIsFocused.mockReturnValue(false);
  hook.rerender();
  mockIsFocused.mockReturnValue(true);
  hook.rerender();
  await settle();
  hook.unmount();
  renderHook(usePerpTokenUrlSync);
  await settle();
  expect(globalThis.history.state.id).toBe('perps');
  expect(mockSwitch).toHaveBeenCalledTimes(1);
  expect(mockNavigation.pushModal).toHaveBeenCalledTimes(1);
});

it('stays on the list when modal dismissal focuses Perps before history.go restores its browser entry', async () => {
  const url = '/perps?token=ETH';
  globalThis.history.replaceState({ id: 'list' }, '', url);
  const hook = renderHook(usePerpTokenUrlSync);
  await settle();
  expect(mockNavigation.pushModal).toHaveBeenCalledTimes(1);
  mockCoin = 'ETH';
  mockIsFocused.mockReturnValue(false);
  hook.rerender();
  globalThis.history.pushState({ id: 'detail' }, '', url);
  mockIsFocused.mockReturnValue(true);
  hook.rerender();
  await settle();
  globalThis.history.replaceState({ id: 'list' }, '', url);
  act(() => {
    globalThis.dispatchEvent(new PopStateEvent('popstate'));
  });
  await settle();
  expect(mockSwitch).toHaveBeenCalledTimes(1);
  expect(mockNavigation.pushModal).toHaveBeenCalledTimes(1);
});

it('waits for cold trading metadata before switching to the linked contract', async () => {
  let finish!: () => void;
  mockUniverse.mockResolvedValueOnce({ universesByDex: [] });
  mockRefreshMeta.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = () => resolve(undefined);
      }),
  );
  globalThis.history.replaceState(null, '', '/perps?token=ETH');
  renderHook(usePerpTokenUrlSync);
  await settle();
  expect(mockSwitch).not.toHaveBeenCalled();
  await act(async () => finish());
  expect(mockSwitch).toHaveBeenCalledWith({ mode: 'perp', coin: 'ETH' });
  expect(mockNavigation.pushModal).toHaveBeenCalledTimes(1);
});

it.each([
  'restored',
  'still offline',
  'another selection',
  'invalid coin',
  'left page',
])('handles a failed external ETH link when %s', async (scenario) => {
  let hasMetadata = scenario === 'invalid coin';
  mockUniverse.mockImplementation(async () => ({
    universesByDex: hasMetadata
      ? [[{ name: scenario === 'invalid coin' ? 'BTC' : 'ETH' }]]
      : [],
  }));
  mockRefreshMeta.mockRejectedValueOnce(new Error('offline'));
  mockSwitch.mockResolvedValueOnce(false);
  globalThis.history.replaceState(null, '', '/perps?token=ETH');
  const hook = renderHook(usePerpTokenUrlSync);
  await settle();
  expect(mockNavigation.pushModal).not.toHaveBeenCalled();
  if (scenario === 'another selection') {
    mockInstrumentGuard.mockReturnValue(false);
    mockCoin = 'SOL';
  } else if (scenario === 'left page') {
    mockIsFocused.mockReturnValue(false);
  } else if (scenario === 'restored') {
    hasMetadata = true;
  } else if (scenario === 'still offline') {
    mockSwitch.mockResolvedValue(false);
  }
  // Restoration can publish a new active instrument object for the old BTC.
  hook.rerender();
  await settle();
  if (scenario === 'restored' || scenario === 'still offline') {
    expect(globalThis.location.search).toBe('?token=ETH');
  }
  if (scenario === 'another selection') {
    expect(globalThis.location.search).toBe('?token=SOL');
  }
  for (let i = 0; i < 2; i += 1) {
    act(() => {
      globalThis.dispatchEvent(new Event('online'));
    });
    await settle();
  }
  const switchCounts: Record<string, number> = {
    restored: 2,
    'still offline': 3,
  };
  expect(mockSwitch).toHaveBeenCalledTimes(switchCounts[scenario] ?? 1);
  expect(mockNavigation.pushModal).toHaveBeenCalledTimes(
    scenario === 'restored' ? 1 : 0,
  );
});

it.each([false, true])(
  'recovers the same URL after resizing (ends wide: %s)',
  async (endsWide) => {
    let hasMetadata = false;
    mockUniverse.mockImplementation(async () => ({
      universesByDex: hasMetadata ? [[{ name: 'ETH' }]] : [],
    }));
    mockSwitch.mockImplementation(async () => hasMetadata);
    const url = '/perps?token=ETH';
    globalThis.history.replaceState({ id: `resize-${endsWide}` }, '', url);
    const hook = renderHook(usePerpTokenUrlSync);
    await settle();
    mockMedia.gtMd = true;
    hook.rerender();
    await settle();
    mockMedia.gtMd = endsWide;
    hook.rerender();
    await settle();
    expect(mockSwitch).toHaveBeenCalledTimes(1);
    act(() => {
      globalThis.dispatchEvent(new Event('online'));
    });
    await settle();
    // The endpoint is still unavailable on the first browser reconnection.
    expect(mockSwitch).toHaveBeenCalledTimes(2);
    expect(mockNavigation.pushModal).not.toHaveBeenCalled();
    expect(globalThis.location.search).toBe('?token=ETH');
    hasMetadata = true;
    act(() => {
      globalThis.dispatchEvent(new Event('online'));
    });
    await settle();
    expect(mockSwitch).toHaveBeenCalledTimes(3);
    expect(mockSwitch).toHaveBeenLastCalledWith({ coin: 'ETH', mode: 'perp' });
    expect(mockNavigation.pushModal).toHaveBeenCalledTimes(endsWide ? 0 : 1);
  },
);

it('uses the current width when trading preferences finish loading', async () => {
  let finish!: () => void;
  mockSettings.ready.mockImplementationOnce(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  globalThis.history.replaceState(null, '', '/perps?token=ETH');
  const hook = renderHook(usePerpTokenUrlSync);
  await settle();
  mockMedia.gtMd = true;
  hook.rerender();
  await act(async () => finish());
  expect(mockSwitch).toHaveBeenCalledTimes(1);
  expect(mockNavigation.pushModal).not.toHaveBeenCalled();
});

it('cancels the online retry if another selection lands while metadata loads', async () => {
  let finish!: () => void;
  mockUniverse.mockResolvedValue({ universesByDex: [] });
  mockRefreshMeta
    .mockRejectedValueOnce(new Error('offline'))
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = () => resolve(undefined);
        }),
    );
  mockSwitch.mockResolvedValueOnce(false);
  globalThis.history.replaceState(null, '', '/perps?token=ETH');
  renderHook(usePerpTokenUrlSync);
  await settle();
  act(() => {
    globalThis.dispatchEvent(new Event('online'));
  });
  await settle();
  mockInstrumentGuard.mockReturnValue(false);
  await act(async () => finish());
  expect(mockSwitch).toHaveBeenCalledTimes(1);
  expect(mockNavigation.pushModal).not.toHaveBeenCalled();
});

it('does not consume the browser entry when opening its detail throws', async () => {
  mockCoin = 'ETH';
  mockNavigation.pushModal.mockImplementationOnce(() => {
    throw new OneKeyLocalError('dispatch failed');
  });
  globalThis.history.replaceState(
    { id: 'dispatch-error' },
    '',
    '/perps?token=ETH',
  );
  const hook = renderHook(usePerpTokenUrlSync);
  await settle();
  hook.rerender();
  await settle();
  act(() => {
    globalThis.dispatchEvent(new PopStateEvent('popstate'));
  });
  await settle();
  expect(mockNavigation.pushModal).toHaveBeenCalledTimes(2);
});

it('keeps an unqualified entry on the list, ignores its own URL write and handles a later browser link', async () => {
  const hook = renderHook(usePerpTokenUrlSync);
  await settle();
  expect(globalThis.location.search).toBe('?token=BTC');
  hook.unmount();
  renderHook(usePerpTokenUrlSync);
  await settle();
  expect(mockSwitch).not.toHaveBeenCalled();
  expect(mockNavigation.pushModal).not.toHaveBeenCalled();

  act(() => visit('/perps?token=xyz%3ATSLA'));
  await settle();
  expect(mockSwitch).toHaveBeenCalledWith({ coin: 'xyz:TSLA', mode: 'perp' });
  expect(mockNavigation.pushModal).toHaveBeenCalledTimes(1);
  expect(mockNavigation.pushModal.mock.lastCall?.[1].params.coin).toBe(
    'xyz:TSLA',
  );
});

it('accepts a new explicit history entry for the same token after the detail closed', async () => {
  globalThis.history.replaceState({ id: 'first' }, '', '/perps?token=ETH');
  renderHook(usePerpTokenUrlSync);
  await settle();
  act(() => visit('/perps?token=ETH'));
  await settle();
  expect(mockNavigation.pushModal).toHaveBeenCalledTimes(2);
});

it('uses the resolved spot market in Pro', async () => {
  globalThis.history.replaceState(null, '', '/perps?mode=spot&token=HYPE_USDC');
  renderHook(usePerpTokenUrlSync);
  await settle();
  expect(mockSwitch).toHaveBeenCalledWith({
    coin: '@107',
    mode: 'spot',
    spotUniverse: mockSpotUniverse,
  });
  const update = mockSettings.set.mock.calls[0][0] as (settings: {
    mobileTradingMode: string;
  }) => { mobileTradingMode: string };
  expect(update({ mobileTradingMode: 'simple' }).mobileTradingMode).toBe('pro');
  expect(mockNavigation.pushModal).not.toHaveBeenCalled();
});

it.each(['wide', 'pro'])(
  'selects the asset and keeps the %s trading panel',
  async (mode) => {
    mockMedia.gtMd = mode === 'wide';
    if (mode === 'pro')
      mockSettings.get.mockResolvedValue({ mobileTradingMode: 'pro' });
    globalThis.history.replaceState(null, '', '/perps?token=ETH');
    renderHook(usePerpTokenUrlSync);
    await settle();
    expect(mockSwitch).toHaveBeenCalledWith({ coin: 'ETH', mode: 'perp' });
    expect(mockNavigation.pushModal).not.toHaveBeenCalled();
  },
);

it('drops a slow switch after a newer browser link arrives', async () => {
  let finish!: (switched: boolean) => void;
  mockSwitch.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  globalThis.history.replaceState(null, '', '/perps?token=ETH');
  renderHook(usePerpTokenUrlSync);
  await settle();
  act(() => visit('/perps?token=SOL'));
  await settle();
  await act(async () => finish(true));
  expect(mockNavigation.pushModal).toHaveBeenCalledTimes(1);
  expect(mockNavigation.pushModal.mock.lastCall?.[1].params.coin).toBe('SOL');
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
  expect(mockSwitch.mock.calls.map(([{ coin }]) => coin)).toEqual(['SOL']);
});
