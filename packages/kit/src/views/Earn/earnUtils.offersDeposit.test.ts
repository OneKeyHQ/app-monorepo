import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EModalRoutes, EModalStakingRoutes } from '@onekeyhq/shared/src/routes';

import { EarnNavigation } from './earnUtils';

import type { IAppNavigation } from '../../hooks/useAppNavigation';

type IOffersParams = Parameters<
  typeof EarnNavigation.pushToEarnOffersDeposit
>[1];

const mockPushModal = jest.fn();
const mockNavigate = jest.fn();
const navigation = {
  pushModal: mockPushModal,
  navigate: mockNavigate,
} as unknown as IAppNavigation;
const mockOpenExtensionExpandTab = jest.fn<Promise<void>, [unknown]>();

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
  closeExtensionPopupAfterExpandTabOpen: jest.fn(),
}));

// The size the deposit window opens at: wide holds the offers beside the form
function openOffers(params: Partial<IOffersParams> = {}) {
  EarnNavigation.pushToEarnOffersDeposit(navigation, {
    symbol: 'USDC',
    networkId: 'evm--1',
    ...params,
  });
  const [modal, route] = mockPushModal.mock.lastCall as [
    EModalRoutes,
    {
      screen: EModalStakingRoutes;
      params: { earnOffers: { wide?: boolean } };
    },
  ];
  expect(modal).toBe(EModalRoutes.StakingModal);
  expect(route.screen).toBe(EModalStakingRoutes.ManagePosition);
  return route.params.earnOffers.wide;
}

describe('EarnNavigation.pushToEarnOffersDeposit', () => {
  const wasNative = platformEnv.isNative;
  const wasPopup = platformEnv.isExtensionUiPopup;
  const wasSidePanel = platformEnv.isExtensionUiSidePanel;
  const wasExpandTab = platformEnv.isExtensionUiExpandTab;

  afterEach(() => {
    platformEnv.isNative = wasNative;
    platformEnv.isExtensionUiPopup = wasPopup;
    platformEnv.isExtensionUiSidePanel = wasSidePanel;
    platformEnv.isExtensionUiExpandTab = wasExpandTab;
    mockPushModal.mockClear();
    mockNavigate.mockClear();
    mockOpenExtensionExpandTab.mockReset();
  });

  // P501: the token page's sheet holds every modal flow, so the panel's is
  // pushed on the token page's and closing it goes back there
  it.each([
    ['native', true],
    ['a narrow web window or side panel', false],
  ])("pushes the panel in the caller's sheet on %s", (_surface, isNative) => {
    platformEnv.isNative = isNative;
    platformEnv.isExtensionUiPopup = false;
    EarnNavigation.pushToEarnOffersDeposit(navigation, {
      symbol: 'USDC',
      networkId: 'evm--1',
      logoURI: 'https://token.logo/usdc.png',
      inSheet: true,
    });

    expect(mockPushModal).not.toHaveBeenCalled();
    expect(mockNavigate).toHaveBeenCalledWith(EModalRoutes.StakingModal, {
      screen: EModalStakingRoutes.ManagePosition,
      params: expect.objectContaining({
        networkId: 'evm--1',
        symbol: 'USDC',
        tab: 'deposit',
        tokenImageUri: 'https://token.logo/usdc.png',
      }),
    });
  });

  it('still hands the panel to the expand tab from the popup', () => {
    platformEnv.isNative = false;
    platformEnv.isExtensionUiPopup = true;
    mockOpenExtensionExpandTab.mockResolvedValue(undefined);
    EarnNavigation.pushToEarnOffersDeposit(navigation, {
      symbol: 'USDC',
      networkId: 'evm--1',
      inSheet: true,
    });

    expect(mockNavigate).not.toHaveBeenCalled();
    expect(mockPushModal).not.toHaveBeenCalled();
    expect(mockOpenExtensionExpandTab).toHaveBeenCalledTimes(1);
  });

  // VAULT-07: the window opens on the same offer there, with the campaign
  // link's attribution; the popup's own page under it and its refresh stay
  // behind
  it('hands the window to the expand tab from the extension popup, on its offer', () => {
    platformEnv.isNative = false;
    platformEnv.isExtensionUiPopup = true;
    mockOpenExtensionExpandTab.mockResolvedValue(undefined);
    EarnNavigation.pushToEarnOffersDeposit(navigation, {
      symbol: 'USDC',
      networkId: 'evm--1',
      logoURI: 'https://token.logo/usdc.png',
      allNetworks: true,
      offerKey: 'aave',
      utm: { utmSource: 'unitas', utmMedium: 'banner' },
      fromVaultPage: true,
      onSuccess: jest.fn(),
    });

    expect(mockPushModal).not.toHaveBeenCalled();
    expect(mockOpenExtensionExpandTab).toHaveBeenCalledWith({
      path: '/defi',
      params: {
        earnSymbol: 'USDC',
        earnNetworkId: 'evm--1',
        earnAllNetworks: '1',
        earnLogoURI: 'https://token.logo/usdc.png',
        earnOfferKey: 'aave',
        earnUtmSource: 'unitas',
        earnUtmMedium: 'banner',
        openAt: expect.any(String),
      },
    });
  });

  // VAULT-07: the vault page's campaign link rides into the panel's
  // deposits, as it does into the vault's own form
  it("carries a campaign link's utm into the panel", () => {
    platformEnv.isNative = false;
    platformEnv.isExtensionUiPopup = false;
    EarnNavigation.pushToEarnOffersDeposit(navigation, {
      symbol: 'USDC',
      networkId: 'evm--1',
      offerKey: 'aave',
      fromVaultPage: true,
      utm: { utmSource: 'unitas' },
    });

    const [, route] = mockPushModal.mock.lastCall as [
      EModalRoutes,
      {
        params: {
          utm?: unknown;
          earnOffers: { offerKey?: string; fromVaultPage?: boolean };
        };
      },
    ];
    expect(route.params.utm).toEqual({ utmSource: 'unitas' });
    expect(route.params.earnOffers).toEqual(
      expect.objectContaining({ offerKey: 'aave', fromVaultPage: true }),
    );
  });

  it.each([
    ['side panel', 'isExtensionUiSidePanel'],
    ['expand tab', 'isExtensionUiExpandTab'],
  ] as const)('opens the window in place in the %s', (_surface, flag) => {
    platformEnv.isNative = false;
    platformEnv.isExtensionUiPopup = false;
    platformEnv[flag] = true;
    expect(openOffers()).toBe(true);
    expect(mockOpenExtensionExpandTab).not.toHaveBeenCalled();
  });

  it('opens the wide Earn window wherever the desktop design runs, whatever the offer count', () => {
    platformEnv.isNative = false;
    expect(openOffers()).toBe(true);
    expect(openOffers({ wide: false })).toBe(true);
    // One offer alone keeps the size its caller asks for
    expect(openOffers({ offerOnly: true })).toBeUndefined();
    expect(openOffers({ offerOnly: true, wide: true })).toBe(true);
  });

  it('keeps the size the caller asks for on native', () => {
    platformEnv.isNative = true;
    expect(openOffers()).toBeUndefined();
    expect(openOffers({ wide: true })).toBe(true);
    expect(openOffers({ wide: false })).toBe(false);
  });

  // VAULT-07 step 2: the caller's page refreshes once a deposit goes out, as
  // after a position modal's own
  it("hands the caller's success callback to the window", () => {
    platformEnv.isNative = true;
    platformEnv.isExtensionUiPopup = false;
    const onSuccess = jest.fn();
    EarnNavigation.pushToEarnOffersDeposit(navigation, {
      symbol: 'USDC',
      networkId: 'evm--1',
      offerKey: 'evm--1-morpho-0xvault',
      offerOnly: true,
      onSuccess,
    });
    const [, route] = mockPushModal.mock.lastCall as [
      EModalRoutes,
      { params: { onStakeWithdrawSuccess?: () => void } },
    ];
    expect(route.params.onStakeWithdrawSuccess).toBe(onSuccess);
  });

  it('passes the selected catalog route through to the deposit window', () => {
    platformEnv.isExtensionUiPopup = false;
    const depositRoute = JSON.stringify([
      'protocol',
      'evm--1',
      'usdc',
      'morpho',
      '0xabcd',
    ]);
    openOffers({ assetId: 'usdc', offerKey: 'offer-1', depositRoute });
    expect(mockPushModal.mock.lastCall?.[1]).toMatchObject({
      params: {
        earnOffers: {
          offerKey: 'offer-1',
          depositRoute,
          assetPick: { assetId: 'usdc' },
        },
      },
    });
  });

  // VAULT-ORIGIN: the window knows its offer's vault page opened it, so
  // Details on that offer goes back there
  it('tells the window a vault page opened it on its offer', () => {
    platformEnv.isNative = true;
    platformEnv.isExtensionUiPopup = false;
    EarnNavigation.pushToEarnOffersDeposit(navigation, {
      symbol: 'USDC',
      networkId: 'evm--1',
      offerKey: 'evm--1-Morpho-0xvault',
      fromVaultPage: true,
    });
    const [, route] = mockPushModal.mock.lastCall as [
      EModalRoutes,
      {
        params: { earnOffers: { offerKey?: string; fromVaultPage?: boolean } };
      },
    ];
    expect(route.params.earnOffers).toEqual(
      expect.objectContaining({
        offerKey: 'evm--1-Morpho-0xvault',
        fromVaultPage: true,
      }),
    );
  });
});
