/** @jest-environment jsdom */

import { createContext, isValidElement } from 'react';
import type { ReactNode } from 'react';

import EarnProtocolDetails from '.';

import { act, render } from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { ETabEarnRoutes } from '@onekeyhq/shared/src/routes';
import { EStakingActionType } from '@onekeyhq/shared/types/staking';
import type {
  IEarnWithdrawOrderActionIcon,
  IStakeEarnDetail,
} from '@onekeyhq/shared/types/staking';

import type { IManagePositionContentProps } from '../../../Staking/pages/ManagePosition/components/ManagePositionContent';
import type { IEarnPositionView } from '../EarnPositions/mobile/earnPositionModel';

let mockDetailInfo: IStakeEarnDetail | undefined;
let mockIsError = false;
let mockIsEarnDesktopDesign = true;
let mockForm: IManagePositionContentProps | undefined;
let mockGtMd = true;
let mockHolding: IEarnPositionView | undefined;
let mockIsActivating = false;
let mockFooter: ReactNode;
const mockIntl = { formatMessage: ({ id }: { id: string }) => id };
const mockRefresh = jest.fn(async () => {});

jest.mock('@react-navigation/elements', () => ({ useHeaderHeight: () => 0 }));
jest.mock('react-intl', () => ({ useIntl: () => mockIntl }));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    ...jest.requireActual<typeof import('@onekeyhq/shared/src/platformEnv')>(
      '@onekeyhq/shared/src/platformEnv',
    ).default,
    isNative: false,
  },
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  const Nothing = () => null;
  return {
    Badge: Box,
    Dialog: { show: jest.fn() },
    Divider: Nothing,
    Icon: Nothing,
    IconButton: Nothing,
    Image: Nothing,
    Page: Object.assign(Box, { Footer: Nothing }),
    Popover: Box,
    SizableText: Box,
    Skeleton: Nothing,
    Stack: Box,
    XStack: Box,
    YStack: Box,
    useMedia: () => ({ gtSm: true, gtMd: mockGtMd }),
    useScrollContentTabBarOffset: () => 0,
    useScrollView: () => ({
      scrollViewRef: { current: null },
      pageOffsetRef: { current: { x: 0, y: 0 } },
    }),
    useShare: () => ({ shareText: jest.fn() }),
  };
});
jest.mock('@onekeyhq/kit/src/components/AccountSelector', () => ({
  AccountSelectorProviderMirror: ({ children }: { children: ReactNode }) => (
    <>{children}</>
  ),
}));
jest.mock('@onekeyhq/kit/src/components/CountDownCalendarAlert', () => ({
  CountDownCalendarAlert: () => null,
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ pushModal: jest.fn() }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useFormatDate', () => ({
  __esModule: true,
  default: () => ({ formatDate: () => 'date' }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useNetworkLogoUri', () => ({
  useNetworkLogoUri: () => undefined,
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => true,
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({
    activeAccount: { ready: true, indexedAccount: { id: 'indexed-a' } },
  }),
  useSelectedAccount: () => ({
    selectedAccount: { indexedAccountId: 'indexed-a' },
  }),
}));
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/UniversalStake/useEarnRewardTokens',
  () => ({ EarnRewardTokensContext: createContext(undefined) }),
);
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  EJotaiContextStoreNames: { earn: 'earn' },
  useDevSettingsPersistAtom: () => [{ enabled: false }],
}));
jest.mock(
  '../../../Discovery/components/DiscoveryBrowserProviderMirror',
  () => ({
    DiscoveryBrowserProviderMirror: ({ children }: { children: ReactNode }) => (
      <>{children}</>
    ),
  }),
);
jest.mock('../../../Staking/components/PageFrame', () => ({
  isLoadingState: () => false,
}));
jest.mock(
  '../../../Staking/components/ProtocolDetails/DottedUnderline',
  () => ({
    DOTTED_UNDERLINE_PROPS: {},
    DottedRule: () => null,
  }),
);
jest.mock('../../../Staking/components/ProtocolDetails/EarnActionIcon', () => ({
  EarnActionIcon: () => null,
}));
jest.mock('../../../Staking/components/ProtocolDetails/EarnAlert', () => ({
  EarnAlert: () => null,
}));
jest.mock('../../../Staking/components/ProtocolDetails/EarnIcon', () => ({
  EarnIcon: () => null,
}));
jest.mock(
  '../../../Staking/components/ProtocolDetails/EarnPlatformBonusSection',
  () => ({
    hasEarnPlatformBonusRules: () => false,
    showEarnPlatformBonusRules: () => undefined,
  }),
);
jest.mock('../../../Staking/components/ProtocolDetails/EarnText', () => ({
  EarnText: () => null,
}));
jest.mock('../../../Staking/components/ProtocolDetails/GridItemV2', () => ({
  GridItem: () => null,
}));
jest.mock(
  '../../../Staking/components/ProtocolDetails/PendleRulesSection',
  () => ({ PendleRulesSection: () => null }),
);
jest.mock(
  '../../../Staking/components/ProtocolDetails/PeriodSectionV2',
  () => ({
    PeriodSection: () => null,
  }),
);
jest.mock(
  '../../../Staking/components/ProtocolDetails/ProtectionSectionV2',
  () => ({ ProtectionSection: () => null }),
);
jest.mock('../../../Staking/components/StakingSkeleton', () => ({
  OverviewSkeleton: () => null,
}));
jest.mock('../../../Staking/hooks/useCheckEthenaKycStatus', () => ({
  useCheckEthenaKycStatus: () => undefined,
}));
jest.mock('../../../Staking/hooks/useUnsupportedProtocol', () => ({
  useUnsupportedProtocol: () => undefined,
}));
jest.mock(
  '../../../Staking/pages/ManagePosition/components/ManagePositionContent',
  () => ({
    ManagePositionContent: (props: IManagePositionContentProps) => {
      mockForm = props;
      return null;
    },
  }),
);
jest.mock('../../../Staking/pages/ProtocolDetailsV2/FAQSection', () => ({
  FAQSection: () => null,
}));
jest.mock('../../components/desktopHome/earnDesktopPressable', () => ({
  buildKeyboardPressProps: () => ({}),
}));
jest.mock('../../components/desktopHome/EarnEasedSection', () => ({
  EasedSection: ({ children }: { children?: ReactNode }) => <>{children}</>,
}));
jest.mock('../../components/EarnPageContainer', () => ({
  EarnPageContainer: ({
    children,
    footer,
  }: {
    children: ReactNode;
    footer?: ReactNode;
  }) => {
    mockFooter = footer;
    return <>{children}</>;
  },
}));
jest.mock('../../EarnProviderMirror', () => ({
  EarnProviderMirror: ({ children }: { children: ReactNode }) => (
    <>{children}</>
  ),
}));
jest.mock('../../earnUtils', () => ({
  EarnNavigation: { generateEarnShareLink: () => 'share-link' },
  EarnNetworkUtils: { getNetworkIdByName: () => 'evm--1' },
}));
jest.mock('../../earnWindowReturn', () => ({
  useEarnWindowReturn: () => undefined,
  useEarnWindowScope: () => undefined,
}));
jest.mock('../../hooks/useEarnLayout', () => ({
  ...jest.requireActual<typeof import('../../hooks/useEarnLayout')>(
    '../../hooks/useEarnLayout',
  ),
  useIsEarnDesktopDesign: () => mockIsEarnDesktopDesign,
}));
jest.mock('../../hooks/useEarnServerOrderRefresh', () => ({
  useEarnServerOrderRefresh: () => undefined,
}));
jest.mock('../../hooks/useStakingPendingTxs', () => ({
  useStakingPendingTxs: () => ({ refreshPending: mockRefresh }),
}));
jest.mock('../../openExtensionEarnHomeInExpandTab', () => ({
  shouldHandEarnWindowsToExpandTab: () => false,
}));
jest.mock('../EarnPositions/mobile/myPortfolio.utils', () => ({
  getEtherFiManagedRedeem: () => undefined,
  isActivationPending: () => mockIsActivating,
  positionMatured: () => false,
}));
jest.mock('./components/ApyChart', () => ({ ApyChart: () => null }));
jest.mock('./components/DesktopInvestmentSection', () => ({
  DesktopInvestmentSection: () => null,
}));
jest.mock('./components/DesktopProtocolDetailFrame', () => ({
  DesktopProtocolDetailFrame: () => null,
}));
jest.mock('./components/desktopYieldPresentation', () => ({
  getDesktopYieldPresentation: () => undefined,
}));
jest.mock('./components/ProtocolIntroSection', () => ({
  ExpandableDescription: () => null,
  ProtocolIntroSection: () => null,
  hasProtocolIntroContent: () => false,
}));
jest.mock('./components/ProtocolTipsSection', () => ({
  ProtocolTipsSection: () => null,
}));
jest.mock('./components/StickyFormColumn', () => ({
  StickyFormColumn: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
jest.mock('./components/WarmDepositPage', () => ({
  WarmDepositPage: () => null,
}));
jest.mock('./components/YieldBreakdownSheet', () => ({
  YieldBreakdownSheet: () => null,
}));
jest.mock('./hooks/useDetailHoldingPosition', () => ({
  useDetailHoldingPosition: () => ({
    holding: mockHolding,
    actionableHolding: undefined,
    refresh: mockRefresh,
  }),
}));
jest.mock('./hooks/useHoldingTotalEarned', () => ({
  useHoldingTotalEarned: () => undefined,
}));
jest.mock('./hooks/useEarnApyHistory', () => ({
  useEarnApyHistory: () => ({
    chartData: undefined,
    isChartLoading: false,
    isChartError: false,
    retryChart: mockRefresh,
  }),
}));
jest.mock('./hooks/useProtocolDetailBreadcrumb', () => ({
  useProtocolDetailBreadcrumb: () => ({ breadcrumbProps: undefined }),
}));
jest.mock('./hooks/useProtocolDetailData', () => ({
  useProtocolDetailData: () => ({
    detailInfo: mockDetailInfo,
    rewardTokensSnapshot: undefined,
    tokenInfo: undefined,
    protocolInfo: undefined,
    isLoading: !mockDetailInfo && !mockIsError,
    isError: mockIsError,
    refreshData: mockRefresh,
    refreshAccount: mockRefresh,
    retryDetail: mockRefresh,
  }),
}));
jest.mock('./mobile/CampaignBonusCard', () => ({
  CampaignBonusCard: () => null,
}));
jest.mock('./mobile/MobileDetailTabs', () => ({
  MobileDetailTabs: () => null,
}));
jest.mock('./mobile/PortfolioTab', () => ({ PortfolioTab: () => null }));
jest.mock('./mobile/providerSubtitle.utils', () => ({
  pickProtocolInfoDisplayName: () => undefined,
  resolveProviderSubtitle: () => undefined,
}));
jest.mock('./mobile/settleRefresh.utils', () => ({
  DETAIL_BALANCE_SETTLE_REFRESH_OFFSETS_MS: [],
  DETAIL_PORTFOLIO_SETTLE_REFRESH_OFFSETS_MS: [],
  scheduleSettleRefreshes: () => () => {},
}));
jest.mock('./mobile/yieldSegments.utils', () => ({
  buildHeadlineApyParts: () => undefined,
  isYieldSheetAvailable: () => false,
}));

const route: Parameters<typeof EarnProtocolDetails>[0]['route'] = {
  key: 'earn-protocol-details',
  name: ETabEarnRoutes.EarnProtocolDetails,
  params: {
    networkId: 'evm--1',
    symbol: 'USDC',
    provider: 'morpho',
    vault: '0xvault',
  },
};
const loadedDetail = {} as IStakeEarnDetail;

function lockFor(text: string) {
  return { text, onPress: expect.any(Function), disabled: true };
}

beforeEach(() => {
  mockDetailInfo = undefined;
  mockIsError = false;
  mockIsEarnDesktopDesign = true;
  mockForm = undefined;
  mockGtMd = true;
  mockHolding = undefined;
  mockIsActivating = false;
  mockFooter = undefined;
  platformEnv.isNative = false;
});

// VAULT-01: while the vault's details are missing or failed, the wide page's
// form keeps its side and its inputs and only its action is locked
describe('wide vault page details lock', () => {
  // The wide layout is web, the extension and Electron alone: native takes
  // the phone layout at any width (decision 2.3), the case below
  it('locks the form action until details load, and again when they fail, on web, extension and Electron', () => {
    const view = render(<EarnProtocolDetails route={route} />);

    expect(mockForm?.footerActionOverride).toEqual(
      lockFor(ETranslations.earn_deposit),
    );
    // The lock does not disable Deposit, which would turn the form to
    // Withdraw
    expect(mockForm?.defaultTab).toBe('deposit');

    act(() => {
      mockForm?.onTabChange?.('withdraw');
    });
    expect(mockForm?.defaultTab).toBe('withdraw');
    expect(mockForm?.footerActionOverride).toEqual(
      lockFor(ETranslations.global_withdraw),
    );

    mockDetailInfo = loadedDetail;
    view.rerender(<EarnProtocolDetails route={route} />);
    expect(mockForm?.footerActionOverride).toBeUndefined();
    expect(mockForm?.defaultTab).toBe('withdraw');

    mockIsError = true;
    view.rerender(<EarnProtocolDetails route={route} />);
    expect(mockForm?.footerActionOverride).toEqual(
      lockFor(ETranslations.global_withdraw),
    );
    expect(mockForm?.defaultTab).toBe('withdraw');
  });

  it('locks Deposit when the first details read fails', () => {
    mockIsError = true;
    const view = render(<EarnProtocolDetails route={route} />);
    expect(mockForm?.footerActionOverride).toEqual(
      lockFor(ETranslations.earn_deposit),
    );
    expect(mockForm?.defaultTab).toBe('deposit');

    mockIsError = false;
    mockDetailInfo = loadedDetail;
    view.rerender(<EarnProtocolDetails route={route} />);
    expect(mockForm?.footerActionOverride).toBeUndefined();
    expect(mockForm?.defaultTab).toBe('deposit');
  });

  // SIMP-4: a wide native screen (iPad, the iOS app on a Mac) once paired the
  // phone's details with the desktop form column
  it('gives a wide native screen the phone layout, its actions in the footer', () => {
    platformEnv.isNative = true;
    mockIsEarnDesktopDesign = false;
    mockGtMd = true;
    mockDetailInfo = loadedDetail;
    render(<EarnProtocolDetails route={route} />);
    expect(mockForm).toBeUndefined();
    expect(isValidElement(mockFooter)).toBe(true);
  });
});

// STAKE-01: while nothing in the holding earns yet, the page offers no way
// to Withdraw, whatever the server's own action says (D392, P219)
describe('Withdraw for a stake still activating', () => {
  const everstakeRoute: typeof route = {
    ...route,
    params: { networkId: 'sol--101', symbol: 'SOL', provider: 'everstake' },
  };
  const everstakeEthRoute: typeof route = {
    ...route,
    params: { networkId: 'evm--1', symbol: 'ETH', provider: 'everstake' },
  };
  const babylonRoute: typeof route = {
    ...route,
    params: { networkId: 'btc--0', symbol: 'BTC', provider: 'babylon' },
  };
  const withdrawOrder: IEarnWithdrawOrderActionIcon = {
    type: EStakingActionType.WithdrawOrder,
    disabled: false,
    text: { text: 'Withdraw' },
  };
  const holding = {
    hasDeposit: true,
    source: { earn: {} },
  } as IEarnPositionView;

  function footerWithdraw() {
    if (
      !isValidElement<{
        onCancelText?: string;
        cancelButtonProps?: { disabled?: boolean };
      }>(mockFooter)
    ) {
      throw new OneKeyLocalError('no phone footer');
    }
    return mockFooter.props;
  }

  it('keeps the phone footer Withdraw off while all of the stake activates, and on once part of it earns', () => {
    platformEnv.isNative = true;
    mockIsEarnDesktopDesign = false;
    mockGtMd = false;
    mockDetailInfo = { ...loadedDetail, actions: [withdrawOrder] };
    mockHolding = holding;
    mockIsActivating = true;
    const view = render(<EarnProtocolDetails route={everstakeRoute} />);
    expect(footerWithdraw()).toMatchObject({
      onCancelText: ETranslations.global_withdraw,
      cancelButtonProps: { disabled: true },
    });

    mockIsActivating = false;
    view.rerender(<EarnProtocolDetails route={everstakeRoute} />);
    expect(footerWithdraw()).toMatchObject({
      onCancelText: ETranslations.global_withdraw,
      cancelButtonProps: { disabled: false },
    });
  });

  // The form's Withdraw tab hands a per-stake provider to the stake picker
  // itself, never through the page, so only a form without that tab keeps
  // it from the empty picker
  it('gives the wide form Deposit alone until part of the stake earns', () => {
    mockDetailInfo = { ...loadedDetail, actions: [withdrawOrder] };
    mockHolding = holding;
    mockIsActivating = true;
    const view = render(<EarnProtocolDetails route={everstakeRoute} />);
    expect(mockForm?.depositOnly).toBe(true);
    expect(mockForm?.defaultTab).toBe('deposit');
    // Deposit stays open
    expect(mockForm?.footerActionOverride).toBeUndefined();

    mockIsActivating = false;
    view.rerender(<EarnProtocolDetails route={everstakeRoute} />);
    expect(mockForm?.depositOnly).toBe(false);
    expect(mockForm?.defaultTab).toBe('deposit');
    expect(mockForm?.footerActionOverride).toBeUndefined();
  });

  // STAKE-01 follow-up: the positions read can land after the form is in
  // use (no cached holding, arriving from the Earn home). It takes Withdraw
  // away from a form not used yet, never from under a side the user picked.
  it('takes Withdraw from a form not used yet when a late positions read finds nothing earning', () => {
    mockDetailInfo = loadedDetail;
    const view = render(<EarnProtocolDetails route={everstakeEthRoute} />);
    expect(mockForm?.depositOnly).toBe(false);

    mockHolding = holding;
    mockIsActivating = true;
    view.rerender(<EarnProtocolDetails route={everstakeEthRoute} />);
    expect(mockForm?.depositOnly).toBe(true);
    expect(mockForm?.defaultTab).toBe('deposit');
  });

  it('keeps the side the user picked when the holding turns out to be all activating', () => {
    mockDetailInfo = loadedDetail;
    const view = render(<EarnProtocolDetails route={everstakeEthRoute} />);
    act(() => {
      mockForm?.onTabChange?.('withdraw');
    });
    expect(mockForm?.depositOnly).toBe(false);
    expect(mockForm?.defaultTab).toBe('withdraw');

    // The positions read lands with nothing earning yet
    mockHolding = holding;
    mockIsActivating = true;
    view.rerender(<EarnProtocolDetails route={everstakeEthRoute} />);
    expect(mockForm?.depositOnly).toBe(false);
    expect(mockForm?.defaultTab).toBe('withdraw');

    mockIsActivating = false;
    view.rerender(<EarnProtocolDetails route={everstakeEthRoute} />);
    expect(mockForm?.depositOnly).toBe(false);
    expect(mockForm?.defaultTab).toBe('withdraw');
  });

  it('leaves a withdraw-only vault with an earning stake (Babylon) on its Withdraw side', () => {
    mockDetailInfo = { ...loadedDetail, actions: [withdrawOrder] };
    mockHolding = holding;
    const view = render(<EarnProtocolDetails route={babylonRoute} />);
    // The form turns to Withdraw itself when Deposit is closed
    act(() => {
      mockForm?.onTabChange?.('withdraw');
    });
    view.rerender(<EarnProtocolDetails route={babylonRoute} />);
    expect(mockForm?.depositOnly).toBe(false);
    expect(mockForm?.defaultTab).toBe('withdraw');
    expect(mockForm?.footerActionOverride).toBeUndefined();
  });
});
