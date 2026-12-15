/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IMarketTokenDetail } from '@onekeyhq/shared/types/market';
import { EStakeProtocolGroupEnum } from '@onekeyhq/shared/types/staking';
import type { IStakeProtocolListItem } from '@onekeyhq/shared/types/staking';

import { useMarketTradeActions } from './tradeHook';

const mockNavigation = { pushModal: jest.fn() };
const mockGetProtocolList = jest.fn<
  Promise<IStakeProtocolListItem[]>,
  [unknown]
>();
const mockOpenEarnForToken = jest.fn<Promise<void>, unknown[]>();
let mockGtMd = true;
let mockEarnPhoneSheet = false;

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceAccount: {
      createAddressIfNotExists: async () => ({ id: 'account-1' }),
    },
    serviceStaking: {
      getProtocolList: (params: unknown) => mockGetProtocolList(params),
    },
  },
}));
jest.mock('../../../hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => mockNavigation,
}));
jest.mock('../../../states/jotai/contexts/accountSelector', () => {
  const activeAccount = {
    wallet: { id: 'wallet-1' },
    account: { id: 'account-1' },
  };
  return { useActiveAccount: () => ({ activeAccount }) };
});
jest.mock('../../Earn/earnUtils', () => {
  const { isEarnOffersPanelEligible, useCanOpenEarnOffersPanel } =
    jest.requireActual<typeof import('../../Earn/earnUtils')>(
      '../../Earn/earnUtils',
    );
  return {
    isEarnOffersPanelEligible,
    useCanOpenEarnOffersPanel,
    EarnNavigation: {
      openEarnForToken: (...args: unknown[]) => mockOpenEarnForToken(...args),
    },
  };
});
jest.mock('../../Earn/hooks/useEarnLayout', () => ({
  useIsEarnDesktopDesign: () => !platformEnv.isNative && mockGtMd,
}));
jest.mock('../../Earn/earnPhoneRollout', () => ({
  useIsEarnPhoneSheet: () => mockEarnPhoneSheet,
}));
jest.mock('../../FiatCrypto/utils/openFiatCryptoOrHeadless', () => ({}));
jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({}));
jest.mock('../utils/legacyMarketNetwork', () => {
  const network = {
    onekeyNetworkId: 'evm--1',
    isNative: false,
    tokenAddress: '0xusdc',
  };
  return { getLegacyMarketPrimaryNetwork: () => network };
});

const token = {
  symbol: 'usdc',
  name: 'USD Coin',
  image: 'https://token.logo/usdc.png',
} as IMarketTokenDetail;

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

const withdrawOnly = protocol(
  'morpho',
  'evm--1',
  EStakeProtocolGroupEnum.WithdrawOnly,
);
const depositOffer = protocol('aave', 'evm--8453');

async function pressEarn() {
  const { result } = renderHook(() => useMarketTradeActions(token));
  await act(async () => {
    await result.current.onStaking();
  });
}

const initialIsNative = platformEnv.isNative;

beforeEach(() => {
  mockGtMd = true;
  mockEarnPhoneSheet = false;
  mockGetProtocolList.mockReset();
  mockOpenEarnForToken.mockReset();
});

afterEach(() => {
  platformEnv.isNative = initialIsNative;
});

// Where the press lands (the Earn panel, or with no deposit offer the vault
// page or the list; the popup's expand tab) is EarnNavigation.openEarnForToken's,
// tested beside it on every platform
describe('Market Earn entry', () => {
  it.each([
    ['a phone', true, false, false],
    ['a narrow web window', false, false, false],
    ['wide web, desktop and the extension', false, true, true],
  ])(
    "opens Earn with every network's protocols on %s",
    async (_platform, isNative, gtMd, useOffersPanel) => {
      platformEnv.isNative = isNative;
      mockGtMd = gtMd;
      mockGetProtocolList.mockResolvedValue([withdrawOnly, depositOffer]);
      await pressEarn();

      expect(mockGetProtocolList).toHaveBeenCalledWith(
        expect.objectContaining({ symbol: 'USDC', networkId: 'evm--1' }),
      );
      expect(mockOpenEarnForToken).toHaveBeenCalledWith(mockNavigation, {
        symbol: 'USDC',
        logoURI: token.image,
        protocolList: [withdrawOnly, depositOffer],
        allNetworks: true,
        useOffersPanel,
      });
    },
  );

  it('opens Earn on the one protocol without listing the networks', async () => {
    mockGetProtocolList.mockResolvedValue([depositOffer]);
    await pressEarn();

    expect(mockOpenEarnForToken).toHaveBeenCalledWith(
      mockNavigation,
      expect.objectContaining({
        protocolList: [depositOffer],
        allNetworks: false,
      }),
    );
  });
});
