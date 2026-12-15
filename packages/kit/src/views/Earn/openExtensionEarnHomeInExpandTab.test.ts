import platformEnv from '@onekeyhq/shared/src/platformEnv';

import {
  getEarnExpandTabRoute,
  openExtensionEarnHomeInExpandTab,
  openExtensionEarnInExpandTab,
  shouldHandEarnPagesToExpandTab,
  shouldHandEarnWindowsToExpandTab,
} from './openExtensionEarnHomeInExpandTab';

const mockOpenExtensionExpandTab = jest.fn<Promise<void>, [unknown]>();
const mockClosePopup = jest.fn();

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
  // Below 768px the extension hides its tab bar
  globalThis.matchMedia = ((query: string) => ({
    matches: query === '(max-width: 767px)' && surface === 'narrow side panel',
  })) as unknown as typeof globalThis.matchMedia;
}

afterEach(() => {
  surfaceFlags.forEach((flag, index) => {
    platformEnv[flag] = initialFlags[index];
  });
  globalThis.matchMedia = initialMatchMedia;
  mockOpenExtensionExpandTab.mockReset();
  mockClosePopup.mockReset();
  jest.restoreAllMocks();
});

describe('extension Earn handoff', () => {
  it.each<[ISurface, boolean, boolean]>([
    ['popup', true, true],
    ['narrow side panel', true, false],
    ['wide side panel', false, false],
    ['expand tab', false, false],
    ['web', false, false],
    ['desktop', false, false],
    ['native', false, false],
  ])(
    'in the %s hands pages: %s, windows: %s',
    (surface, handsPages, handsWindows) => {
      setSurface(surface);
      expect(shouldHandEarnPagesToExpandTab()).toBe(handsPages);
      expect(shouldHandEarnWindowsToExpandTab()).toBe(handsWindows);
    },
  );

  it('treats a side panel it cannot measure as narrow', () => {
    setSurface('wide side panel');
    globalThis.matchMedia =
      undefined as unknown as typeof globalThis.matchMedia;
    expect(shouldHandEarnPagesToExpandTab()).toBe(true);
  });

  it('opens the home with its request and a unique time', () => {
    expect(getEarnExpandTabRoute({ kind: 'home' }, 1)).toEqual({
      path: '/defi',
      params: { openAt: '1' },
    });
    expect(
      getEarnExpandTabRoute(
        { kind: 'home', mode: 'borrow', tab: 'portfolio', openSymbol: 'USDC' },
        2,
      ),
    ).toEqual({
      path: '/defi',
      params: {
        mode: 'borrow',
        tab: 'portfolio',
        openSymbol: 'USDC',
        openAt: '2',
      },
    });
  });

  it("asks the home for a kind's list and My portfolio's protocols", () => {
    expect(
      getEarnExpandTabRoute({ kind: 'home', openCategory: 'stable' }, 9),
    ).toEqual({
      path: '/defi',
      params: { openCategory: 'stable', openAt: '9' },
    });
    expect(
      getEarnExpandTabRoute(
        { kind: 'home', tab: 'portfolio', focusProtocols: ['morpho', 'aave'] },
        10,
      ).params,
    ).toEqual({
      tab: 'portfolio',
      focusProtocols: 'morpho,aave',
      openAt: '10',
    });
    // No protocol, no param
    expect(
      getEarnExpandTabRoute(
        { kind: 'home', tab: 'portfolio', focusProtocols: [] },
        11,
      ).params,
    ).toEqual({ tab: 'portfolio', openAt: '11' });
  });

  it("opens a token's Earn window over the home", () => {
    expect(
      getEarnExpandTabRoute(
        {
          kind: 'offers',
          symbol: 'USDC',
          networkId: 'evm--8453',
          logoURI: 'https://token.logo/usdc.png',
          allNetworks: true,
        },
        3,
      ),
    ).toEqual({
      path: '/defi',
      params: {
        earnSymbol: 'USDC',
        earnNetworkId: 'evm--8453',
        earnAllNetworks: '1',
        earnLogoURI: 'https://token.logo/usdc.png',
        openAt: '3',
      },
    });
    expect(
      getEarnExpandTabRoute(
        {
          kind: 'offers',
          symbol: 'USDC',
          networkId: 'evm--1',
          allNetworks: false,
        },
        4,
      ).params,
    ).toEqual({ earnSymbol: 'USDC', earnNetworkId: 'evm--1', openAt: '4' });
  });

  // VAULT-07: a vault page's Deposit in the popup opens the window on that
  // vault in the expand tab, with the campaign link's attribution
  it('opens the window on the offer it was asked for', () => {
    expect(
      getEarnExpandTabRoute(
        {
          kind: 'offers',
          symbol: 'USDC',
          networkId: 'evm--1',
          offerKey: 'morpho-steakhouse',
          utm: { utmSource: 'unitas', utmCampaign: 'spring' },
        },
        5,
      ).params,
    ).toEqual({
      earnSymbol: 'USDC',
      earnNetworkId: 'evm--1',
      earnOfferKey: 'morpho-steakhouse',
      earnUtmSource: 'unitas',
      earnUtmCampaign: 'spring',
      openAt: '5',
    });
  });

  // The guide's window keeps its step cards in the expand tab (GUIDE-01)
  it("carries the guide's flag with the window", () => {
    expect(
      getEarnExpandTabRoute(
        { kind: 'offers', symbol: 'USDC', networkId: 'evm--8453', guide: true },
        6,
      ).params,
    ).toEqual({
      earnSymbol: 'USDC',
      earnNetworkId: 'evm--8453',
      earnGuide: '1',
      openAt: '6',
    });
  });

  it('opens a vault page by its share path', () => {
    expect(
      getEarnExpandTabRoute(
        {
          kind: 'vault',
          networkId: 'evm--1',
          symbol: 'PT-sUSDe-29MAY2025',
          provider: 'Pendle',
          vault: '0xvault',
        },
        5,
      ),
    ).toEqual({
      path: '/earn/ethereum/PT-sUSDe-29MAY2025/pendle',
      params: { vault: '0xvault', openAt: '5' },
    });
    // A network without a share name keeps its id
    expect(
      getEarnExpandTabRoute(
        {
          kind: 'vault',
          networkId: 'evm--424242',
          symbol: 'BTC',
          provider: 'babylon',
        },
        6,
      ),
    ).toEqual({
      path: '/earn/evm--424242/BTC/babylon',
      params: { openAt: '6' },
    });
  });

  it('opens a lending reserve page by its share path', () => {
    expect(
      getEarnExpandTabRoute(
        {
          kind: 'reserve',
          networkId: 'evm--1',
          symbol: 'USDC',
          provider: 'Aave',
          marketAddress: '0xmarket',
          reserveAddress: '0xreserve',
          logoURI: 'https://token.logo/usdc.png',
        },
        7,
      ),
    ).toEqual({
      path: '/borrow/evm--1/USDC/aave',
      params: {
        marketAddress: '0xmarket',
        reserveAddress: '0xreserve',
        logoURI: 'https://token.logo/usdc.png',
        openAt: '7',
      },
    });
  });

  it('opens the expand tab, then closes the popup', async () => {
    mockOpenExtensionExpandTab.mockResolvedValue(undefined);
    jest.spyOn(Date, 'now').mockReturnValue(8);

    await openExtensionEarnInExpandTab({
      kind: 'vault',
      networkId: 'evm--1',
      symbol: 'USDC',
      provider: 'morpho',
    });
    expect(mockOpenExtensionExpandTab).toHaveBeenCalledWith({
      path: '/earn/ethereum/USDC/morpho',
      params: { openAt: '8' },
    });
    expect(mockClosePopup).toHaveBeenCalledTimes(1);

    await openExtensionEarnHomeInExpandTab();
    expect(mockOpenExtensionExpandTab).toHaveBeenLastCalledWith({
      path: '/defi',
      params: { openAt: '9' },
    });

    await openExtensionEarnHomeInExpandTab();
    expect(mockOpenExtensionExpandTab).toHaveBeenLastCalledWith({
      path: '/defi',
      params: { openAt: '10' },
    });
  });
});

it('carries only the USDC preference from USD.AI to the expansion tab', () => {
  const details = {
    symbol: 'USDai',
    networkId: 'evm--42161',
    provider: 'usdai',
    payUsdc: true,
  } as const;
  expect(
    getEarnExpandTabRoute({ ...details, kind: 'vault' }, 10).params,
  ).toMatchObject({ earnPayUsdc: '1' });
  expect(
    getEarnExpandTabRoute({ ...details, kind: 'offers' }, 10).params,
  ).toMatchObject({ earnPayUsdc: '1' });
});
