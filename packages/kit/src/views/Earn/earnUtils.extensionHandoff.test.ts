import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { ETabEarnRoutes, ETabRoutes } from '@onekeyhq/shared/src/routes';

import { EarnNavigation, safePushToEarnRoute } from './earnUtils';

import type { IAppNavigation } from '../../hooks/useAppNavigation';

const mockOpenExtensionExpandTab = jest.fn<Promise<void>, [unknown]>();
const mockClosePopup = jest.fn();
const mockSwitchTab = jest.fn();

jest.mock('@onekeyhq/components', () => ({
  rootNavigationRef: { current: null },
  switchTab: (...args: unknown[]): unknown => mockSwitchTab(...args),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceApp: {
      openExtensionExpandTab: (routeInfo: unknown) =>
        mockOpenExtensionExpandTab(routeInfo),
    },
  },
}));
jest.mock('@onekeyhq/shared/src/utils/extUtils', () => ({
  ...jest.requireActual<typeof import('@onekeyhq/shared/src/utils/extUtils')>(
    '@onekeyhq/shared/src/utils/extUtils',
  ),
  closeExtensionPopupAfterExpandTabOpen: (): unknown => mockClosePopup(),
}));

type ISurface =
  | 'popup'
  | 'narrow side panel'
  | 'wide side panel'
  | 'expand tab'
  | 'web'
  | 'desktop'
  | 'native';

const surfaceFlags = [
  'isExtensionUiPopup',
  'isExtensionUiSidePanel',
  'isExtensionUiExpandTab',
  'isNative',
] as const;
const initialFlags = surfaceFlags.map((flag) => platformEnv[flag]);
const initialMatchMedia = globalThis.matchMedia;

function setSurface(surface: ISurface) {
  platformEnv.isExtensionUiPopup = surface === 'popup';
  platformEnv.isExtensionUiSidePanel = surface.endsWith('side panel');
  platformEnv.isExtensionUiExpandTab = surface === 'expand tab';
  platformEnv.isNative = surface === 'native';
  globalThis.matchMedia = ((query: string) => ({
    matches: query === '(max-width: 767px)' && surface === 'narrow side panel',
  })) as unknown as typeof globalThis.matchMedia;
}

const navigation = {
  switchTab: jest.fn(),
  navigate: jest.fn(),
  pushModal: jest.fn(),
  popToMainRoute: jest.fn(async () => undefined),
  popToTop: jest.fn(),
} as unknown as IAppNavigation;

function lastExpandTabRoute() {
  return mockOpenExtensionExpandTab.mock.lastCall?.[0] as {
    path: string;
    params: Record<string, string>;
  };
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(1_733_456_789_000);
  mockOpenExtensionExpandTab.mockResolvedValue(undefined);
});

afterEach(() => {
  jest.useRealTimers();
  jest.clearAllMocks();
  surfaceFlags.forEach((flag, index) => {
    platformEnv[flag] = initialFlags[index];
  });
  globalThis.matchMedia = initialMatchMedia;
});

describe('Earn pages where the extension shows no tab bar', () => {
  it.each<ISurface>(['popup', 'narrow side panel'])(
    'open in the expand tab from the %s',
    async (surface) => {
      setSurface(surface);

      await safePushToEarnRoute(navigation, ETabEarnRoutes.EarnHome);
      expect(lastExpandTabRoute()).toEqual({
        path: '/defi',
        params: { openAt: '1733456789000' },
      });
      expect(mockClosePopup).toHaveBeenCalledTimes(1);
      expect(navigation.switchTab).not.toHaveBeenCalled();
      expect(mockSwitchTab).not.toHaveBeenCalled();
    },
  );

  it('maps each page to what the expand tab opens', async () => {
    setSurface('popup');

    await safePushToEarnRoute(navigation, ETabEarnRoutes.EarnPositions, {
      focusMarket: 'aave:evm--1:0xmarket',
      focusAt: 1,
    });
    expect(lastExpandTabRoute().params).toEqual({
      tab: 'portfolio',
      openAt: '1733456789000',
    });

    EarnNavigation.pushToEarnPositions(navigation, {
      focusProtocols: ['morpho'],
    });
    await Promise.resolve();
    expect(lastExpandTabRoute().params).toEqual({
      tab: 'portfolio',
      focusProtocols: 'morpho',
      openAt: '1733456789000',
    });

    await EarnNavigation.pushToEarnProtocolDetails(navigation, {
      networkId: 'evm--1',
      symbol: 'BTC',
      provider: 'Babylon',
      vault: '0xvault',
      logoURI: 'https://token.logo/btc.png',
    });
    expect(lastExpandTabRoute()).toEqual({
      path: '/earn/ethereum/BTC/babylon',
      params: { vault: '0xvault', openAt: '1733456789000' },
    });

    EarnNavigation.pushToEarnProtocolDetailsShare(navigation, {
      network: 'base',
      symbol: 'USDC',
      provider: 'morpho',
    });
    await Promise.resolve();
    expect(lastExpandTabRoute().path).toBe('/earn/base/USDC/morpho');

    EarnNavigation.pushToEarnProtocols(navigation, {
      symbol: 'USDC',
      filterNetworkId: 'evm--1',
    });
    await Promise.resolve();
    expect(lastExpandTabRoute()).toEqual({
      path: '/defi',
      params: { openSymbol: 'USDC', openAt: '1733456789000' },
    });

    await safePushToEarnRoute(navigation, ETabEarnRoutes.BorrowReserveDetails, {
      networkId: 'evm--1',
      provider: 'aave',
      marketAddress: '0xmarket',
      reserveAddress: '0xreserve',
      symbol: 'USDC',
      tab: 'borrow',
    });
    expect(lastExpandTabRoute()).toEqual({
      path: '/borrow/evm--1/USDC/aave',
      params: {
        marketAddress: '0xmarket',
        reserveAddress: '0xreserve',
        openAt: '1733456789000',
      },
    });

    EarnNavigation.pushToEarnLoans(navigation);
    await Promise.resolve();
    expect(lastExpandTabRoute().params).toEqual({
      mode: 'borrow',
      openAt: '1733456789000',
    });

    EarnNavigation.pushToEarnTokens(navigation);
    await Promise.resolve();
    expect(lastExpandTabRoute().params).toEqual({ openAt: '1733456789000' });
    expect(navigation.switchTab).not.toHaveBeenCalled();
  });

  it("opens the home's request in the expand tab from a window's way back", async () => {
    setSurface('narrow side panel');

    await EarnNavigation.popToEarnHome(navigation, { tab: 'portfolio' });
    expect(lastExpandTabRoute()).toEqual({
      path: '/defi',
      params: { tab: 'portfolio', openAt: '1733456789000' },
    });

    await EarnNavigation.popToEarnHome(navigation, {
      mode: 'borrow',
      openSymbol: 'USDC',
    });
    expect(lastExpandTabRoute().params).toEqual({
      mode: 'borrow',
      openSymbol: 'USDC',
      openAt: '1733456789000',
    });

    // A deposit's done view, and the Earn window's Compare all
    await EarnNavigation.popToEarnHome(navigation, {
      tab: 'portfolio',
      focusProtocols: ['morpho'],
    });
    expect(lastExpandTabRoute().params).toEqual({
      tab: 'portfolio',
      focusProtocols: 'morpho',
      openAt: '1733456789000',
    });
    await EarnNavigation.popToEarnHome(navigation, { openCategory: 'eth' });
    expect(lastExpandTabRoute().params).toEqual({
      openCategory: 'eth',
      openAt: '1733456789000',
    });
    expect(mockSwitchTab).not.toHaveBeenCalled();
  });

  it("asks the home in place for a kind's list and My portfolio's protocols", async () => {
    setSurface('web');
    const earnHomeParams = () =>
      (
        (navigation.navigate as jest.Mock).mock.lastCall as [
          string,
          { params: { params: unknown } },
        ]
      )[1].params.params;

    const comparing = EarnNavigation.popToEarnHome(navigation, {
      openCategory: 'stable',
    });
    await jest.runAllTimersAsync();
    await comparing;
    expect(earnHomeParams()).toEqual({
      mode: 'earn',
      tab: 'assets',
      openCategory: 'stable',
      openAt: 1_733_456_789_000,
    });

    const viewing = EarnNavigation.popToEarnHome(navigation, {
      tab: 'portfolio',
      focusProtocols: ['morpho'],
    });
    await jest.runAllTimersAsync();
    await viewing;
    expect(earnHomeParams()).toEqual({
      mode: 'earn',
      tab: 'portfolio',
      focusProtocols: ['morpho'],
    });
    expect(mockOpenExtensionExpandTab).not.toHaveBeenCalled();
  });

  it.each<ISurface>(['wide side panel', 'expand tab', 'web', 'desktop'])(
    'stay in place in the %s',
    async (surface) => {
      setSurface(surface);

      const pushing = safePushToEarnRoute(navigation, ETabEarnRoutes.EarnHome);
      await jest.runAllTimersAsync();
      await pushing;
      expect(navigation.switchTab).toHaveBeenCalledWith(ETabRoutes.Earn);

      const popping = EarnNavigation.popToEarnHome(navigation, {
        tab: 'portfolio',
      });
      await jest.runAllTimersAsync();
      await popping;
      expect(mockSwitchTab).toHaveBeenCalledWith(ETabRoutes.Earn);
      expect(mockOpenExtensionExpandTab).not.toHaveBeenCalled();
    },
  );

  it('stay in place on native', async () => {
    setSurface('native');

    await safePushToEarnRoute(navigation, ETabEarnRoutes.EarnHome);
    expect(navigation.switchTab).toHaveBeenCalledWith(ETabRoutes.Discovery);
    expect(mockOpenExtensionExpandTab).not.toHaveBeenCalled();
  });
});
