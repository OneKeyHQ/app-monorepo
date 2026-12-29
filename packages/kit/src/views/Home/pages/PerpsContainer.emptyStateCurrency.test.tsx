/**
 * @jest-environment jsdom
 */
/* eslint-disable import/first */

// OK-64029: the perps tab's empty state hard-coded "$0.00" for the account
// value, so switching the display currency (e.g. to CNY) left the perps total
// in USD while every other home tab followed the new symbol. The empty state
// must format its zero total through the same currency-aware path as the
// ready state.

import { createContext, useContext } from 'react';
import type { KeyboardEventHandler, ReactNode } from 'react';

type IBoxProps = {
  children?: ReactNode;
  role?: string;
  tabIndex?: number;
  onKeyDown?: KeyboardEventHandler;
};

let mockPortfolioView: IPerpsHomeView | undefined;
const mockValueSettings = { hideValue: false };
const mockMedia = { gtMd: false };
const mockHideValue = createContext(false);
const mockWide = createContext(false);
const mockActiveAccount: { account?: { id: string } } = {};
const mockGetDeriveType = jest.fn();
const mockDeposit = jest.fn();
const mockNavigate = jest.fn<void, unknown[]>();
const mockPushModal = jest.fn();
const mockSwitchTab = jest.fn<void, unknown[]>();
const mockAccountChange = jest
  .fn<Promise<{ accountAddress: string } | undefined>, []>()
  .mockResolvedValue(undefined);
let mockIsTwoColumn = false;
let mockIsTablet = false;
const mockSettings = {
  currencyInfo: { id: 'cny', symbol: '¥' },
};

jest.mock('@react-navigation/core', () => {
  const navigation = { isFocused: () => true, addListener: () => () => {} };
  return { useNavigation: () => navigation };
});
jest.mock('react-native', () => ({
  StyleSheet: { hairlineWidth: 1 },
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => {
  const { numberFormat } =
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    require('@onekeyhq/shared/src/utils/numberUtils') as typeof import('@onekeyhq/shared/src/utils/numberUtils');
  const Box = ({ children, role, tabIndex, onKeyDown }: IBoxProps) =>
    onKeyDown ? (
      // The role under test comes from the component.
      // eslint-disable-next-line jsx-a11y/no-static-element-interactions
      <div role={role} tabIndex={tabIndex} onKeyDown={onKeyDown}>
        {children}
      </div>
    ) : (
      <>{children}</>
    );
  const Text = ({ children }: IBoxProps) => <span>{children}</span>;
  const Nothing = () => null;
  return {
    Button: ({ children, onPress }: IBoxProps & { onPress: () => void }) => (
      <button type="button" onClick={onPress}>
        {children}
      </button>
    ),
    DashText: Text,
    Icon: Nothing,
    Image: Nothing,
    NumberSizeableText: ({
      children,
      formatter,
      formatterOptions,
      hideValue,
    }: INumberFormatProps & { children: string | number | undefined }) => (
      <span>
        {hideValue
          ? '****'
          : numberFormat(String(children), { formatter, formatterOptions })}
      </span>
    ),
    SizableText: Text,
    SkeletonContainer: Box,
    Skeleton: {
      BodySm: Nothing,
      BodyMd: Nothing,
      BodyLg: Nothing,
      HeadingXl: Nothing,
    },
    Stack: Box,
    XStack: Box,
    YStack: Box,
    rootNavigationRef: {
      current: {
        getCurrentRoute: () => undefined,
        navigate: (...args: unknown[]) => mockNavigate(...args),
      },
    },
    getIsInPageTwoColumn: () => mockIsTwoColumn,
    isNativeTablet: () => mockIsTablet,
    useMedia: () => ({ gtMd: useContext(mockWide) }),
    useScrollContentTabBarOffset: () => 0,
  };
});
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceNetwork: {
      getGlobalDeriveTypeOfNetwork: () => {
        mockGetDeriveType();
        return Promise.resolve(undefined);
      },
    },
    serviceHyperliquid: {
      changeActivePerpsAccount: () => mockAccountChange(),
      changeActiveAsset: jest.fn(),
      setPendingInitialTradeInstrument: jest.fn(),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({
  Token: () => null,
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ switchTab: mockSwitchTab, pushModal: mockPushModal }),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({
    activeAccount: {
      account: mockActiveAccount.account,
      indexedAccount: undefined,
      wallet: undefined,
    },
  }),
}));
jest.mock(
  '@onekeyhq/kit/src/components/MarketPerpsTokenListItem/PerpsRowBadges',
  () => ({
    LeverageBadge: () => null,
    PerpDexBadge: () => null,
    SubtitleText: () => null,
  }),
);
jest.mock('@onekeyhq/kit/src/views/Market/hooks', () => ({
  useNavigateToMarketTab: () => jest.fn(),
}));
jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketHomeV2/components/MarketPerpsList/hooks/useMarketPerpsTokenList',
  () => ({
    useMarketPerpsTokenList: () => ({
      tokens: [{ name: 'ETH', displayName: 'ETH', markPrice: '1800' }],
      isLoading: false,
    }),
  }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Perp/components/OrderInfoPanel/utils',
  () => ({
    isSpotHoldingVisible: () => true,
  }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Perp/hooks/useShowDepositWithdrawModal',
  () => ({
    useShowDepositWithdrawModal: () => ({
      showDepositWithdrawModal: mockDeposit,
    }),
  }),
);
jest.mock(
  '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/utils/perpsTradingUiMode',
  () => ({
    isPerpsSimpleModeEnabled: () => Promise.resolve(true),
  }),
);
jest.mock(
  '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/actions',
  () => ({
    capturePerpsInstrumentChangeGuard: () => () => true,
  }),
);
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  perpsPendingInfoPanelTabAtom: {},
  spotActiveAssetAtom: {},
  tradingModeAtom: { set: jest.fn() },
  useCurrencyPersistAtom: () => [{ currencyMap: {} }],
  usePerpsCustomSettingsAtom: () => [{ hideSmallSpotHoldings: false }],
  useSettingsPersistAtom: () => [mockSettings],
  useSettingsValuePersistAtom: () => [{ hideValue: useContext(mockHideValue) }],
}));
jest.mock('@onekeyhq/shared/src/logger/scopes/perp/perpPageSource', () => ({
  EPerpPageEnterSource: {},
  setPerpPageEnterSource: jest.fn(),
}));
jest.mock('../components/HomeScrollView', () => ({
  HomeScrollView: ({ children }: IBoxProps) => (
    <mockHideValue.Provider value={mockValueSettings.hideValue}>
      <mockWide.Provider value={mockMedia.gtMd}>{children}</mockWide.Provider>
    </mockHideValue.Provider>
  ),
}));
jest.mock('../components/PullToRefresh', () => ({
  PullToRefresh: () => null,
  onHomePageRefresh: jest.fn(),
}));
jest.mock('../components/RichBlock', () => ({
  RichBlock: ({
    title,
    subTitle,
    headerActions,
    content,
  }: {
    title?: ReactNode;
    subTitle?: ReactNode;
    headerActions?: ReactNode;
    content?: ReactNode;
  }) => (
    <div>
      {title}
      {subTitle}
      {headerActions}
      {content}
    </div>
  ),
}));
jest.mock('./perpsChainTrace', () => ({ debugPerpsChain: jest.fn() }));
jest.mock('./usePerpsHomePortfolio', () => ({
  usePerpsHomePortfolio: () => ({
    viewState: mockPortfolioView ? 'ready' : 'empty',
    view: mockPortfolioView,
    canDeposit: true,
    isDepositDisabled: false,
  }),
}));

import { act, fireEvent, render, screen } from '@testing-library/react';

import {
  EModalRoutes,
  ERootRoutes,
  ETabRoutes,
} from '@onekeyhq/shared/src/routes';
import { EModalPerpRoutes } from '@onekeyhq/shared/src/routes/perp';
import type { INumberFormatProps } from '@onekeyhq/shared/src/utils/numberUtils';
import type { IPerpsHomeView } from '@onekeyhq/shared/src/utils/perpsHomeViewUtils';

import { PerpsContainer } from './PerpsContainer';

/*
yarn jest packages/kit/src/views/Home/pages/PerpsContainer.emptyStateCurrency.test.tsx
*/

describe('PerpsContainer asset values and positions', () => {
  afterEach(() => {
    mockSettings.currencyInfo = { id: 'cny', symbol: '¥' };
    mockValueSettings.hideValue = false;
    mockMedia.gtMd = false;
    mockIsTwoColumn = false;
    mockIsTablet = false;
    mockActiveAccount.account = undefined;
    mockPortfolioView = undefined;
  });

  it('drops a deposit opened for a wallet that has since changed', async () => {
    mockActiveAccount.account = { id: 'a' };
    const selection = Promise.withResolvers<{
      accountAddress: string;
      accountId: string;
    }>();
    mockAccountChange.mockReturnValueOnce(selection.promise);
    const { rerender } = render(<PerpsContainer />);
    await act(async () => {
      fireEvent.click(screen.getAllByRole('button', { name: /deposit/i })[0]);
    });
    mockActiveAccount.account = { id: 'b' };
    rerender(<PerpsContainer />);
    await act(async () =>
      selection.resolve({ accountAddress: '0xa', accountId: 'a' }),
    );
    expect(mockDeposit).not.toHaveBeenCalled();
  });

  it('formats the zero total in the selected currency', () => {
    render(<PerpsContainer />);

    // Both the mobile summary row and the desktop RichBlock subtitle render
    // (the layout is toggled by display media props), so each must follow
    // the selected currency symbol.
    expect(screen.queryByText('$0.00')).toBeNull();
    expect(screen.getAllByText('¥0.00')).toHaveLength(2);
  });

  it('keeps the dollar form while USD is selected', () => {
    mockSettings.currencyInfo = { id: 'usd', symbol: '$' };

    render(<PerpsContainer />);

    expect(screen.getAllByText('$0.00')).toHaveLength(2);
  });

  it('masks the empty total and currency symbol in both layouts', () => {
    mockValueSettings.hideValue = true;
    render(<PerpsContainer />);

    expect(screen.getAllByText('****')).toHaveLength(2);
    expect(screen.queryByText('¥****')).toBeNull();
    expect(screen.queryByText('¥0.00')).toBeNull();
  });

  it.each(['9500', null])(
    'masks all position metrics with liquidation price %s',
    (liqPx) => {
      mockSettings.currencyInfo = { id: 'usd', symbol: '$' };
      mockPortfolioView = {
        isEmpty: false,
        isDegraded: true,
        accountValueUsd: 125,
        holdings: [
          {
            symbol: 'USDC',
            displaySymbol: 'USDC',
            balance: '54.4',
            valueUsd: 54.4,
            pnlUsd: -1.25,
          },
        ],
        positions: [
          {
            coin: 'BTC',
            side: 'long',
            leverageType: 'cross',
            leverageValue: 2,
            pnlUsd: 5,
            roi: 0.05,
            sizeCoin: '0.02',
            marginUsd: 100,
            entryPx: '10000',
            fundingUsd: 2.5,
            markPx: '10250',
            liqPx,
          },
        ],
      };
      const { rerender } = render(<PerpsContainer />);
      const positionValues = [
        '+$5.00',
        '0.02',
        '$100.00',
        '-$2.50',
        '+5.0%',
        '10000',
        '10250',
        liqPx ?? 'N/A',
      ];
      const expectVisible = () => {
        expect(screen.getAllByText('$125.00')).toHaveLength(2);
        expect(screen.getAllByText('≈')).toHaveLength(2);
        expect(screen.getAllByText('$54.40')).toHaveLength(2);
        expect(screen.getByText('54.4')).toBeTruthy();
        expect(screen.getByText('-$1.25')).toBeTruthy();
        expect(screen.getByText('BTC')).toBeTruthy();
        for (const value of positionValues) {
          expect(screen.getByText(value)).toBeTruthy();
        }
      };
      expectVisible();

      mockValueSettings.hideValue = true;
      rerender(<PerpsContainer />);
      expect(screen.queryByText('$****')).toBeNull();
      expect(screen.getAllByText('****')).toHaveLength(14);
      for (const text of [
        '$125.00',
        '≈',
        '$54.40',
        '54.4',
        '-$1.25',
        ...positionValues,
      ]) {
        expect(screen.queryByText(text)).toBeNull();
      }
      expect(screen.getByText('BTC')).toBeTruthy();
      expect(screen.getByText(/2x$/)).toBeTruthy();
      expect(screen.getAllByText('USDC')).toHaveLength(2);
      expect(screen.getAllByText('ETH')).toHaveLength(2);

      mockValueSettings.hideValue = false;
      rerender(<PerpsContainer />);
      expectVisible();
    },
  );

  describe('position card', () => {
    const buildView = (
      position: Partial<IPerpsHomeView['positions'][number]>,
    ): IPerpsHomeView => ({
      isEmpty: false,
      isDegraded: false,
      accountValueUsd: 125,
      holdings: [],
      positions: [
        {
          coin: 'BTC',
          side: 'short',
          leverageType: 'cross',
          leverageValue: 3,
          pnlUsd: -5,
          roi: -0.05,
          sizeCoin: '0.02',
          marginUsd: 100,
          entryPx: '10000',
          fundingUsd: 2.5,
          markPx: '10250',
          liqPx: '19500.5',
          ...position,
        },
      ],
    });

    beforeEach(() => {
      mockSettings.currencyInfo = { id: 'usd', symbol: '$' };
    });

    it('joins P&L with ROE and formats prices on wide screens', () => {
      mockMedia.gtMd = true;
      mockPortfolioView = buildView({});
      const { rerender } = render(<PerpsContainer />);

      const values = [
        '-$5.00',
        '(-5.0%)',
        '0.02',
        '$100.00',
        '$10,000.00',
        '-$2.50',
        '$10,250.00',
        '$19,500.50',
      ];
      expect(
        screen.getByText('perp.position_pnl_mobile (perp.share_roe)'),
      ).toBeTruthy();
      for (const value of values) {
        expect(screen.getByText(value)).toBeTruthy();
      }

      mockValueSettings.hideValue = true;
      rerender(<PerpsContainer />);
      for (const value of values) {
        expect(screen.queryByText(value)).toBeNull();
      }
      expect(screen.queryByText(/%/)).toBeNull();
      expect(screen.queryByText('-$****')).toBeNull();
    });

    it('keeps the missing liquidation price unformatted on wide screens', () => {
      mockMedia.gtMd = true;
      mockPortfolioView = buildView({ liqPx: null });
      render(<PerpsContainer />);

      expect(screen.getByText('N/A')).toBeTruthy();
    });

    it.each([
      [true, true, 'tablet'],
      [false, true, 'tablet'],
      [true, false, 'tablet'],
      [false, false, 'tablet'],
      [false, false, 'phone'],
    ])(
      'opens a Home position in the current Easy layout (two columns %s to %s, %s)',
      async (atPress, atOpen, device) => {
        mockNavigate.mockClear();
        mockPushModal.mockClear();
        mockSwitchTab.mockClear();
        mockIsTablet = device === 'tablet';
        mockIsTwoColumn = atPress;
        mockMedia.gtMd = true;
        mockActiveAccount.account = { id: 'account' };
        const account = Promise.withResolvers<{ accountAddress: string }>();
        mockAccountChange.mockReturnValueOnce(account.promise);
        mockPortfolioView = buildView({});
        render(<PerpsContainer />);
        await act(async () => {
          fireEvent.keyDown(screen.getByRole('button', { name: /BTC/ }), {
            key: 'Enter',
          });
        });
        mockIsTwoColumn = atOpen;
        await act(async () => account.resolve({ accountAddress: '0xabc' }));
        const detail = {
          screen: EModalPerpRoutes.MobilePerpSimpleMarket,
          params: { coin: 'BTC', initialPortfolioTab: 'positions' },
        };
        if (atOpen) {
          expect(mockNavigate).toHaveBeenCalledWith(ERootRoutes.Main, {
            screen: ETabRoutes.Perp,
            params: { ...detail, initial: false, pop: true },
          });
          expect(mockPushModal).not.toHaveBeenCalled();
        } else {
          expect(mockPushModal).toHaveBeenCalledWith(
            EModalRoutes.PerpModal,
            detail,
          );
          expect(mockNavigate).not.toHaveBeenCalled();
        }
        // On a phone the pair opens over the wallet, which it returns to.
        expect(mockSwitchTab.mock.calls).toEqual(
          mockIsTablet ? [[ETabRoutes.Perp]] : [],
        );
      },
    );

    it('answers to Enter and Space on wide screens only', async () => {
      mockActiveAccount.account = { id: 'account' };
      mockPortfolioView = buildView({});
      const getCard = () =>
        screen.getByText('BTC').closest<HTMLElement>('[role="button"]');
      const { rerender } = render(<PerpsContainer />);
      expect(getCard()).toBeNull();

      mockMedia.gtMd = true;
      rerender(<PerpsContainer />);
      const card = getCard();
      expect(card?.tabIndex).toBe(0);
      if (!card) {
        return;
      }
      mockGetDeriveType.mockClear();
      fireEvent.keyDown(card, { key: 'a' });
      expect(mockGetDeriveType).not.toHaveBeenCalled();
      fireEvent.keyDown(card, { key: 'Enter' });
      expect(mockGetDeriveType).toHaveBeenCalledTimes(1);
      // Home opens one Perps entry at a time: Space waits for Enter's to settle.
      await act(async () => {
        await new Promise((resolve) => {
          setTimeout(resolve, 0);
        });
      });
      fireEvent.keyDown(card, { key: ' ' });
      expect(mockGetDeriveType).toHaveBeenCalledTimes(2);
    });

    it('signs funding that rounds to zero on small screens only', () => {
      mockPortfolioView = buildView({ fundingUsd: -0.004 });
      const { rerender } = render(<PerpsContainer />);
      expect(screen.getByText('+$0.00')).toBeTruthy();

      mockMedia.gtMd = true;
      rerender(<PerpsContainer />);
      expect(screen.queryByText('+$0.00')).toBeNull();
      expect(screen.getByText('$0.00')).toBeTruthy();
    });
  });
});
