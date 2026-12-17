import type { IAppNavigation } from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { EStakeProtocolGroupEnum } from '@onekeyhq/shared/types/staking';
import type {
  IRecommendAsset,
  IStakeProtocolListItem,
} from '@onekeyhq/shared/types/staking';

import { findTopCoinsEarnAsset, openTopCoinsEarn } from './useTopCoinsDetail';

const mockPushToEarnOffersDeposit = jest.fn<void, unknown[]>();
const mockPushToEarnProtocolDetails = jest.fn<Promise<void>, unknown[]>();
const mockOpenEarnForToken = jest.fn<Promise<void>, unknown[]>();
const mockGetProtocolList = jest.fn<
  Promise<IStakeProtocolListItem[]>,
  [unknown]
>();
const mockCreateAddressIfNotExists = jest.fn();

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceStaking: {
      getProtocolList: (params: unknown) => mockGetProtocolList(params),
    },
    serviceAccount: {
      createAddressIfNotExists: (...args: unknown[]): unknown =>
        mockCreateAddressIfNotExists(...args),
    },
  },
}));

jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: jest.fn(),
}));

jest.mock('./useMarketDetailDisplayData', () => ({
  useMarketDetailDisplayData: jest.fn(),
}));

jest.mock('@onekeyhq/kit/src/views/Earn/earnUtils', () => ({
  canOpenEarnOffersPanel: () => true,
  EarnNavigation: {
    pushToEarnOffersDeposit: (...args: unknown[]) =>
      mockPushToEarnOffersDeposit(...args),
    pushToEarnProtocolDetails: (...args: unknown[]) =>
      mockPushToEarnProtocolDetails(...args),
    openEarnForToken: (...args: unknown[]) => mockOpenEarnForToken(...args),
  },
}));

describe('findTopCoinsEarnAsset', () => {
  it('uses wrapped ETH recommendations for an ETH detail page', () => {
    const weth = { symbol: 'WETH' } as never;
    expect(findTopCoinsEarnAsset({ assets: [weth], symbol: 'ETH' })).toBe(weth);
  });
});

// Where the press lands (the Earn panel on every platform, or with no deposit
// offer the vault page or the list; the popup's expand tab) is
// EarnNavigation.openEarnForToken's, which the token page's block and Market's
// Earn action share
describe('openTopCoinsEarn', () => {
  const navigation = { pushModal: jest.fn() } as unknown as IAppNavigation;
  const earnAsset = {
    symbol: 'USDC',
    logoURI: 'https://token.logo/usdc.png',
    protocols: [
      { networkId: 'evm--1', provider: 'morpho', vault: '0xvault' },
      { networkId: 'evm--8453', provider: 'aave' },
    ],
  } as unknown as IRecommendAsset;

  function protocol(name: string, networkId: string) {
    return {
      provider: {
        name,
        group: EStakeProtocolGroupEnum.Available,
        aprWithoutFee: '5',
      },
      network: { networkId },
    } as unknown as IStakeProtocolListItem;
  }

  const protocolList = [
    protocol('morpho', 'evm--1'),
    protocol('aave', 'evm--8453'),
  ];

  beforeEach(() => {
    mockPushToEarnOffersDeposit.mockReset();
    mockPushToEarnProtocolDetails.mockReset().mockResolvedValue(undefined);
    mockOpenEarnForToken.mockReset().mockResolvedValue(undefined);
    mockGetProtocolList.mockReset().mockResolvedValue(protocolList);
    mockCreateAddressIfNotExists.mockReset();
  });

  it("opens Earn on the token's protocols on every network", async () => {
    await openTopCoinsEarn({ navigation, earnAsset });

    expect(mockGetProtocolList).toHaveBeenCalledWith({
      symbol: 'USDC',
      networkId: 'evm--1',
      includeWithdrawOnly: true,
    });
    expect(mockOpenEarnForToken).toHaveBeenCalledWith(navigation, {
      symbol: 'USDC',
      logoURI: earnAsset.logoURI,
      protocolList,
      allNetworks: true,
      useOffersPanel: true,
    });
    expect(mockPushToEarnOffersDeposit).not.toHaveBeenCalled();
  });

  it('opens the primary protocol details directly when the offers panel is disabled', async () => {
    await openTopCoinsEarn({
      navigation,
      earnAsset,
      useOffersPanel: false,
    });

    expect(mockPushToEarnProtocolDetails).toHaveBeenCalledWith(navigation, {
      networkId: 'evm--1',
      symbol: 'USDC',
      provider: 'morpho',
      vault: '0xvault',
      logoURI: earnAsset.logoURI,
    });
    expect(mockGetProtocolList).not.toHaveBeenCalled();
    expect(mockOpenEarnForToken).not.toHaveBeenCalled();
    expect(mockPushToEarnOffersDeposit).not.toHaveBeenCalled();
  });

  it('omits vault for non-vault providers when opening protocol details directly', async () => {
    await openTopCoinsEarn({
      navigation,
      earnAsset: {
        ...earnAsset,
        protocols: [
          { networkId: 'evm--8453', provider: 'aave', vault: '0xunused' },
        ],
      } as unknown as IRecommendAsset,
      useOffersPanel: false,
    });

    expect(mockPushToEarnProtocolDetails).toHaveBeenCalledWith(navigation, {
      networkId: 'evm--8453',
      symbol: 'USDC',
      provider: 'aave',
      vault: undefined,
      logoURI: earnAsset.logoURI,
    });
  });

  it("keeps one protocol's network", async () => {
    mockGetProtocolList.mockResolvedValue([protocolList[0]]);
    await openTopCoinsEarn({ navigation, earnAsset });

    expect(mockOpenEarnForToken).toHaveBeenCalledWith(
      navigation,
      expect.objectContaining({ allNetworks: false }),
    );
  });

  // A watch-only account would get the account selector, and a hardware
  // wallet the create-address dialog, on top of the Earn window
  it('creates no address on the way, as the button did before', async () => {
    await openTopCoinsEarn({ navigation, earnAsset });

    expect(mockCreateAddressIfNotExists).not.toHaveBeenCalled();
    expect(mockOpenEarnForToken).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['comes back empty', () => mockGetProtocolList.mockResolvedValue([])],
    [
      'fails',
      () => mockGetProtocolList.mockRejectedValue(new Error('offline')),
    ],
  ])(
    "opens the Earn panel when the protocol list %s, as Earn's home does",
    async (_case, arrange) => {
      arrange();
      await openTopCoinsEarn({ navigation, earnAsset });

      expect(mockPushToEarnOffersDeposit).toHaveBeenCalledWith(navigation, {
        symbol: 'USDC',
        networkId: 'evm--1',
        logoURI: earnAsset.logoURI,
        allNetworks: true,
      });
      expect(mockOpenEarnForToken).not.toHaveBeenCalled();
    },
  );

  it('does nothing for an asset without protocols', async () => {
    await openTopCoinsEarn({
      navigation,
      earnAsset: { ...earnAsset, protocols: [] },
    });

    expect(mockGetProtocolList).not.toHaveBeenCalled();
    expect(mockPushToEarnOffersDeposit).not.toHaveBeenCalled();
    expect(mockOpenEarnForToken).not.toHaveBeenCalled();
  });
});
