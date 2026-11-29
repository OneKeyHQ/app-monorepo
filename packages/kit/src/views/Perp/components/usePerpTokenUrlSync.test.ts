/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';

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
    capturePerpsInstrumentChangeGuard: () => () => true,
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
  mockMedia.gtMd = false;
  mockIsFocused.mockReturnValue(true);
  mockSwitch.mockResolvedValue(true);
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

it('leaves the list visible when cold metadata and the requested switch both fail', async () => {
  mockUniverse.mockResolvedValueOnce({ universesByDex: [] });
  mockRefreshMeta.mockRejectedValueOnce(new Error('offline'));
  mockSwitch.mockResolvedValueOnce(false);
  globalThis.history.replaceState(null, '', '/perps?token=ETH');
  renderHook(usePerpTokenUrlSync);
  await settle();
  expect(mockSwitch).toHaveBeenCalledWith({ mode: 'perp', coin: 'ETH' });
  expect(mockNavigation.pushModal).not.toHaveBeenCalled();
  expect(mockSettings.set).not.toHaveBeenCalled();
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
