/** @jest-environment jsdom */

import { createContext, isValidElement } from 'react';
import type { ReactNode } from 'react';

import EarnProtocolDetails from '.';

import { act, render, screen, within } from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  EModalRoutes,
  EModalStakingRoutes,
  ETabEarnRoutes,
} from '@onekeyhq/shared/src/routes';
import {
  EStakeProtocolGroupEnum,
  EStakingActionType,
} from '@onekeyhq/shared/types/staking';
import type {
  IEarnTokenInfo,
  IEarnWithdrawOrderActionIcon,
  IProtocolInfo,
  IStakeEarnDetail,
  IStakeProtocolListItem,
} from '@onekeyhq/shared/types/staking';

import { EarnSheetPageContext } from '../EarnRouter/phone/earnSheetPageContext';

import type { useHoldingTotalEarned } from './hooks/useHoldingTotalEarned';
import type { IManagePositionContentProps } from '../../../Staking/pages/ManagePosition/components/ManagePositionContent';
import type { IEarnPositionTotalEarned } from '../../hooks/usePortfolioEarnings';
import type { IEarnPositionView } from '../EarnPositions/mobile/earnPositionModel';

type IFrameProps = {
  children?: ReactNode;
  loading?: boolean;
  error?: boolean;
  symbol?: string;
  phoneLayout?: boolean;
  onShare?: () => void;
};
type IScrollEvent = {
  nativeEvent: { contentOffset: { x: number; y: number } };
};
type IPageProps = {
  children?: ReactNode;
  footer?: ReactNode;
  pageTitle?: ReactNode;
  showBackButton?: boolean;
  onScroll?: (event: IScrollEvent) => void;
};
type ITabsProps = {
  hasPortfolio?: boolean;
  infoContent?: ReactNode;
  portfolioContent?: ReactNode;
};
type IInvestmentProps = {
  onRedeem?: (target: unknown, options: { byOrder: boolean }) => void;
  totalEarned?: IEarnPositionTotalEarned;
};
type IOffersDepositParams = { offerKey?: string; onSuccess?: () => void };
type ISheetFrameProps = { children?: ReactNode; footer?: ReactNode };
type IDevSettings = {
  enabled: boolean;
  settings?: { earnPhonePhases?: { earnSheet?: boolean; sheets?: boolean } };
};

let mockDetailInfo: IStakeEarnDetail | undefined;
let mockIsError = false;
let mockIsEarnDesktopDesign = true;
let mockProtocolInfo: IProtocolInfo | undefined;
let mockTokenInfo: IEarnTokenInfo | undefined;
let mockHolding: IEarnPositionView | undefined;
let mockProtocolListItem: IStakeProtocolListItem | undefined;
let mockBreadcrumbParams: { vault?: string; vaultName?: string } | undefined;
let mockFrame: IFrameProps | undefined;
let mockPage: IPageProps | undefined;
let mockTabs: ITabsProps | undefined;
let mockInvestment: IInvestmentProps | undefined;
let mockForm: IManagePositionContentProps | undefined;
let mockCampaignPress: (() => void) | undefined;
type IChartProps = {
  desktopRange?: string;
  desktopRangeCutByServer?: boolean;
  desktopRangesWithoutLine?: readonly string[];
};
type IApyHistoryMock = {
  chartData?: {
    impliedApyHistory: { timestamp: number; apy: string }[];
    rangeCut?: { range: string };
  };
  serverDesktopRange?: string;
  desktopRangesWithoutLine: string[];
};
let mockChartProps: IChartProps | undefined;
let mockApyHistoryParams: { desktopRange?: string } | undefined;
let mockApyHistory: IApyHistoryMock = { desktopRangesWithoutLine: [] };
const mockPushModal = jest.fn();
const mockShowBonusRules = jest.fn();
const mockIntl = { formatMessage: ({ id }: { id: string }) => id };
const mockRefresh = jest.fn(async () => {});
const mockHoldingRefresh = jest.fn(async () => {});
const mockPushOffers = jest.fn<void, [unknown, IOffersDepositParams]>();
const mockPush = jest.fn();
let mockSheetFrame: ISheetFrameProps | undefined;
let mockDevSettings: IDevSettings = { enabled: false };
let mockIsExtensionPopup = false;
let mockTotalEarned: IEarnPositionTotalEarned | undefined;
let mockTotalEarnedParams:
  | Parameters<typeof useHoldingTotalEarned>[0]
  | undefined;

jest.mock('../../hooks/useVerifiedExternalWalletOwner', () => ({
  useVerifiedExternalWalletOwner: () => ({
    isReady: true,
    isCurrent: () => true,
  }),
}));
jest.mock('@react-navigation/elements', () => ({ useHeaderHeight: () => 0 }));
// The phone tabs' scroll anchor
jest.mock('react-native', () => ({
  ...jest.requireActual<typeof import('react-native')>('react-native'),
  View: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));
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
  // The phone content's width cap, read from the page
  const Column = ({
    children,
    maxWidth,
  }: {
    children?: ReactNode;
    maxWidth?: number;
  }) => <div data-max-width={maxWidth}>{children}</div>;
  const Nothing = () => null;
  return {
    Badge: Box,
    Dialog: { show: jest.fn() },
    Divider: Nothing,
    Icon: Nothing,
    IconButton: Nothing,
    Page: Object.assign(Box, { Footer: Nothing }),
    // The rate opens its breakdown in a popover: both halves render here
    Popover: ({
      renderTrigger,
      renderContent,
    }: {
      renderTrigger?: ReactNode;
      renderContent?: ReactNode;
    }) => (
      <div>
        {renderTrigger}
        {renderContent}
      </div>
    ),
    SizableText: Box,
    Skeleton: Nothing,
    Stack: Box,
    XStack: Box,
    YStack: Column,
    useMedia: () => ({ gtSm: true, gtMd: true }),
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
  CountDownCalendarAlert: () => <div data-testid="notice-countdown" />,
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({
  Token: ({
    size,
    networkImageUri,
  }: {
    size?: string;
    networkImageUri?: string;
  }) => (
    <i data-testid="token" data-size={size} data-network={networkImageUri} />
  ),
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ pushModal: mockPushModal, push: mockPush }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useFormatDate', () => ({
  __esModule: true,
  default: () => ({ formatDate: () => 'date' }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useNetworkLogoUri', () => ({
  useNetworkLogoUri: ({ networkId }: { networkId?: string }) =>
    networkId ? 'network-logo' : undefined,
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
  useDevSettingsPersistAtom: () => [mockDevSettings],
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
  isLoadingState: ({
    result,
    isLoading,
  }: {
    result?: unknown;
    isLoading?: boolean;
  }) => Boolean(isLoading) && !result,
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
  EarnAlert: () => <div data-testid="notice-alerts" />,
}));
jest.mock('../../../Staking/components/ProtocolDetails/EarnIcon', () => ({
  EarnIcon: () => null,
}));
jest.mock(
  '../../../Staking/components/ProtocolDetails/EarnPlatformBonusSection',
  () => ({
    hasEarnPlatformBonusRules: (bonus?: { button?: { data?: unknown } }) =>
      Boolean(bonus?.button?.data),
    showEarnPlatformBonusRules: (params: unknown): unknown =>
      mockShowBonusRules(params),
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
    PeriodSection: () => <div data-testid="section-period" />,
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
  EarnPageContainer: (props: IPageProps) => {
    mockPage = props;
    return <>{props.children}</>;
  },
}));
jest.mock('../../EarnProviderMirror', () => ({
  EarnProviderMirror: ({ children }: { children: ReactNode }) => (
    <>{children}</>
  ),
}));
jest.mock('../../components/EarnTotalEarned/EarnEarningsPeriodContext', () => ({
  EarnEarningsPeriodProvider: ({ children }: { children: ReactNode }) => (
    <div data-testid="earnings-period-provider">{children}</div>
  ),
}));
jest.mock('../../earnUtils', () => ({
  EarnNavigation: {
    generateEarnShareLink: () => 'share-link',
    pushToEarnOffersDeposit: (
      navigation: unknown,
      params: IOffersDepositParams,
    ) => mockPushOffers(navigation, params),
  },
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
  isEarnWideDesktopDesign: () => mockIsEarnDesktopDesign,
  useIsEarnDesktopDesign: () => mockIsEarnDesktopDesign,
  useIsEarnWideDesktop: () => mockIsEarnDesktopDesign,
}));
jest.mock('../../hooks/useEarnServerOrderRefresh', () => ({
  useEarnServerOrderRefresh: () => undefined,
}));
jest.mock('../../hooks/useStakingPendingTxs', () => ({
  useStakingPendingTxs: () => ({ refreshPending: mockRefresh }),
}));
jest.mock('../../openExtensionEarnHomeInExpandTab', () => ({
  shouldHandEarnWindowsToExpandTab: () => mockIsExtensionPopup,
}));
jest.mock('../EarnPositions/mobile/myPortfolio.utils', () => ({
  getEtherFiManagedRedeem: () => undefined,
  isActivationPending: () => false,
  positionMatured: () => false,
}));
jest.mock('./components/ApyChart', () => ({
  ApyChart: (props: IChartProps) => {
    mockChartProps = props;
    return null;
  },
}));
jest.mock('./components/DesktopInvestmentSection', () => ({
  DesktopInvestmentSection: (props: IInvestmentProps) => {
    mockInvestment = props;
    return null;
  },
}));
jest.mock('./components/DesktopProtocolDetailFrame', () => ({
  DesktopProtocolDetailFrame: (props: IFrameProps) => {
    mockFrame = props;
    return props.loading || props.error ? null : <>{props.children}</>;
  },
}));
jest.mock('./components/desktopYieldPresentation', () => ({
  getDesktopYieldPresentation: () => undefined,
}));
jest.mock('./components/ProtocolIntroSection', () => ({
  ExpandableDescription: () => <div data-testid="vault-description" />,
  ProtocolIntroSection: () => <div data-testid="section-protocol" />,
  hasProtocolIntroContent: () => false,
}));
jest.mock('./components/ProtocolTipsSection', () => ({
  ProtocolTipsSection: () => null,
}));
jest.mock('./components/StickyFormColumn', () => ({
  StickyFormColumn: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
jest.mock('./components/VaultFactsRow', () => ({
  ...jest.requireActual<typeof import('./components/VaultFactsRow')>(
    './components/VaultFactsRow',
  ),
  VaultFactsRow: ({ layout }: { layout: string }) => (
    <div data-testid={`vault-facts-${layout}`} />
  ),
}));
jest.mock('./components/VaultSheetPageFrame', () => ({
  VaultSheetPageFrame: (props: ISheetFrameProps) => {
    mockSheetFrame = props;
    return <>{props.children}</>;
  },
}));
jest.mock('./components/WarmDepositPage', () => ({
  WarmDepositPage: () => null,
}));
jest.mock('./components/YieldBreakdownSheet', () => ({
  YieldBreakdownSheet: ({
    onCampaignPress,
  }: {
    onCampaignPress?: () => void;
  }) => {
    mockCampaignPress = onCampaignPress;
    return null;
  },
}));
jest.mock('./hooks/useDetailHoldingPosition', () => ({
  useDetailHoldingPosition: () => ({
    holding: mockHolding,
    actionableHolding: undefined,
    refresh: mockHoldingRefresh,
  }),
}));
jest.mock('./hooks/useHoldingTotalEarned', () => ({
  useHoldingTotalEarned: (
    params: Parameters<typeof useHoldingTotalEarned>[0],
  ) => {
    mockTotalEarnedParams = params;
    return mockTotalEarned;
  },
}));
jest.mock('./hooks/useEarnApyHistory', () => ({
  useEarnApyHistory: (params: { desktopRange?: string }) => {
    mockApyHistoryParams = params;
    return {
      isChartLoading: false,
      isChartError: false,
      retryChart: mockRefresh,
      ...mockApyHistory,
    };
  },
}));
jest.mock('./hooks/useProtocolDetailBreadcrumb', () => ({
  useProtocolDetailBreadcrumb: (params: {
    vault?: string;
    vaultName?: string;
  }) => {
    mockBreadcrumbParams = params;
    return {
      breadcrumbProps: undefined,
      protocolListItem: mockProtocolListItem,
    };
  },
}));
jest.mock('./hooks/useProtocolDetailData', () => ({
  useProtocolDetailData: () => ({
    detailInfo: mockDetailInfo,
    rewardTokensSnapshot: undefined,
    tokenInfo: mockTokenInfo,
    protocolInfo: mockProtocolInfo,
    isLoading: !mockDetailInfo && !mockIsError,
    isError: mockIsError,
    refreshData: mockRefresh,
    refreshAccount: mockRefresh,
    retryDetail: mockRefresh,
  }),
}));
jest.mock('./mobile/CampaignBonusCard', () => ({
  CampaignBonusCard: () => <div data-testid="campaign-bonus-card" />,
}));
jest.mock('./mobile/MobileDetailTabs', () => ({
  MobileDetailTabs: (props: ITabsProps) => {
    mockTabs = props;
    return <div data-testid="mobile-tabs">{props.infoContent}</div>;
  },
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
  isYieldSheetAvailable: (data?: unknown) => Boolean(data),
}));

type IRoute = Parameters<typeof EarnProtocolDetails>[0]['route'];
const route: IRoute = {
  key: 'earn-protocol-details',
  name: ETabEarnRoutes.EarnProtocolDetails,
  params: {
    networkId: 'evm--1',
    symbol: 'USDC',
    provider: 'morpho',
    vault: '0xvault',
  },
};
const routeWith = (params: Partial<IRoute['params']>): IRoute => ({
  ...route,
  params: { ...route.params, ...params },
});
const detail = (fields: Partial<IStakeEarnDetail> = {}) =>
  fields as IStakeEarnDetail;
const holding = {
  hasDeposit: true,
  source: { earn: {} },
} as IEarnPositionView;
const withdrawOrder: IEarnWithdrawOrderActionIcon = {
  type: EStakingActionType.WithdrawOrder,
  disabled: false,
  text: { text: 'Withdraw' },
};
const now = Date.now();
const countDownAlert: IStakeEarnDetail['countDownAlert'] = {
  description: { text: 'Campaign ends soon' },
  startTime: now - 60_000,
  endTime: now + 3_600_000,
};
const yieldBreakdown = (campaignEnd?: { endTime: number }) =>
  ({
    button: {
      type: 'popup',
      data: {
        yieldSummary: {
          totalApy: { title: { text: 'APY' }, description: { text: '5%' } },
          ...(campaignEnd
            ? { campaignEnd: { title: { text: 'Ends in' }, ...campaignEnd } }
            : {}),
        },
        items: [],
      },
    },
  }) as unknown as IStakeEarnDetail['apyDetail'];

// The phone layout: every native app, iPad included (decision 2.3)
function onPhone() {
  platformEnv.isNative = true;
  mockIsEarnDesktopDesign = false;
}

// The phone's sheets turned off, as for a rollback: native keeps its old pages
function withoutPhoneSheets() {
  mockDevSettings = {
    enabled: true,
    settings: { earnPhonePhases: { sheets: false } },
  };
}

// The phone design's Earn panel, as dev settings turn it on for QA
function withPhoneEarnSheet() {
  mockDevSettings = {
    enabled: true,
    settings: { earnPhonePhases: { earnSheet: true } },
  };
}

// The phone design's withdraw sheet, as dev settings turn it on for QA
function withPhoneSheets() {
  mockDevSettings = {
    enabled: true,
    settings: { earnPhonePhases: { sheets: true } },
  };
}

function phoneFooter(footer: ReactNode = mockPage?.footer) {
  if (
    !isValidElement<{
      onConfirmText?: string;
      confirmButtonProps?: { disabled?: boolean; onPress?: () => void };
      cancelButtonProps?: { disabled?: boolean; onPress?: () => void };
      w?: string;
      maxWidth?: number;
      alignSelf?: string;
    }>(footer)
  ) {
    throw new OneKeyLocalError('no phone footer');
  }
  return footer.props;
}

function testIdOrder() {
  return Array.from(document.querySelectorAll('[data-testid]')).map((node) =>
    node.getAttribute('data-testid'),
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  mockDetailInfo = undefined;
  mockIsError = false;
  mockIsEarnDesktopDesign = true;
  mockProtocolInfo = undefined;
  mockTokenInfo = undefined;
  mockHolding = undefined;
  mockProtocolListItem = undefined;
  mockBreadcrumbParams = undefined;
  mockFrame = undefined;
  mockPage = undefined;
  mockTabs = undefined;
  mockInvestment = undefined;
  mockForm = undefined;
  mockCampaignPress = undefined;
  mockChartProps = undefined;
  mockApyHistoryParams = undefined;
  mockApyHistory = { desktopRangesWithoutLine: [] };
  mockDevSettings = { enabled: false };
  mockIsExtensionPopup = false;
  mockTotalEarned = undefined;
  mockTotalEarnedParams = undefined;
  mockSheetFrame = undefined;
  platformEnv.isNative = false;
});

function renderInSheet(pageRoute: IRoute = route) {
  return render(
    <EarnSheetPageContext.Provider value>
      <EarnProtocolDetails route={pageRoute} />
    </EarnSheetPageContext.Provider>,
  );
}

// VAULT-03, VAULT-16: one error frame for the vault page on every layout
describe('vault page error frame', () => {
  it('names the vault in the phone error frame and holds Deposit in the footer', () => {
    onPhone();
    mockIsError = true;
    render(
      <EarnProtocolDetails
        route={routeWith({ vaultName: 'Steakhouse USDC' })}
      />,
    );
    expect(mockFrame).toEqual(
      expect.objectContaining({
        error: true,
        phoneLayout: true,
        symbol: 'Steakhouse USDC',
      }),
    );
    // Share is in the phone's title bar
    expect(mockFrame?.onShare).toBeUndefined();
    expect(phoneFooter()).toMatchObject({
      onConfirmText: ETranslations.earn_deposit,
      confirmButtonProps: { disabled: true },
    });
  });

  it('leaves the phone footer empty while the details load', () => {
    onPhone();
    render(<EarnProtocolDetails route={route} />);
    expect(mockFrame?.loading).toBe(true);
    expect(mockPage?.footer).toBeNull();
  });

  it('keeps Share in the wide error frame', () => {
    mockIsError = true;
    render(<EarnProtocolDetails route={route} />);
    expect(mockFrame?.phoneLayout).toBeFalsy();
    expect(mockFrame?.onShare).toEqual(expect.any(Function));
  });
});

// VAULT-06, VAULT-10: the vault's name, facts and description head the page
describe('vault name and facts', () => {
  it('reads positions once when the seeded detail is replaced by fresh detail', () => {
    mockDetailInfo = detail({ vaultName: 'Cached vault' });
    const view = render(<EarnProtocolDetails route={route} />);
    expect(mockHoldingRefresh).toHaveBeenCalledTimes(1);
    mockDetailInfo = detail({ vaultName: 'Refreshed vault' });
    view.rerender(<EarnProtocolDetails route={route} />);
    expect(mockHoldingRefresh).toHaveBeenCalledTimes(1);
  });
  it('names a vault opened without a name from the offers list, read by vault', () => {
    mockIsError = true;
    mockProtocolListItem = {
      provider: {
        name: 'morpho',
        vault: '0xvault',
        vaultName: 'Gauntlet USDC Prime',
      },
    } as IStakeProtocolListItem;
    const view = render(<EarnProtocolDetails route={route} />);
    expect(mockBreadcrumbParams).toEqual(
      expect.objectContaining({ vault: '0xvault' }),
    );
    expect(mockFrame?.symbol).toBe('Gauntlet USDC Prime');

    // The details' own name wins once they load
    mockIsError = false;
    mockDetailInfo = detail({ vaultName: 'Steakhouse USDC' });
    view.rerender(<EarnProtocolDetails route={route} />);
    expect(mockFrame?.symbol).toBe('Steakhouse USDC');
    expect(mockBreadcrumbParams).toEqual(
      expect.objectContaining({ vaultName: 'Steakhouse USDC' }),
    );
    expect(screen.getByText('Steakhouse USDC')).toBeTruthy();
  });

  // G1.10 (B10): the server's name before the one the route carried
  it("names the vault by the details' name before the route's", () => {
    mockDetailInfo = detail({ vaultName: 'Server USDC' });
    render(
      <EarnProtocolDetails route={routeWith({ vaultName: 'Route USDC' })} />,
    );
    expect(screen.getByText('Server USDC')).toBeTruthy();
    expect(screen.queryByText('Route USDC')).toBeNull();
    expect(mockBreadcrumbParams).toEqual(
      expect.objectContaining({ vaultName: 'Server USDC' }),
    );
  });

  it('heads the phone page with the vault name, its network, the facts strip and the description', () => {
    onPhone();
    mockDetailInfo = detail({
      vaultName: 'Steakhouse USDC',
      facts: [
        {
          key: 'curator',
          title: { text: 'Curator' },
          value: { text: 'Steakhouse' },
        },
      ],
      intro: {
        description: { text: 'Lends USDC on Morpho' },
      } as IStakeEarnDetail['intro'],
    });
    render(<EarnProtocolDetails route={route} />);
    expect(screen.getByText('Steakhouse USDC')).toBeTruthy();
    expect(screen.getByTestId('vault-facts-strip')).toBeTruthy();
    expect(screen.getByTestId('vault-description')).toBeTruthy();
    const headerToken = screen.getAllByTestId('token')[0];
    expect(headerToken.getAttribute('data-size')).toBe('lg');
    expect(headerToken.getAttribute('data-network')).toBe('network-logo');
  });

  it('sets the facts as pills on the wide page', () => {
    mockDetailInfo = detail({
      facts: [
        {
          key: 'curator',
          title: { text: 'Curator' },
          value: { text: 'Steakhouse' },
        },
      ],
    });
    render(<EarnProtocolDetails route={route} />);
    expect(screen.getByTestId('vault-facts-pills')).toBeTruthy();
    expect(screen.queryByTestId('vault-facts-strip')).toBeNull();
  });
});

// VAULT-14, VAULT-10: the header names the vault on the phone alone, once
// its name row has scrolled under the bar
describe('header title', () => {
  it('gives the wide page its back button and no title', () => {
    mockDetailInfo = detail({ vaultName: 'Steakhouse USDC' });
    render(<EarnProtocolDetails route={route} />);
    expect(mockPage?.showBackButton).toBe(true);
    expect(mockPage?.pageTitle).toBeUndefined();
    expect(mockPage?.onScroll).toBeUndefined();
  });

  it('names the vault in the phone title bar past the name row only', () => {
    onPhone();
    mockDetailInfo = detail({ vaultName: 'Steakhouse USDC' });
    render(<EarnProtocolDetails route={route} />);
    expect(mockPage?.pageTitle).toBeUndefined();

    act(() => {
      mockPage?.onScroll?.({ nativeEvent: { contentOffset: { x: 0, y: 49 } } });
    });
    const title = render(<>{mockPage?.pageTitle}</>);
    expect(within(title.container).getByText('Steakhouse USDC')).toBeTruthy();

    act(() => {
      mockPage?.onScroll?.({ nativeEvent: { contentOffset: { x: 0, y: 48 } } });
    });
    expect(mockPage?.pageTitle).toBeUndefined();
  });
});

// VAULT-13, G5.20: the campaign has no page block of its own
describe('campaign', () => {
  it('heads the phone Info tab with the campaign when there is no position, with no Portfolio tab', () => {
    onPhone();
    mockDetailInfo = detail({
      bonusProgress: {} as IStakeEarnDetail['bonusProgress'],
    });
    const view = render(<EarnProtocolDetails route={route} />);
    expect(mockTabs?.hasPortfolio).toBe(false);
    expect(screen.getByTestId('campaign-bonus-card')).toBeTruthy();

    // With a position the Portfolio tab holds it
    mockHolding = holding;
    view.rerender(<EarnProtocolDetails route={route} />);
    expect(mockTabs?.hasPortfolio).toBe(true);
    expect(screen.queryByTestId('campaign-bonus-card')).toBeNull();
    const portfolio = mockTabs?.portfolioContent;
    expect(
      isValidElement<{ bonusProgress?: unknown }>(portfolio) &&
        portfolio.props.bonusProgress,
    ).toBeTruthy();
  });

  it("opens the campaign's rules from the rate's breakdown", () => {
    const platformBonus = {
      button: { data: { title: { text: 'Rules' } } },
    } as unknown as IStakeEarnDetail['platformBonus'];
    mockDetailInfo = detail({ platformBonus, apyDetail: yieldBreakdown() });
    const view = render(<EarnProtocolDetails route={route} />);
    expect(mockCampaignPress).toEqual(expect.any(Function));
    act(() => {
      mockCampaignPress?.();
    });
    expect(mockShowBonusRules).toHaveBeenCalledWith(
      expect.objectContaining({ platformBonus }),
    );

    // A campaign without rules has nothing to open
    mockDetailInfo = detail({ apyDetail: yieldBreakdown() });
    view.rerender(<EarnProtocolDetails route={route} />);
    expect(mockCampaignPress).toBeUndefined();
  });
});

// VAULT-15: the server's notices stand in the one slot the design draws
describe('notices', () => {
  it('sets the notices after the protocol and before the timeline on the wide page', () => {
    mockDetailInfo = detail({ countDownAlert });
    render(<EarnProtocolDetails route={route} />);
    const order = testIdOrder();
    expect(order.indexOf('section-protocol')).toBeLessThan(
      order.indexOf('notice-countdown'),
    );
    expect(order.indexOf('notice-countdown')).toBeLessThan(
      order.indexOf('notice-alerts'),
    );
    expect(order.indexOf('notice-alerts')).toBeLessThan(
      order.indexOf('section-period'),
    );
  });

  it('sets the notices before the tabs on the phone', () => {
    onPhone();
    mockDetailInfo = detail({ countDownAlert });
    render(<EarnProtocolDetails route={route} />);
    const order = testIdOrder();
    expect(order.indexOf('notice-countdown')).toBeLessThan(
      order.indexOf('notice-alerts'),
    );
    expect(order.indexOf('notice-alerts')).toBeLessThan(
      order.indexOf('mobile-tabs'),
    );
  });

  it("leaves the campaign's countdown to the yield breakdown when it carries one", () => {
    mockDetailInfo = detail({
      countDownAlert,
      apyDetail: yieldBreakdown({ endTime: now + 3_600_000 }),
    });
    const view = render(<EarnProtocolDetails route={route} />);
    expect(screen.queryByTestId('notice-countdown')).toBeNull();

    mockDetailInfo = detail({ countDownAlert, apyDetail: yieldBreakdown() });
    view.rerender(<EarnProtocolDetails route={route} />);
    expect(screen.getByTestId('notice-countdown')).toBeTruthy();
  });
});

// VAULT-17: Pendle's USDe market buys like any market; Ethena's USDe is
// managed on its own page
describe('phone footer for USDe', () => {
  it("buys Pendle's USDe market on the deposit side", () => {
    onPhone();
    mockDetailInfo = detail();
    render(
      <EarnProtocolDetails
        route={routeWith({
          symbol: 'USDe',
          provider: 'pendle',
          vault: undefined,
        })}
      />,
    );
    expect(phoneFooter().onConfirmText).toBe(ETranslations.global_buy);
    act(() => {
      phoneFooter().confirmButtonProps?.onPress?.();
    });
    expect(mockPushModal).toHaveBeenCalledWith(
      EModalRoutes.StakingModal,
      expect.objectContaining({
        screen: EModalStakingRoutes.ManagePosition,
        params: expect.objectContaining({ tab: 'deposit' }),
      }),
    );
  });

  it("manages Ethena's USDe", () => {
    onPhone();
    mockDetailInfo = detail();
    render(
      <EarnProtocolDetails
        route={routeWith({
          symbol: 'USDe',
          provider: 'ethena',
          vault: undefined,
        })}
      />,
    );
    expect(phoneFooter().onConfirmText).toBe(ETranslations.global_manage);
  });
});

// STAKE-03: a per-stake provider's stakes are listed in the withdraw form off
// native; Babylon, and native, keep the stake picker
describe('withdraw by stake', () => {
  const everstakeRoute = routeWith({
    networkId: 'sol--101',
    symbol: 'SOL',
    provider: 'everstake',
    vault: undefined,
  });
  const babylonRoute = routeWith({
    networkId: 'btc--0',
    symbol: 'BTC',
    provider: 'babylon',
    vault: undefined,
  });

  beforeEach(() => {
    mockDetailInfo = detail({ actions: [withdrawOrder] });
    mockHolding = holding;
    mockProtocolInfo = {
      earnAccount: { accountId: 'account-1' },
    } as IProtocolInfo;
    mockTokenInfo = { token: { symbol: 'SOL' } } as IEarnTokenInfo;
  });

  // Taking out opens from the position's own row (12-11): its window, as
  // My portfolio's Redeem opens it, never a turn of the form beside it
  it("opens the withdraw window for a holding's Redeem on the wide page", () => {
    render(<EarnProtocolDetails route={everstakeRoute} />);
    act(() => {
      mockInvestment?.onRedeem?.({}, { byOrder: true });
    });
    expect(mockPushModal).toHaveBeenLastCalledWith(
      EModalRoutes.StakingModal,
      expect.objectContaining({
        screen: EModalStakingRoutes.ManagePosition,
        params: expect.objectContaining({ tab: 'withdraw' }),
      }),
    );
    // The form beside the page stays the way in
    expect(mockForm?.defaultTab).toBeUndefined();
  });

  it("keeps Babylon's Redeem on the stake picker", () => {
    render(<EarnProtocolDetails route={babylonRoute} />);
    act(() => {
      mockInvestment?.onRedeem?.({}, { byOrder: true });
    });
    expect(mockPushModal).toHaveBeenCalledWith(
      EModalRoutes.StakingModal,
      expect.objectContaining({ screen: EModalStakingRoutes.WithdrawOptions }),
    );
  });

  it('opens the stake picker from narrow web and native while sheets are off, and the manage window once sheets are on', () => {
    mockIsEarnDesktopDesign = false;
    const view = render(<EarnProtocolDetails route={everstakeRoute} />);
    act(() => {
      phoneFooter().cancelButtonProps?.onPress?.();
    });
    expect(mockPushModal).toHaveBeenLastCalledWith(
      EModalRoutes.StakingModal,
      expect.objectContaining({ screen: EModalStakingRoutes.WithdrawOptions }),
    );
    view.unmount();

    mockIsEarnDesktopDesign = false;
    withPhoneSheets();
    const withSheetsView = render(
      <EarnProtocolDetails route={everstakeRoute} />,
    );
    act(() => {
      phoneFooter().cancelButtonProps?.onPress?.();
    });
    expect(mockPushModal).toHaveBeenLastCalledWith(
      EModalRoutes.StakingModal,
      expect.objectContaining({
        screen: EModalStakingRoutes.ManagePosition,
        params: expect.objectContaining({ tab: 'withdraw' }),
      }),
    );
    withSheetsView.unmount();

    onPhone();
    withoutPhoneSheets();
    render(<EarnProtocolDetails route={everstakeRoute} />);
    act(() => {
      phoneFooter().cancelButtonProps?.onPress?.();
    });
    expect(mockPushModal).toHaveBeenLastCalledWith(
      EModalRoutes.StakingModal,
      expect.objectContaining({ screen: EModalStakingRoutes.WithdrawOptions }),
    );
  });

  // P252: once the phone's withdraw sheet ships, native lists the stakes in
  // it too; Babylon keeps its own pages
  it("opens the phone's withdraw sheet on native once it ships", () => {
    onPhone();
    withPhoneSheets();
    const view = render(<EarnProtocolDetails route={everstakeRoute} />);
    act(() => {
      phoneFooter().cancelButtonProps?.onPress?.();
    });
    expect(mockPushModal).toHaveBeenLastCalledWith(
      EModalRoutes.StakingModal,
      expect.objectContaining({
        screen: EModalStakingRoutes.ManagePosition,
        params: expect.objectContaining({ tab: 'withdraw' }),
      }),
    );
    view.unmount();

    render(<EarnProtocolDetails route={babylonRoute} />);
    act(() => {
      phoneFooter().cancelButtonProps?.onPress?.();
    });
    expect(mockPushModal).toHaveBeenLastCalledWith(
      EModalRoutes.StakingModal,
      expect.objectContaining({ screen: EModalStakingRoutes.WithdrawOptions }),
    );
  });
});

// G1.12 (B16): the wide chart asks the history for its range, and shows the
// range the server answered, the ranges it cut without a line left out
describe('APY chart ranges', () => {
  it("asks the history for the wide chart's range and shows the range the server answered", () => {
    mockDetailInfo = detail();
    mockApyHistory = {
      chartData: {
        impliedApyHistory: [
          { timestamp: 1, apy: '3' },
          { timestamp: 2, apy: '4' },
        ],
        rangeCut: { range: '3m' },
      },
      serverDesktopRange: '3m',
      desktopRangesWithoutLine: ['1y'],
    };
    render(<EarnProtocolDetails route={route} />);
    expect(mockApyHistoryParams?.desktopRange).toBe('1y');
    expect(mockChartProps).toEqual(
      expect.objectContaining({
        desktopRange: '3m',
        desktopRangeCutByServer: true,
        desktopRangesWithoutLine: ['1y'],
      }),
    );
  });

  it('keeps the whole history on the phone', () => {
    mockIsEarnDesktopDesign = false;
    mockDetailInfo = detail();
    render(<EarnProtocolDetails route={route} />);
    expect(mockApyHistoryParams).toBeDefined();
    expect(mockApyHistoryParams?.desktopRange).toBeUndefined();
    expect(mockChartProps?.desktopRange).toBeUndefined();
  });
});

// VAULT-07: the phone's Deposit opens the Earn panel on this vault (P489),
// the token's other offers a tap away
describe('phone Deposit', () => {
  const morphoOffer = {
    provider: { name: 'Morpho', vault: '0xVault', aprWithoutFee: '4.5' },
  } as IStakeProtocolListItem;
  const shareRoute: IRoute = {
    key: 'earn-protocol-details-share',
    name: ETabEarnRoutes.EarnProtocolDetailsShare,
    params: {
      network: 'ethereum',
      symbol: 'USDC',
      provider: 'morpho',
      vault: '0xvault',
      utmSource: 'campaign',
    },
  };

  beforeEach(() => {
    mockDetailInfo = detail();
    mockProtocolListItem = morphoOffer;
  });

  function pressDeposit() {
    act(() => {
      phoneFooter().confirmButtonProps?.onPress?.();
    });
  }

  function expectVaultForm(params?: Record<string, unknown>) {
    expect(mockPushOffers).not.toHaveBeenCalled();
    expect(mockPushModal).toHaveBeenCalledWith(
      EModalRoutes.StakingModal,
      expect.objectContaining({
        screen: EModalStakingRoutes.ManagePosition,
        params: expect.objectContaining({ tab: 'deposit', ...params }),
      }),
    );
  }

  it('opens the Earn panel on the vault, keyed as the offers key it, and reads the page again after a deposit', () => {
    onPhone();
    withPhoneEarnSheet();
    render(<EarnProtocolDetails route={route} />);
    pressDeposit();
    expect(mockPushModal).not.toHaveBeenCalled();
    expect(mockPushOffers).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        symbol: 'USDC',
        networkId: 'evm--1',
        offerKey: 'evm--1-Morpho-0xVault',
        // Details on this vault in the panel comes back here (VAULT-ORIGIN)
        fromVaultPage: true,
      }),
    );

    mockRefresh.mockClear();
    act(() => {
      mockPushOffers.mock.calls[0]?.[1].onSuccess?.();
    });
    expect(mockRefresh).toHaveBeenCalled();
  });

  it('opens the panel from the narrow web page too', () => {
    mockIsEarnDesktopDesign = false;
    withPhoneEarnSheet();
    render(<EarnProtocolDetails route={route} />);
    pressDeposit();
    expect(mockPushOffers).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        offerKey: 'evm--1-Morpho-0xVault',
        depositRoute: JSON.stringify([
          'protocol',
          'evm--1',
          'usdc',
          'morpho',
          '0xvault',
        ]),
      }),
    );
  });

  it.each<[string, IStakeProtocolListItem | undefined]>([
    ['the offers have not been read', undefined],
    [
      'the offers list the vault as withdraw-only',
      {
        ...morphoOffer,
        provider: {
          ...morphoOffer.provider,
          group: EStakeProtocolGroupEnum.WithdrawOnly,
        },
      },
    ],
    [
      'the vault pays no rate',
      {
        ...morphoOffer,
        provider: { ...morphoOffer.provider, aprWithoutFee: '0' },
      },
    ],
  ])('keeps the vault form when %s', (_, item) => {
    onPhone();
    mockProtocolListItem = item;
    render(<EarnProtocolDetails route={route} />);
    pressDeposit();
    expectVaultForm();
  });

  it('keeps the vault form while the Earn panel phase is off', () => {
    onPhone();
    render(<EarnProtocolDetails route={route} />);
    pressDeposit();
    expectVaultForm();
  });

  // The expand tab now opens the panel on the vault with the link's utm
  // (earnOfferKey, earnUtm*), so the popup hands it the panel as well
  it('hands the Earn panel on the vault to the expand tab from the extension popup', () => {
    mockIsEarnDesktopDesign = false;
    mockIsExtensionPopup = true;
    render(<EarnProtocolDetails route={route} />);
    pressDeposit();
    expect(mockPushModal).not.toHaveBeenCalled();
    expect(mockPushOffers).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        offerKey: 'evm--1-Morpho-0xVault',
        fromVaultPage: true,
      }),
    );
  });

  // The link's utm goes with the panel's forms
  it("opens the Earn panel with a campaign link's utm", () => {
    onPhone();
    withPhoneEarnSheet();
    render(<EarnProtocolDetails route={shareRoute} />);
    pressDeposit();
    expect(mockPushModal).not.toHaveBeenCalled();
    expect(mockPushOffers).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        fromVaultPage: true,
        utm: { utmSource: 'campaign' },
      }),
    );
  });
});

// P490: the vault page as the Earn panel pushes it in its own sheet
describe("inside the Earn panel's sheet", () => {
  const everstakeRoute = routeWith({
    networkId: 'sol--101',
    symbol: 'SOL',
    provider: 'everstake',
    vault: undefined,
  });

  it("takes the modal's header in place of the Earn tab's, and holds no Deposit", () => {
    onPhone();
    mockDetailInfo = detail();
    mockProtocolListItem = {
      provider: { name: 'Morpho', vault: '0xVault', aprWithoutFee: '4.5' },
    } as IStakeProtocolListItem;
    renderInSheet();
    expect(mockPage).toBeUndefined();
    expect(mockSheetFrame).toBeDefined();
    expect(mockSheetFrame?.footer).toBeNull();
    expect(mockPushOffers).not.toHaveBeenCalled();
  });

  describe('with a position', () => {
    beforeEach(() => {
      mockDetailInfo = detail({ actions: [withdrawOrder] });
      mockHolding = holding;
      mockProtocolInfo = {
        earnAccount: { accountId: 'account-1' },
      } as IProtocolInfo;
      mockTokenInfo = { token: { symbol: 'SOL' } } as IEarnTokenInfo;
    });

    it("keeps Withdraw alone, pushing the withdraw form on the panel's stack when sheets are on", () => {
      mockIsEarnDesktopDesign = false;
      withPhoneSheets();
      renderInSheet(everstakeRoute);
      const footer = phoneFooter(mockSheetFrame?.footer);
      expect(footer.onConfirmText).toBeUndefined();
      expect(footer.confirmButtonProps).toBeUndefined();
      expect(footer).toMatchObject({
        onCancelText: ETranslations.global_withdraw,
        maxWidth: 640,
      });
      act(() => {
        footer.cancelButtonProps?.onPress?.();
      });
      expect(mockPushModal).not.toHaveBeenCalled();
      expect(mockPush).toHaveBeenCalledWith(
        EModalStakingRoutes.ManagePosition,
        expect.objectContaining({ tab: 'withdraw' }),
      );
    });

    it("pushes the withdraw form with the stakes on the panel's stack on native (P252)", () => {
      onPhone();
      withPhoneSheets();
      renderInSheet(everstakeRoute);
      act(() => {
        phoneFooter(mockSheetFrame?.footer).cancelButtonProps?.onPress?.();
      });
      expect(mockPushModal).not.toHaveBeenCalled();
      expect(mockPush).toHaveBeenCalledWith(
        EModalStakingRoutes.ManagePosition,
        expect.objectContaining({ tab: 'withdraw' }),
      );
    });

    it("pushes the stake picker on the panel's stack on native while the sheets are off", () => {
      onPhone();
      renderInSheet(everstakeRoute);
      act(() => {
        phoneFooter(mockSheetFrame?.footer).cancelButtonProps?.onPress?.();
      });
      expect(mockPushModal).not.toHaveBeenCalled();
      expect(mockPush).toHaveBeenCalledWith(
        EModalStakingRoutes.WithdrawOptions,
        expect.objectContaining({
          accountId: 'account-1',
          provider: 'everstake',
        }),
      );
    });

    it("pushes the phone's withdraw sheet on native once it ships", () => {
      onPhone();
      withPhoneSheets();
      renderInSheet(everstakeRoute);
      act(() => {
        phoneFooter(mockSheetFrame?.footer).cancelButtonProps?.onPress?.();
      });
      expect(mockPushModal).not.toHaveBeenCalled();
      expect(mockPush).toHaveBeenCalledWith(
        EModalStakingRoutes.ManagePosition,
        expect.objectContaining({ tab: 'withdraw' }),
      );
    });
  });
});

// 12-06 Q6: a wide native screen keeps the phone page at the Earn panel's
// width, centered, its footer with it
describe('phone page width', () => {
  it("keeps the phone page and its footer at the Earn panel's width, centered", () => {
    onPhone();
    mockDetailInfo = detail();
    render(<EarnProtocolDetails route={route} />);
    expect(phoneFooter()).toMatchObject({
      w: '100%',
      maxWidth: 640,
      alignSelf: 'center',
    });
    expect(document.querySelector('[data-max-width="640"]')).not.toBeNull();
  });

  it("keeps the error frame's held Deposit there too", () => {
    onPhone();
    mockIsError = true;
    render(<EarnProtocolDetails route={route} />);
    expect(phoneFooter()).toMatchObject({ maxWidth: 640, alignSelf: 'center' });
  });

  it('leaves the wide page its own columns', () => {
    mockDetailInfo = detail();
    render(<EarnProtocolDetails route={route} />);
    expect(document.querySelector('[data-max-width="640"]')).toBeNull();
  });
});

// VAULT-TOTAL-EARNED (P207, D's Investment): the holding's Total earned
describe('Total earned', () => {
  const totalEarned = {
    value: '1.25',
    syncing: false,
  } as IEarnPositionTotalEarned;

  beforeEach(() => {
    // The phone's Portfolio tab: the holding, read with the details
    mockDetailInfo = detail({
      mobilePortfolio: {
        groups: [],
        capabilities: { redeem: false },
      } as unknown as IStakeEarnDetail['mobilePortfolio'],
    });
    mockHolding = holding;
    mockProtocolInfo = {
      earnAccount: { accountId: 'account-1' },
    } as IProtocolInfo;
    mockTotalEarned = totalEarned;
  });

  it("reads the holding's figure with the account the holding was read with, for the wide Investment", () => {
    render(<EarnProtocolDetails route={route} />);
    expect(mockTotalEarnedParams).toEqual({
      holding,
      accountId: 'account-1',
      networkId: 'evm--1',
      indexedAccountId: 'indexed-a',
      enabled: true,
    });
    expect(mockInvestment?.totalEarned).toBe(totalEarned);
  });

  it('keeps Total earned disabled on phone while sheets are off, and enables it once sheets are on', () => {
    onPhone();
    const offView = render(<EarnProtocolDetails route={route} />);
    expect(mockTotalEarnedParams).toEqual(
      expect.objectContaining({ enabled: false }),
    );
    offView.unmount();

    onPhone();
    withPhoneSheets();
    render(<EarnProtocolDetails route={route} />);
    expect(mockTotalEarnedParams).toEqual(
      expect.objectContaining({ enabled: true }),
    );
    const portfolio = mockTabs?.portfolioContent;
    expect(
      isValidElement<{ holdingTotalEarned?: IEarnPositionTotalEarned }>(
        portfolio,
      ) && portfolio.props.holdingTotalEarned,
    ).toBe(totalEarned);
    expect(
      within(screen.getByTestId('earnings-period-provider')).getByTestId(
        'mobile-tabs',
      ),
    ).toBeTruthy();
  });
});

describe('matured Pendle vault form (OK-69503)', () => {
  const pendleRoute = routeWith({
    symbol: 'apyUSD',
    provider: 'pendle',
    vault: '0x3c53fae231ad3c0408a8b6d33138bbff1caec330',
  });

  it('keeps the wide form deposit-only before maturity and turns it to withdraw-capable once matured', () => {
    mockDetailInfo = detail({
      maturity: { isMatured: false } as IStakeEarnDetail['maturity'],
    });
    const view = render(<EarnProtocolDetails route={pendleRoute} />);
    expect(mockForm).toEqual(
      expect.objectContaining({
        depositOnly: true,
      }),
    );

    mockDetailInfo = detail({
      maturity: { isMatured: true } as IStakeEarnDetail['maturity'],
    });
    mockHolding = holding;
    view.rerender(<EarnProtocolDetails route={pendleRoute} />);
    expect(mockForm).toEqual(
      expect.objectContaining({
        depositOnly: false,
      }),
    );
  });
});
