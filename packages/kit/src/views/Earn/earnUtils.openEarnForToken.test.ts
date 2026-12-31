import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EModalRoutes, EModalStakingRoutes } from '@onekeyhq/shared/src/routes';
import { EStakeProtocolGroupEnum } from '@onekeyhq/shared/types/staking';
import type { IStakeProtocolListItem } from '@onekeyhq/shared/types/staking';

import { EarnNavigation } from './earnUtils';

import type { IAppNavigation } from '../../hooks/useAppNavigation';

const mockOpenExtensionExpandTab = jest.fn<Promise<void>, [unknown]>();

jest.mock('@onekeyhq/components', () => ({
  rootNavigationRef: { current: null },
  switchTab: jest.fn(),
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
  closeExtensionPopupAfterExpandTabOpen: jest.fn(),
}));

type ISurface =
  | 'iOS'
  | 'Android'
  | 'narrow web'
  | 'wide web'
  | 'desktop'
  | 'expand tab'
  | 'wide side panel'
  | 'narrow side panel'
  | 'popup';

const surfaceFlags = [
  'isNative',
  'isNativeIOS',
  'isNativeAndroid',
  'isDesktop',
  'isExtensionUiPopup',
  'isExtensionUiSidePanel',
  'isExtensionUiExpandTab',
] as const;
const initialFlags = surfaceFlags.map((flag) => platformEnv[flag]);
const initialMatchMedia = globalThis.matchMedia;

function setSurface(surface: ISurface) {
  platformEnv.isNative = surface === 'iOS' || surface === 'Android';
  platformEnv.isNativeIOS = surface === 'iOS';
  platformEnv.isNativeAndroid = surface === 'Android';
  platformEnv.isDesktop = surface === 'desktop';
  platformEnv.isExtensionUiPopup = surface === 'popup';
  platformEnv.isExtensionUiSidePanel = surface.endsWith('side panel');
  platformEnv.isExtensionUiExpandTab = surface === 'expand tab';
  // Below 768px the extension hides its tab bar
  globalThis.matchMedia = ((query: string) => ({
    matches:
      query === '(max-width: 767px)' &&
      (surface === 'narrow side panel' || surface === 'narrow web'),
  })) as unknown as typeof globalThis.matchMedia;
}

function protocol(
  name: string,
  networkId: string,
  group = EStakeProtocolGroupEnum.Available,
) {
  return {
    provider: { name, vault: `${name}-vault`, group, aprWithoutFee: '5' },
    network: { networkId },
  } as unknown as IStakeProtocolListItem;
}

const babylon = protocol(
  'babylon',
  'btc--0',
  EStakeProtocolGroupEnum.WithdrawOnly,
);
const morpho = protocol('morpho', 'evm--8453');
const lido = protocol('lido', 'evm--1');
const logoURI = 'https://token.logo/usdc.png';

const navigation = {
  pushModal: jest.fn(),
  navigate: jest.fn(),
  switchTab: jest.fn(),
} as unknown as IAppNavigation;

function openEarnForToken(
  params: Partial<Parameters<typeof EarnNavigation.openEarnForToken>[1]>,
) {
  return EarnNavigation.openEarnForToken(navigation, {
    symbol: 'USDC',
    logoURI,
    protocolList: [],
    ...params,
  });
}

const panelRoute = (networkId: string, allNetworks?: boolean): unknown =>
  expect.objectContaining({
    screen: EModalStakingRoutes.ManagePosition,
    params: expect.objectContaining({
      networkId,
      symbol: 'USDC',
      provider: '',
      tab: 'deposit',
      tokenImageUri: logoURI,
      earnOffers: expect.objectContaining({ allNetworks }),
    }),
  });

let pushToEarnProtocolDetails: jest.SpyInstance;
let pushToEarnProtocols: jest.SpyInstance;

beforeEach(() => {
  mockOpenExtensionExpandTab.mockResolvedValue(undefined);
  pushToEarnProtocolDetails = jest
    .spyOn(EarnNavigation, 'pushToEarnProtocolDetails')
    .mockResolvedValue(undefined);
  pushToEarnProtocols = jest
    .spyOn(EarnNavigation, 'pushToEarnProtocols')
    .mockReturnValue(undefined);
});

afterEach(() => {
  surfaceFlags.forEach((flag, index) => {
    platformEnv[flag] = initialFlags[index];
  });
  globalThis.matchMedia = initialMatchMedia;
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

describe('EarnNavigation.openEarnForToken', () => {
  it.each<ISurface>(['wide web', 'desktop', 'expand tab', 'wide side panel'])(
    'opens the Earn panel on the first deposit offer on %s',
    async (surface) => {
      setSurface(surface);
      await openEarnForToken({
        protocolList: [babylon, morpho, lido],
        allNetworks: true,
      });

      expect(navigation.pushModal).toHaveBeenCalledWith(
        EModalRoutes.StakingModal,
        panelRoute('evm--8453', true),
      );
      expect(pushToEarnProtocols).not.toHaveBeenCalled();
      expect(pushToEarnProtocolDetails).not.toHaveBeenCalled();
      expect(mockOpenExtensionExpandTab).not.toHaveBeenCalled();
    },
  );

  it.each<ISurface>(['iOS', 'Android', 'narrow web', 'narrow side panel'])(
    'falls back to legacy protocol routes on %s while the phone sheet phase is off',
    async (surface) => {
      setSurface(surface);
      await openEarnForToken({
        protocolList: [babylon, morpho, lido],
        filterNetworkId: 'evm--1',
        allNetworks: true,
      });

      expect(pushToEarnProtocols).toHaveBeenCalledWith(navigation, {
        symbol: 'USDC',
        filterNetworkId: 'evm--1',
        logoURI: encodeURIComponent(logoURI),
      });
      expect(navigation.pushModal).not.toHaveBeenCalled();
      expect(navigation.navigate).not.toHaveBeenCalled();

      pushToEarnProtocols.mockClear();
      await openEarnForToken({
        protocolList: [morpho],
        allNetworks: false,
      });

      expect(pushToEarnProtocolDetails).toHaveBeenCalledWith(navigation, {
        networkId: 'evm--8453',
        symbol: 'USDC',
        provider: 'morpho',
        vault: 'morpho-vault',
        logoURI,
      });
      expect(navigation.pushModal).not.toHaveBeenCalled();
    },
  );

  it('hands the Earn panel to the expand tab from the popup', async () => {
    setSurface('popup');
    await openEarnForToken({
      protocolList: [babylon, morpho],
      allNetworks: true,
      inSheet: true,
    });

    expect(mockOpenExtensionExpandTab).toHaveBeenCalledWith({
      path: '/defi',
      params: expect.objectContaining({
        earnSymbol: 'USDC',
        earnNetworkId: 'evm--8453',
        earnAllNetworks: '1',
        earnLogoURI: logoURI,
      }),
    });
    expect(navigation.pushModal).not.toHaveBeenCalled();
    expect(navigation.navigate).not.toHaveBeenCalled();
  });

  it.each<ISurface>(['iOS', 'Android', 'narrow web', 'narrow side panel'])(
    "pushes the panel in the caller's sheet on %s when useOffersPanel is enabled (P501)",
    async (surface) => {
      setSurface(surface);
      await openEarnForToken({
        protocolList: [lido],
        networkId: 'evm--1',
        allNetworks: false,
        inSheet: true,
        useOffersPanel: true,
      });

      expect(navigation.navigate).toHaveBeenCalledWith(
        EModalRoutes.StakingModal,
        panelRoute('evm--1', false),
      );
      expect(navigation.pushModal).not.toHaveBeenCalled();
    },
  );

  it("opens the panel on the caller's network when it names one", async () => {
    setSurface('wide web');
    await openEarnForToken({
      protocolList: [morpho],
      networkId: 'evm--1',
      allNetworks: false,
    });

    expect(navigation.pushModal).toHaveBeenCalledWith(
      EModalRoutes.StakingModal,
      panelRoute('evm--1', false),
    );
  });

  it.each<ISurface>(['iOS', 'wide web'])(
    "opens the only protocol's page without a deposit offer on %s, so Babylon withdrawals keep working",
    async (surface) => {
      setSurface(surface);
      await openEarnForToken({ protocolList: [babylon], inSheet: true });

      expect(pushToEarnProtocolDetails).toHaveBeenCalledWith(navigation, {
        networkId: 'btc--0',
        symbol: 'USDC',
        provider: 'babylon',
        vault: undefined,
        logoURI,
      });
      expect(navigation.pushModal).not.toHaveBeenCalled();
      expect(navigation.navigate).not.toHaveBeenCalled();
    },
  );

  it('sends the vault of a vault protocol only', async () => {
    setSurface('iOS');
    await openEarnForToken({
      protocolList: [
        protocol('morpho', 'evm--1', EStakeProtocolGroupEnum.WithdrawOnly),
      ],
    });
    expect(pushToEarnProtocolDetails).toHaveBeenLastCalledWith(
      navigation,
      expect.objectContaining({ provider: 'morpho', vault: 'morpho-vault' }),
    );

    await openEarnForToken({
      protocolList: [
        protocol('lido', 'evm--1', EStakeProtocolGroupEnum.WithdrawOnly),
      ],
    });
    expect(pushToEarnProtocolDetails).toHaveBeenLastCalledWith(
      navigation,
      expect.objectContaining({ provider: 'lido', vault: undefined }),
    );
  });

  it('lists several protocols when none takes deposits', async () => {
    setSurface('Android');
    await openEarnForToken({
      protocolList: [
        babylon,
        protocol('lido', 'evm--1', EStakeProtocolGroupEnum.WithdrawOnly),
      ],
      filterNetworkId: 'evm--1',
    });

    expect(pushToEarnProtocols).toHaveBeenCalledWith(navigation, {
      symbol: 'USDC',
      filterNetworkId: 'evm--1',
      logoURI: encodeURIComponent(logoURI),
    });
    expect(navigation.pushModal).not.toHaveBeenCalled();
  });

  it('passes fromPortfolio when opening a single matured redeem-only vault so position detail loads (OK-69503)', async () => {
    setSurface('iOS');
    const maturedPendle = {
      ...protocol('pendle', 'evm--1', EStakeProtocolGroupEnum.WithdrawOnly),
      aprInfo: {
        button: {
          type: 'redeem' as const,
          text: { text: 'Redeemable' },
          disabled: false,
        },
      },
    };
    await openEarnForToken({
      protocolList: [maturedPendle],
    });
    expect(pushToEarnProtocolDetails).toHaveBeenLastCalledWith(
      navigation,
      expect.objectContaining({
        provider: 'pendle',
        vault: 'pendle-vault',
        fromPortfolio: true,
      }),
    );
  });
});
