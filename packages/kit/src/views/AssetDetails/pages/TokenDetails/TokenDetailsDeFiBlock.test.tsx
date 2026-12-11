/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EStakeProtocolGroupEnum } from '@onekeyhq/shared/types/staking';
import type { IStakeProtocolListItem } from '@onekeyhq/shared/types/staking';

import { TokenDetailsDeFiBlock } from './TokenDetailsDeFiBlock';

type IMockEarnResult = {
  symbolInfo: { symbol: string };
  maxApr: number;
  protocolList: IStakeProtocolListItem[];
  blockData: null;
};

let mockGtMd = false;
let mockEarnPhoneSheet = false;
let mockHideValue = false;
let mockEarnResult: IMockEarnResult | undefined;
// The block's loader, as the last render handed it to usePromiseResult
let mockLoadEarnResult: (() => Promise<unknown>) | undefined;
const mockNavigation = { push: jest.fn() };
const mockOpenEarnForToken = jest.fn<Promise<void>, unknown[]>();
const mockGetProtocolList = jest.fn<Promise<IStakeProtocolListItem[]>, []>();
const mockActionEarn = jest.fn();

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }, values?: Record<string, string>) =>
      values ? `${id} ${Object.values(values).join(' ')}` : id,
  }),
}));
jest.mock('@onekeyhq/components', () => ({
  Dialog: { show: jest.fn() },
  Illustration: () => null,
  Skeleton: () => null,
  SizableText: ({ children }: { children?: ReactNode }) => (
    <span>{children}</span>
  ),
  XStack: ({
    children,
    onPress,
  }: {
    children?: ReactNode;
    onPress?: () => void;
  }) =>
    onPress ? (
      <button type="button" onClick={onPress}>
        {children}
      </button>
    ) : (
      <div>{children}</div>
    ),
  YStack: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  getFontSize: () => 14,
}));
jest.mock('@onekeyhq/kit/src/components/Currency', () => ({
  Currency: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useCurrencyPersistAtom: () => [{ currencyMap: {} }],
  useSettingsPersistAtom: () => [{ currencyInfo: { id: 'usd' } }],
  useSettingsValuePersistAtom: () => [{ hideValue: mockHideValue }],
}));
jest.mock(
  '@onekeyhq/kit/src/views/Earn/components/desktopHome/EarnTickingTotal',
  () => ({ ASTERISK_DROP: 0.16 }),
);
// The real rule on a mocked width: the platform half stays live, so a wide
// native screen (a tablet) is a case of its own
jest.mock('@onekeyhq/kit/src/views/Earn/hooks/useEarnLayout', () => {
  const actual = jest.requireActual<
    typeof import('@onekeyhq/kit/src/views/Earn/hooks/useEarnLayout')
  >('@onekeyhq/kit/src/views/Earn/hooks/useEarnLayout');
  return {
    ...actual,
    useIsEarnDesktopDesign: () =>
      actual.isEarnDesktopDesignPlatform() && mockGtMd,
  };
});
jest.mock('@onekeyhq/kit/src/views/Earn/earnPhoneRollout', () => ({
  useIsEarnPhoneSheet: () => mockEarnPhoneSheet,
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceStaking: {
      abortPendingRequestsByRequestId: async () => undefined,
      findSymbolByTokenAddress: async () => ({ symbol: 'USDC' }),
      getProtocolList: () => mockGetProtocolList(),
      getBlockRegion: async () => null,
    },
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: (loader: () => Promise<unknown>) => {
    mockLoadEarnResult = loader;
    return { result: mockEarnResult, isLoading: false };
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => mockNavigation,
}));
jest.mock('@onekeyhq/kit/src/hooks/useUserWalletProfile', () => ({
  useUserWalletProfile: () => ({ isSoftwareWalletOnlyUser: false }),
}));
jest.mock('@onekeyhq/kit/src/views/Earn/earnUtils', () => {
  const { isEarnOffersPanelEligible, useCanOpenEarnOffersPanel } =
    jest.requireActual<typeof import('@onekeyhq/kit/src/views/Earn/earnUtils')>(
      '@onekeyhq/kit/src/views/Earn/earnUtils',
    );
  return {
    isEarnOffersPanelEligible,
    useCanOpenEarnOffersPanel,
    EarnNavigation: {
      openEarnForToken: (...args: unknown[]) => mockOpenEarnForToken(...args),
    },
  };
});
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    wallet: {
      walletActions: {
        actionEarn: (...args: unknown[]): unknown => mockActionEarn(...args),
      },
    },
  },
}));

function protocol(
  name: string,
  networkId: string,
  {
    group = EStakeProtocolGroupEnum.Available,
    apr = '5',
    button,
  }: {
    group?: EStakeProtocolGroupEnum;
    apr?: string;
    button?: 'redeem';
  } = {},
) {
  return {
    provider: { name, vault: `${name}-vault`, group, aprWithoutFee: apr },
    network: { networkId },
    aprInfo: button ? { button: { type: button } } : undefined,
  } as unknown as IStakeProtocolListItem;
}

const withdrawOnly = protocol('morpho', 'evm--1', {
  group: EStakeProtocolGroupEnum.WithdrawOnly,
});
const depositOffer = protocol('aave', 'evm--1');
const logoURI = 'https://token.logo/usdc.png';

function earnResult(protocolList: IStakeProtocolListItem[]) {
  return {
    symbolInfo: { symbol: 'USDC' },
    maxApr: 5,
    protocolList,
    blockData: null,
  };
}

function renderBlock({
  tokenAddress = '0xusdc',
  aggregateTokens,
  balanceFiatValue,
}: {
  tokenAddress?: string;
  aggregateTokens?: { networkId: string; address: string }[];
  balanceFiatValue?: string;
} = {}) {
  render(
    <TokenDetailsDeFiBlock
      networkId="evm--1"
      tokenAddress={tokenAddress}
      tokenLogoURI={logoURI}
      aggregateTokens={aggregateTokens}
      balanceFiatValue={balanceFiatValue}
      balanceFiatCurrency="usd"
    />,
  );
}

function pressBanner(
  aggregateTokens?: { networkId: string; address: string }[],
) {
  renderBlock({ aggregateTokens });
  fireEvent.click(screen.getByRole('button'));
}

// Runs the block's loader on a fresh token: the loader caches by token
async function loadEarnResult(
  tokenAddress: string,
  protocolList: IStakeProtocolListItem[],
) {
  mockGetProtocolList.mockResolvedValue(protocolList);
  renderBlock({ tokenAddress });
  return mockLoadEarnResult?.();
}

const initialIsNative = platformEnv.isNative;

beforeEach(() => {
  mockGtMd = false;
  mockEarnPhoneSheet = false;
  mockHideValue = false;
  mockEarnResult = undefined;
  mockLoadEarnResult = undefined;
  mockOpenEarnForToken.mockReset();
  mockGetProtocolList.mockReset();
  mockActionEarn.mockReset();
});

afterEach(() => {
  platformEnv.isNative = initialIsNative;
});

describe('TokenDetailsDeFiBlock', () => {
  it("opens the Earn panel on the token's network in a window of its own at the desktop design width", async () => {
    platformEnv.isNative = false;
    mockGtMd = true;
    mockEarnResult = earnResult([withdrawOnly, depositOffer]);
    pressBanner();

    await waitFor(() =>
      expect(mockOpenEarnForToken).toHaveBeenCalledWith(mockNavigation, {
        symbol: 'USDC',
        logoURI,
        protocolList: [withdrawOnly, depositOffer],
        networkId: 'evm--1',
        allNetworks: false,
        filterNetworkId: 'evm--1',
        inSheet: false,
        useOffersPanel: true,
      }),
    );
    expect(mockActionEarn).toHaveBeenCalledWith({
      walletType: '',
      networkId: 'evm--1',
      source: 'tokenDetails',
      isSoftwareWalletOnlyUser: false,
      layout: 'D',
    });
  });

  it('opens Earn across the networks for an aggregate token', async () => {
    platformEnv.isNative = false;
    mockGtMd = true;
    const baseOffer = protocol('aave', 'evm--8453');
    mockEarnResult = earnResult([withdrawOnly, baseOffer]);
    pressBanner([
      { networkId: 'evm--1', address: '0xusdc' },
      { networkId: 'evm--8453', address: '0xusdc-base' },
    ]);

    await waitFor(() =>
      expect(mockOpenEarnForToken).toHaveBeenCalledWith(mockNavigation, {
        symbol: 'USDC',
        logoURI,
        protocolList: [withdrawOnly, baseOffer],
        networkId: undefined,
        allNetworks: true,
        filterNetworkId: undefined,
        inSheet: false,
        useOffersPanel: true,
      }),
    );
  });

  const phoneLayouts: [layout: string, isNative: boolean, gtMd: boolean][] = [
    ['a narrow web window', false, false],
    ['a phone', true, false],
    ['a wide native screen', true, true],
  ];

  it.each(phoneLayouts)(
    'uses legacy Earn routes and banner description at %s while the phone sheet phase is off',
    async (_layout, isNative, gtMd) => {
      platformEnv.isNative = isNative;
      mockGtMd = gtMd;
      mockEarnResult = {
        ...earnResult([withdrawOnly, depositOffer]),
        maxApr: 5.29,
      };
      renderBlock({ balanceFiatValue: '184.73' });

      expect(screen.getByText('wallet_banner_defi_desc')).toBeTruthy();
      expect(screen.queryByText('earn_a_year__title')).toBeNull();

      fireEvent.click(screen.getByRole('button'));

      await waitFor(() =>
        expect(mockOpenEarnForToken).toHaveBeenCalledWith(
          mockNavigation,
          expect.objectContaining({
            protocolList: [withdrawOnly, depositOffer],
            inSheet: true,
            useOffersPanel: false,
          }),
        ),
      );
      expect(mockActionEarn).toHaveBeenCalledWith(
        expect.objectContaining({ source: 'tokenDetails', layout: 'P' }),
      );
    },
  );

  it.each(phoneLayouts)(
    "pushes the Earn panel in the token's sheet at %s when the phone sheet phase is on (P501)",
    async (_layout, isNative, gtMd) => {
      platformEnv.isNative = isNative;
      mockGtMd = gtMd;
      mockEarnPhoneSheet = true;
      mockEarnResult = earnResult([withdrawOnly, depositOffer]);
      pressBanner();

      await waitFor(() =>
        expect(mockOpenEarnForToken).toHaveBeenCalledWith(
          mockNavigation,
          expect.objectContaining({
            protocolList: [withdrawOnly, depositOffer],
            inSheet: true,
            useOffersPanel: true,
          }),
        ),
      );
      expect(mockActionEarn).toHaveBeenCalledWith(
        expect.objectContaining({ source: 'tokenDetails', layout: 'P' }),
      );
    },
  );

  it('shows the best rate of the offers taking deposits', async () => {
    const result = await loadEarnResult('0xmixed', [
      protocol('morpho', 'evm--1', {
        group: EStakeProtocolGroupEnum.WithdrawOnly,
        apr: '12',
      }),
      protocol('spark', 'evm--1', { apr: '9', button: 'redeem' }),
      protocol('aave', 'evm--1', { apr: '3.5' }),
      protocol('compound', 'evm--1', { apr: '4.25%' }),
    ]);

    expect(result).toEqual(expect.objectContaining({ maxApr: 4.25 }));
  });

  it.each([
    [
      'withdraw-only offers',
      [
        protocol('babylon', 'btc--0', {
          group: EStakeProtocolGroupEnum.WithdrawOnly,
          apr: '6',
        }),
      ],
    ],
    ['redeem offers', [protocol('spark', 'evm--1', { button: 'redeem' })]],
  ])('hides the block for a token with only %s', async (_case, list) => {
    const result = await loadEarnResult(`0xno-deposit-${_case}`, list);

    expect(result).toBeNull();
  });

  it('renders the rate it promises', () => {
    mockEarnResult = { ...earnResult([depositOffer]), maxApr: 4.25 };
    renderBlock();

    expect(screen.getByText('wallet_banner_defi_title 4.3%')).toBeTruthy();
  });

  describe("the second line: the balance's year at the best rate (P500)", () => {
    beforeEach(() => {
      platformEnv.isNative = false;
      mockGtMd = true;
    });

    it('estimates the year as the home does', () => {
      mockEarnResult = { ...earnResult([depositOffer]), maxApr: 5.29 };
      renderBlock({ balanceFiatValue: '184.73' });

      expect(screen.getByText('≈')).toBeTruthy();
      expect(screen.getByText('9.772217')).toBeTruthy();
      expect(screen.getByText('earn_a_year__title')).toBeTruthy();
      expect(screen.queryByText('wallet_banner_defi_desc')).toBeNull();
    });

    it('drops "≈" under a cent, where the value reads "< 0.01"', () => {
      mockEarnResult = earnResult([depositOffer]);
      renderBlock({ balanceFiatValue: '0.1' });

      expect(screen.getByText('0.005')).toBeTruthy();
      expect(screen.queryByText('≈')).toBeNull();
    });

    it('keeps "≈" on a hidden value, or its absence would tell', () => {
      mockHideValue = true;
      mockEarnResult = earnResult([depositOffer]);
      renderBlock({ balanceFiatValue: '0.1' });

      expect(screen.getByText('≈')).toBeTruthy();
    });

    it.each([
      ['no balance', '0'],
      ['an unknown balance', undefined],
    ])('invites to Earn with %s', (_case, balanceFiatValue) => {
      mockEarnResult = earnResult([depositOffer]);
      renderBlock({ balanceFiatValue });

      expect(screen.getByText('wallet_banner_defi_desc')).toBeTruthy();
      expect(screen.queryByText('earn_a_year__title')).toBeNull();
    });
  });
});
