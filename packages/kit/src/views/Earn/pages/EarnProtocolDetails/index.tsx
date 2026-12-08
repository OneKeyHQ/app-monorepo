import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { useHeaderHeight } from '@react-navigation/elements';
import { useIntl } from 'react-intl';
import { View } from 'react-native';

import {
  Badge,
  Dialog,
  Divider,
  Icon,
  IconButton,
  Image,
  Page,
  Popover,
  SizableText,
  Skeleton,
  Stack,
  XStack,
  YStack,
  useMedia,
  useScrollContentTabBarOffset,
  useScrollView,
  useShare,
} from '@onekeyhq/components';
import type { ISizableTextProps } from '@onekeyhq/components';
import { AccountSelectorProviderMirror } from '@onekeyhq/kit/src/components/AccountSelector';
import { CountDownCalendarAlert } from '@onekeyhq/kit/src/components/CountDownCalendarAlert';
import { Token } from '@onekeyhq/kit/src/components/Token';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import useFormatDate from '@onekeyhq/kit/src/hooks/useFormatDate';
import { useNetworkLogoUri } from '@onekeyhq/kit/src/hooks/useNetworkLogoUri';
import {
  useActiveAccount,
  useSelectedAccount,
} from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { EarnRewardTokensContext } from '@onekeyhq/kit/src/views/Staking/components/UniversalStake/useEarnRewardTokens';
import {
  EJotaiContextStoreNames,
  useDevSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import type { IAppEventBusPayload } from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { ITabEarnParamList } from '@onekeyhq/shared/src/routes';
import {
  EModalRoutes,
  EModalStakingRoutes,
  ETabEarnRoutes,
  ETabRoutes,
} from '@onekeyhq/shared/src/routes';
import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import {
  normalizeToEarnProvider,
  normalizeToEarnSymbol,
} from '@onekeyhq/shared/types/earn/earnProvider.constants';
import type { IEarnPositionManageTarget } from '@onekeyhq/shared/types/earn/portfolioPositions';
import type {
  IEarnAlert,
  IEarnPopupActionIcon,
  IEarnText,
  IEarnTextTooltip,
  IEarnTokenInfo,
  IEarnUtmParams,
  IProtocolInfo,
  IStakeEarnDetail,
} from '@onekeyhq/shared/types/staking';

import { DiscoveryBrowserProviderMirror } from '../../../Discovery/components/DiscoveryBrowserProviderMirror';
import {
  PageFrame,
  isLoadingState,
} from '../../../Staking/components/PageFrame';
import {
  DOTTED_UNDERLINE_PROPS,
  DottedRule,
} from '../../../Staking/components/ProtocolDetails/DottedUnderline';
import { EarnActionIcon } from '../../../Staking/components/ProtocolDetails/EarnActionIcon';
import { EarnAlert } from '../../../Staking/components/ProtocolDetails/EarnAlert';
import { EarnIcon } from '../../../Staking/components/ProtocolDetails/EarnIcon';
import { EarnPlatformBonusSection } from '../../../Staking/components/ProtocolDetails/EarnPlatformBonusSection';
import { EarnText } from '../../../Staking/components/ProtocolDetails/EarnText';
import { GridItem } from '../../../Staking/components/ProtocolDetails/GridItemV2';
import { PendleRulesSection } from '../../../Staking/components/ProtocolDetails/PendleRulesSection';
import { PeriodSection } from '../../../Staking/components/ProtocolDetails/PeriodSectionV2';
import { ProtectionSection } from '../../../Staking/components/ProtocolDetails/ProtectionSectionV2';
import { OverviewSkeleton } from '../../../Staking/components/StakingSkeleton';
import { useCheckEthenaKycStatus } from '../../../Staking/hooks/useCheckEthenaKycStatus';
import { useUnsupportedProtocol } from '../../../Staking/hooks/useUnsupportedProtocol';
import {
  type IManagePositionPayWith,
  ManagePositionContent,
} from '../../../Staking/pages/ManagePosition/components/ManagePositionContent';
import { FAQSection } from '../../../Staking/pages/ProtocolDetailsV2/FAQSection';
import { buildKeyboardPressProps } from '../../components/desktopHome/earnDesktopPressable';
import { EasedSection } from '../../components/desktopHome/EarnEasedSection';
import { EarnPageContainer } from '../../components/EarnPageContainer';
import { EarnProviderMirror } from '../../EarnProviderMirror';
import { EarnNavigation, EarnNetworkUtils } from '../../earnUtils';
import {
  useEarnWindowReturn,
  useEarnWindowScope,
} from '../../earnWindowReturn';
import { useEarnServerOrderRefresh } from '../../hooks/useEarnServerOrderRefresh';
import { useStakingPendingTxs } from '../../hooks/useStakingPendingTxs';
import { getEarnProtocol } from '../../protocols';
import {
  getEtherFiManagedRedeem,
  positionMatured,
} from '../EarnPositions/mobile/myPortfolio.utils';

import { ActivityBanner } from './components/ActivityBanner';
import { ApyChart } from './components/ApyChart';
import { DesktopInvestmentSection } from './components/DesktopInvestmentSection';
import { DesktopProtocolDetailFrame } from './components/DesktopProtocolDetailFrame';
import { getDesktopYieldPresentation } from './components/desktopYieldPresentation';
import {
  ExpandableDescription,
  ProtocolIntroSection,
  hasProtocolIntroContent,
} from './components/ProtocolIntroSection';
import { ProtocolTipsSection } from './components/ProtocolTipsSection';
import { StickyFormColumn } from './components/StickyFormColumn';
import { WarmDepositPage } from './components/WarmDepositPage';
import { YieldBreakdownSheet } from './components/YieldBreakdownSheet';
import { useDetailHoldingPosition } from './hooks/useDetailHoldingPosition';
import { useEarnApyHistory } from './hooks/useEarnApyHistory';
import { useProtocolDetailBreadcrumb } from './hooks/useProtocolDetailBreadcrumb';
import { useProtocolDetailData } from './hooks/useProtocolDetailData';
import { CampaignBonusCard } from './mobile/CampaignBonusCard';
import { MobileDetailTabs } from './mobile/MobileDetailTabs';
import { PortfolioTab } from './mobile/PortfolioTab';
import {
  pickProtocolInfoDisplayName,
  resolveProviderSubtitle,
} from './mobile/providerSubtitle.utils';
import {
  DETAIL_BALANCE_SETTLE_REFRESH_OFFSETS_MS,
  DETAIL_PORTFOLIO_SETTLE_REFRESH_OFFSETS_MS,
  scheduleSettleRefreshes,
} from './mobile/settleRefresh.utils';
import { useMobileDetailLayout } from './mobile/useMobileDetailLayout';
import {
  buildHeadlineApyParts,
  isYieldSheetAvailable,
} from './mobile/yieldSegments.utils';

import type { IDesktopApyRange } from './components/ApyChart.utils';
import type { IEarnApyHistory } from './hooks/useEarnApyHistory';
import type { IEarnHoldingRedeem } from '../EarnPositions/mobile/EarnHoldingSections';
import type { IEarnPositionCardHandlers } from '../EarnPositions/mobile/EarnPositionCard';
import type { IEarnPositionView } from '../EarnPositions/mobile/earnPositionModel';
import type { RouteProp } from '@react-navigation/core';
import type { ViewInstance } from 'react-native';

function ManagersSection({
  managers,
  noPadding,
}: {
  managers: IStakeEarnDetail['managers'] | undefined;
  noPadding?: boolean;
}) {
  return managers?.items?.length ? (
    // Each manager its own group, apart by space rather than a dot
    <XStack
      columnGap="$4"
      rowGap="$1"
      flexWrap="wrap"
      alignItems="center"
      px={noPadding ? '$0' : '$pagePadding'}
    >
      {managers.items.map((item, index) => (
        <XStack key={index} gap="$1" alignItems="center">
          <Image size="$4" borderRadius="$1" src={item.logoURI} />
          <EarnText text={item.title} size="$bodySm" />
          <EarnText text={item.description} size="$bodySm" />
        </XStack>
      ))}
    </XStack>
  ) : null;
}

// The dotted rule under the APY figure: text decoration on iOS and web, an
// SVG line on Android (OK-62943), shared with the other tooltip triggers.
const APY_UNDERLINE_PROPS = DOTTED_UNDERLINE_PROPS;
const ApyDottedRule = DottedRule;

const ProtocolHeader = ({
  symbol,
  apyDetail,
  tokenInfo,
  maturity,
  maturityText,
  onShare,
  providerSubtitle,
  yieldSheetData,
  apyFigureSize = '$heading2xl',
  portfolioProtocol,
  isDesktopDetail = false,
  vaultName,
  vaultDescription,
  networkId,
}: {
  symbol: string;
  apyDetail: IStakeEarnDetail['apyDetail'];
  tokenInfo?: IEarnTokenInfo;
  maturity?: IStakeEarnDetail['maturity'];
  maturityText?: IEarnText;
  onShare?: () => void;
  // Phone layout replaces the managers row with the provider name under the
  // token symbol; wide layouts keep passing undefined and render as before.
  providerSubtitle?: string;
  // Present when the server sent a fully classified breakdown (both layouts
  // since demo 10-29); otherwise the existing popup icon renders instead.
  yieldSheetData?: IEarnPopupActionIcon['data'];
  // The split figure's size: the phone's, or the wide page's larger one
  apyFigureSize?: ISizableTextProps['size'];
  // My portfolio opens at this protocol's cards
  portfolioProtocol?: string;
  isDesktopDetail?: boolean;
  vaultName?: string;
  vaultDescription?: IEarnText;
  networkId?: string;
}) => {
  const intl = useIntl();
  const { formatDate } = useFormatDate();
  const navigation = useAppNavigation();
  const yieldTriggerRef = useRef<ViewInstance>(null);
  const activateYieldTrigger = useCallback(() => {
    const trigger = yieldTriggerRef.current;
    if (typeof HTMLElement !== 'undefined' && trigger instanceof HTMLElement) {
      trigger.click();
    }
  }, []);
  const networkLogoUri = useNetworkLogoUri({
    networkId: isDesktopDetail ? networkId : undefined,
  });

  const handleMyPortfolio = useCallback(() => {
    if (platformEnv.isNative) {
      EarnNavigation.pushToEarnPositions(navigation);
      return;
    }
    // My portfolio is a page of the web Earn stack (demo): it opens on top of
    // this one, so back returns here. The shared push would clear the stack
    // first, as it does for any page this one doesn't keep under it. It
    // opens at this protocol's cards, as the home's split does
    navigation.push(
      ETabEarnRoutes.EarnPositions,
      portfolioProtocol
        ? {
            focusProtocols: [portfolioProtocol.toLowerCase()],
            focusAt: Date.now(),
          }
        : undefined,
    );
  }, [navigation, portfolioProtocol]);

  const formattedMaturityDate = useMemo(() => {
    if (maturityText?.text) {
      return maturityText.text;
    }
    if (!maturity?.date) return undefined;
    try {
      const date = new Date(maturity.date);
      if (Number.isNaN(date.getTime())) return maturity.date;
      return formatDate(date, { hideTimeForever: true });
    } catch {
      return maturity.date;
    }
  }, [maturity?.date, maturityText?.text, formatDate]);

  // Green base + bonus in the campaign color, split from the same kind/rate
  // fields the Yield sheet's bar uses so the two can never disagree. Falls back
  // to the single string the server rendered when the breakdown is missing.
  const totalApyText =
    yieldSheetData?.yieldSummary?.totalApy?.description?.text;
  const headlineApyParts = useMemo(
    () => buildHeadlineApyParts(yieldSheetData?.items, totalApyText),
    [yieldSheetData?.items, totalApyText],
  );
  const desktopYield = isDesktopDetail
    ? getDesktopYieldPresentation({
        parts: headlineApyParts,
        description: apyDetail?.description,
        title: apyDetail?.title,
      })
    : undefined;
  let desktopTriggerLabel: string | undefined;
  if (isDesktopDetail && headlineApyParts?.unit) {
    desktopTriggerLabel = `${headlineApyParts.base}${headlineApyParts.bonus ?? ''} ${headlineApyParts.unit}`;
  } else if (
    isDesktopDetail &&
    !headlineApyParts &&
    desktopYield?.description?.text !== apyDetail?.description?.text
  ) {
    desktopTriggerLabel = apyDetail?.description?.text;
  }
  const portfolioEntry = (
    <XStack
      testID={platformEnv.isDesktop ? 'earn-protocol-my-portfolio' : undefined}
      role={platformEnv.isDesktop ? 'button' : undefined}
      ml="auto"
      flexShrink={isDesktopDetail ? 1 : undefined}
      minWidth={isDesktopDetail ? 0 : undefined}
      cursor="pointer"
      ai="center"
      onPress={handleMyPortfolio}
      {...(platformEnv.isDesktop
        ? buildKeyboardPressProps(handleMyPortfolio, 2)
        : undefined)}
    >
      <SizableText
        size="$bodyMdMedium"
        color="$textSubdued"
        flexShrink={isDesktopDetail ? 1 : undefined}
      >
        {intl.formatMessage({ id: ETranslations.earn_my_portfolio__title })}
      </SizableText>
      <Icon
        size="$bodySmMedium"
        name="ChevronRightSmallOutline"
        color="$iconSubdued"
        flexShrink={isDesktopDetail ? 0 : undefined}
      />
    </XStack>
  );

  return (
    <YStack gap={isDesktopDetail ? '$2' : '$2.5'}>
      <XStack jc="space-between" ai="center">
        {/* Vault symbols can be as long as
            "Morpho-cbBTC-USDC-wrapper". The name group used to be
            flexShrink={0} with no truncation on its text, so it pushed the
            divider and the maturity date off the right edge. The date is
            short and load-bearing, so it and the divider hold their size and
            the name truncates into whatever is left. */}
        <XStack gap="$3" ai="center" minWidth={0} flex={1}>
          <XStack gap="$2" ai="center" flexShrink={1} minWidth={0}>
            <Token
              size={isDesktopDetail ? 'lg' : 'xs'}
              tokenImageUri={tokenInfo?.token.logoURI}
              networkImageUri={isDesktopDetail ? networkLogoUri : undefined}
              symbol={earnUtils.getDisplaySymbol(tokenInfo?.token) || symbol}
            />
            {providerSubtitle ? (
              <YStack flexShrink={1} minWidth={0}>
                <SizableText
                  size="$bodyLgMedium"
                  numberOfLines={1}
                  flexShrink={1}
                >
                  {earnUtils.getDisplaySymbol(tokenInfo?.token) || symbol}
                </SizableText>
                {/* The provider name is the second line of the header, not a
                    caption: the design sets it in the body weight and default
                    text color (OK-62407). */}
                <SizableText
                  size="$bodyMdMedium"
                  color="$text"
                  numberOfLines={1}
                  flexShrink={1}
                >
                  {providerSubtitle}
                </SizableText>
              </YStack>
            ) : (
              <SizableText
                size={isDesktopDetail ? '$headingXl' : '$bodyLgMedium'}
                numberOfLines={1}
                flexShrink={1}
              >
                {(isDesktopDetail && vaultName) ||
                  earnUtils.getDisplaySymbol(tokenInfo?.token) ||
                  symbol}
              </SizableText>
            )}
          </XStack>
          {formattedMaturityDate ? (
            <>
              {/* A filled 1pt line, not a vertical Divider: iOS never painted
                  the hairline right border the Divider draws on its zero-width
                  Separator, so the line was missing, and at hairline width
                  even $border all but vanished next to the text (OK-62886). */}
              <Stack w={1} h="$6" bg="$border" flexShrink={0} />
              <SizableText
                size="$bodyLgMedium"
                numberOfLines={1}
                flexShrink={0}
              >
                {formattedMaturityDate}
              </SizableText>
            </>
          ) : null}
        </XStack>
        {platformEnv.isDesktop && onShare ? (
          <XStack w={30} h={30} ai="center" jc="center" flexShrink={0}>
            <IconButton
              testID="earn-icon-btn"
              hotKey
              aria-label={intl.formatMessage({
                id: ETranslations.explore_share,
              })}
              icon="ShareOutline"
              size="small"
              variant="tertiary"
              iconColor="$iconSubdued"
              onPress={onShare}
            />
          </XStack>
        ) : null}
      </XStack>

      {isDesktopDetail && vaultDescription?.text ? (
        <ExpandableDescription
          text={vaultDescription}
          testID="earn-desktop-vault-description-toggle"
        />
      ) : null}
      {isDesktopDetail ? (
        <XStack ai="center" gap="$2" minWidth={0}>
          {desktopYield?.label ? (
            <SizableText size="$bodyLg" color="$textSubdued" flexShrink={1}>
              {desktopYield.label}
            </SizableText>
          ) : null}
          {portfolioEntry}
        </XStack>
      ) : null}
      <XStack gap="$2" ai="center">
        {yieldSheetData ? (
          // The whole APY figure is the trigger, matching the phone design;
          // without the breakdown the small icon button below stays.
          <Popover
            title={yieldSheetData.title?.text ?? ''}
            renderTrigger={
              // The whole figure is the trigger, marked by a dotted rule rather
              // than an icon — the affordance the design uses. The rule is a
              // text decoration, not a border: a dotted border on one edge only
              // renders on web, while iOS draws dashed/dotted borders through
              // CAShapeLayer and needs all four widths equal, so on device it
              // disappeared. Same approach as SwapRateDifferenceText, and
              // $borderStrong instead of $borderSubdued so the dots read on a
              // high-DPI screen (OK-62392).
              <XStack
                ref={isDesktopDetail ? yieldTriggerRef : undefined}
                ai="baseline"
                alignSelf="flex-start"
                cursor="pointer"
                aria-label={desktopTriggerLabel}
                role={isDesktopDetail ? 'button' : undefined}
                {...(isDesktopDetail
                  ? buildKeyboardPressProps(activateYieldTrigger, 2)
                  : undefined)}
              >
                {headlineApyParts ? (
                  <>
                    <YStack>
                      <XStack ai="baseline">
                        {/* The design's success/10 green, the base segment's
                            color in the Yield sheet (OK-64551). */}
                        <SizableText
                          size={apyFigureSize}
                          color="$success10"
                          {...APY_UNDERLINE_PROPS}
                        >
                          {headlineApyParts.base}
                        </SizableText>
                        {headlineApyParts.bonus ? (
                          <SizableText
                            size={apyFigureSize}
                            color={headlineApyParts.bonusColor}
                            {...APY_UNDERLINE_PROPS}
                          >
                            {headlineApyParts.bonus}
                          </SizableText>
                        ) : null}
                      </XStack>
                      {platformEnv.isNativeAndroid ? <ApyDottedRule /> : null}
                    </YStack>
                    {headlineApyParts.unit && !desktopYield?.omitPartsUnit ? (
                      <SizableText size={apyFigureSize} color="$success10">
                        {` ${headlineApyParts.unit}`}
                      </SizableText>
                    ) : null}
                  </>
                ) : (
                  <EarnText
                    text={
                      desktopYield?.description ||
                      apyDetail?.description || {
                        text: intl.formatMessage({
                          id: ETranslations.earn_earn_points,
                        }),
                        color: '$textDisabled',
                      }
                    }
                    size={apyFigureSize}
                  />
                )}
              </XStack>
            }
            renderContent={<YieldBreakdownSheet data={yieldSheetData} />}
            floatingPanelProps={{ w: 360 }}
            placement="bottom-start"
          />
        ) : (
          <>
            {/* The rate in the green the server gives a vault's and a
                market's, where it gives none (Pendle's) */}
            <EarnText
              text={
                desktopYield?.description ||
                apyDetail?.description || {
                  text: intl.formatMessage({
                    id: ETranslations.earn_earn_points,
                  }),
                  color: '$textDisabled',
                }
              }
              size={isDesktopDetail ? '$heading5xl' : '$heading3xl'}
              color="$textSuccess"
              aria-label={desktopTriggerLabel}
            />
            <EarnActionIcon
              title={apyDetail?.title?.text}
              actionIcon={apyDetail?.button}
            />
          </>
        )}
        {!platformEnv.isDesktop && onShare ? (
          <IconButton
            testID="earn-icon-btn"
            icon="ShareOutline"
            size="small"
            variant="tertiary"
            iconColor="$iconSubdued"
            onPress={onShare}
          />
        ) : null}
        {isDesktopDetail ? null : portfolioEntry}
      </XStack>
    </YStack>
  );
};

function ChartSection({
  provider,
  chartData,
  isChartLoading,
  showTimeRangeControls,
  apyBreakdownItems,
  desktopRange,
  onDesktopRangeChange,
  isChartError,
  onRetryChart,
}: {
  provider: string;
  // Loaded once for the page: the Pendle rules chart draws the same history.
  chartData: IEarnApyHistory['chartData'];
  isChartLoading: IEarnApyHistory['isChartLoading'];
  // Phone layout shows 1H/1D/1W/Max for every provider. ApyChart already
  // filters to whatever data falls in the window, so a sparse history simply
  // draws fewer points rather than needing its own guard.
  showTimeRangeControls?: boolean;
  desktopRange?: IDesktopApyRange;
  onDesktopRangeChange?: (range: IDesktopApyRange) => void;
  isChartError?: boolean;
  onRetryChart?: () => void;
  // The APY popup's breakdown rows, used to name the two lines. Taking the
  // names from the same payload the Yield sheet renders means the chart and the
  // sheet can never disagree about what the orange line is.
  apyBreakdownItems?: NonNullable<IEarnPopupActionIcon['data']['items']>;
}) {
  const intl = useIntl();
  const { gtMd } = useMedia();
  const chartPresentation =
    getEarnProtocol(provider).getApyHistoryPresentation().chart;
  const useDesktopRange = Boolean(
    platformEnv.isDesktop &&
    desktopRange &&
    chartPresentation !== 'fixed-income',
  );

  const {
    impliedApyHistory,
    underlyingApyHistory,
    hasNonZeroUnderlyingApy,
    extraApyHistory,
    extraApyKind,
  } = chartData ?? {};

  // Pendle keeps its own toggled underlying-APY line; every other provider
  // draws the campaign / reward line the server computed.
  const secondaryHistory =
    chartPresentation === 'fixed-income'
      ? underlyingApyHistory
      : extraApyHistory;
  const secondaryLineColor =
    chartPresentation === 'fixed-income'
      ? undefined
      : // Campaign orange vs protocol-reward blue, matching the Yield sheet's
        // segment colors: the design's Orange/10 (OK-64551).
        (extraApyKind === 'reward' && '#0177E5') || '#ED5F00';

  // Both lines used to read "APY" in the tooltip, which left the reader with no
  // way to tell the vault's own yield from the bonus on top of it.
  const { primaryLabel, secondaryLabel } = useMemo(() => {
    if (chartPresentation === 'fixed-income') {
      return {
        primaryLabel: intl.formatMessage({
          id: ETranslations.earn_fixed_income,
        }),
        secondaryLabel: intl.formatMessage({
          id: ETranslations.defi_underlying_apy,
        }),
      };
    }
    const titleOf = (kind: 'base' | 'campaign' | 'reward') =>
      apyBreakdownItems?.find((item) => item.kind === kind)?.title?.text;
    return {
      primaryLabel:
        titleOf('base') ||
        intl.formatMessage({ id: ETranslations.earn_base_apy }),
      secondaryLabel:
        (extraApyKind ? titleOf(extraApyKind) : undefined) ||
        intl.formatMessage({
          id:
            extraApyKind === 'reward'
              ? ETranslations.earn_rewards
              : ETranslations.defi_platform_bonus,
        }),
    };
  }, [apyBreakdownItems, extraApyKind, intl, chartPresentation]);

  const showUnderlyingApyToggle = Boolean(
    chartPresentation === 'fixed-income' &&
    hasNonZeroUnderlyingApy &&
    underlyingApyHistory &&
    underlyingApyHistory.length > 0,
  );

  // A provider with no APY history (BTC, for one) has nothing to draw; an
  // empty chart with an axis and a range selector is worse than no chart, so
  // the block hides once the request has settled empty (OK-62411). While it is
  // still loading ApyChart shows its own skeleton, so loading is not hidden.
  if (!isChartLoading && chartData && !impliedApyHistory?.length) {
    return null;
  }

  return (
    // Wide, the chart keeps the room the High and Low figures had above it.
    // They were the base line's range alone, under a headline that adds the
    // bonus, so they read as the total's (demo 10-29); the phone has none
    <YStack
      gap="$3"
      pt={gtMd && chartPresentation !== 'fixed-income' ? '$6' : undefined}
    >
      <ApyChart
        apyHistory={impliedApyHistory}
        desktopRange={useDesktopRange ? desktopRange : undefined}
        onDesktopRangeChange={
          useDesktopRange ? onDesktopRangeChange : undefined
        }
        isError={platformEnv.isDesktop && isChartError}
        onRetry={platformEnv.isDesktop ? onRetryChart : undefined}
        underlyingApyHistory={secondaryHistory}
        secondaryLineColor={secondaryLineColor}
        controlsPlacement={showTimeRangeControls ? 'bottom' : 'top'}
        showChartControls={
          chartPresentation === 'fixed-income' || Boolean(showTimeRangeControls)
        }
        showUnderlyingApyToggle={showUnderlyingApyToggle}
        primaryApyLabel={primaryLabel}
        secondaryApyLabel={secondaryLabel}
      />
    </YStack>
  );
}

const MARKET_INFO_DIALOG_CONTENT_MAX_HEIGHT = 512;

function MarketInfoDialogContent({ tooltip }: { tooltip: IEarnTextTooltip }) {
  return (
    <Dialog.ScrollView
      maxHeight={MARKET_INFO_DIALOG_CONTENT_MAX_HEIGHT}
      nestedScrollEnabled
    >
      <YStack px="$5" pb="$5" gap="$5">
        {tooltip.data.description ? (
          <EarnText text={tooltip.data.description} size="$bodyMd" />
        ) : null}
        {tooltip.data.items?.map((item, index) => (
          <YStack key={`${item.title.text}-${index}`} gap="$1">
            <EarnText
              text={item.title}
              size="$bodySm"
              color={item.title.color ?? '$textSubdued'}
            />
            <EarnText
              text={item.description}
              size="$bodyMd"
              color={item.description.color ?? '$text'}
            />
          </YStack>
        ))}
      </YStack>
    </Dialog.ScrollView>
  );
}

function GridSection({
  data,
}: {
  data?:
    | IStakeEarnDetail['intro']
    | IStakeEarnDetail['rules']
    | IStakeEarnDetail['performance'];
}) {
  const intl = useIntl();
  const marketInfoTooltip =
    data && 'tooltip' in data && data.tooltip?.type === 'text'
      ? data.tooltip
      : undefined;
  const handleShowMarketInfo = useCallback(() => {
    if (!marketInfoTooltip) {
      return;
    }

    Dialog.show({
      title: marketInfoTooltip.data.title?.text ?? 'Market info',
      disableDrag: true,
      contentContainerProps: {
        px: '$0',
        pb: '$0',
      },
      floatingPanelProps: {
        width: 400,
      },
      renderContent: <MarketInfoDialogContent tooltip={marketInfoTooltip} />,
      onConfirmText: intl.formatMessage({ id: ETranslations.global_got_it }),
      confirmButtonProps: {
        variant: 'secondary',
      },
      showCancelButton: false,
    });
  }, [intl, marketInfoTooltip]);

  if (!data) {
    return null;
  }

  return (
    <>
      {data.items?.length ? (
        <YStack gap="$6">
          <XStack alignItems="center" gap="$3">
            <EarnText text={data.title} size="$headingLg" />
            {marketInfoTooltip ? (
              <Badge
                badgeSize="lg"
                badgeType="default"
                gap="$1"
                cursor="pointer"
                onPress={handleShowMarketInfo}
              >
                <Badge.Text>
                  {marketInfoTooltip.data.title?.text ?? 'Market info'}
                </Badge.Text>
                <Icon
                  name="InfoCircleOutline"
                  size="$3.5"
                  color="$iconSubdued"
                />
              </Badge>
            ) : null}
          </XStack>
          <XStack flexWrap="wrap" m="$-5" p="$2">
            {data.items.map((cell, cellIndex) => (
              <GridItem
                key={
                  cell.title?.text ||
                  cell.description?.text ||
                  `grid-cell-${cellIndex}`
                }
                title={cell.title}
                description={cell.description}
                descriptionComponent={
                  cell?.items ? (
                    // flexShrink/minWidth down this chain let a long token
                    // name ("Morpho-cbBTC-USDC-wrapper") wrap inside its
                    // column instead of running under the next cell
                    // (OK-62923).
                    <YStack gap="$2" flexShrink={1} minWidth={0}>
                      {(cell?.items ?? []).map((item, itemIndex) => (
                        <XStack
                          key={
                            item.title?.text ||
                            item.logoURI ||
                            `grid-item-${cellIndex}-${itemIndex}`
                          }
                          ai="center"
                          gap="$1.5"
                          flexShrink={1}
                          minWidth={0}
                        >
                          <Token
                            size="xs"
                            borderRadius="$2"
                            mr="$0.5"
                            tokenImageUri={item.logoURI}
                          />
                          {item.title?.text ? (
                            <EarnText
                              text={item.title}
                              size="$bodyLgMedium"
                              flexShrink={1}
                            />
                          ) : null}
                        </XStack>
                      ))}
                    </YStack>
                  ) : null
                }
                actionIcon={cell.button}
                tooltip={cell.tooltip}
                type={cell.type}
              />
            ))}
          </XStack>
        </YStack>
      ) : null}
      <Divider />
    </>
  );
}

function AlertSection({ alerts }: { alerts?: IEarnAlert[] }) {
  return <EarnAlert alerts={alerts} />;
}

function RiskSection({ risk }: { risk?: IStakeEarnDetail['risk'] }) {
  return risk ? (
    <>
      <YStack gap="$6">
        <EarnText text={risk.title} size="$headingLg" />
        <YStack gap="$3">
          {risk.items?.map((item) => (
            <>
              <XStack ai="center" gap="$3" key={item.title.text}>
                <YStack flex={1} gap="$2">
                  <XStack ai="center" gap="$2">
                    <XStack
                      ai="center"
                      jc="center"
                      w="$6"
                      h="$6"
                      borderRadius="$1"
                    >
                      <EarnIcon
                        icon={item.icon}
                        size="$6"
                        color="$iconCaution"
                      />
                    </XStack>
                    <EarnText text={item.title} size="$bodyMdMedium" />
                  </XStack>
                  <EarnText
                    text={item.description}
                    size="$bodyMd"
                    color={item.description.color || '$textSubdued'}
                  />
                </YStack>
                <EarnActionIcon
                  title={item.title.text}
                  actionIcon={item.actionButton}
                />
              </XStack>

              {item.list?.length ? (
                <YStack gap="$1">
                  {item.list.map((i, indexOfList) => (
                    <XStack key={indexOfList} gap="$1">
                      <EarnIcon icon={i.icon} size="$4" color="$iconCaution" />
                      <EarnText
                        text={i.title}
                        size="$bodySm"
                        color="$textCaution"
                      />
                    </XStack>
                  ))}
                </YStack>
              ) : null}
            </>
          ))}
        </YStack>
      </YStack>
      <Divider />
    </>
  ) : null;
}

const DetailsPartComponent = ({
  detailInfo,
  tokenInfo,
  protocolInfo,
  isLoading,
  isError,
  keepSkeletonVisible,
  onRefresh,
  networkId,
  symbol,
  provider,
  vault,
  vaultName,
  logoURI,
  onShare,
  isMobileLayout,
  providerSubtitle,
  hasPortfolio,
  canRedeem,
  scrollToPortfolio,
  onRedeem,
  onActionSuccess,
  holding,
  holdingRedeem,
  onWideRedeem,
  campaignBonusCard,
}: {
  detailInfo: IStakeEarnDetail | undefined;
  tokenInfo?: IEarnTokenInfo;
  protocolInfo?: IProtocolInfo;
  isLoading: boolean;
  // the detail fetch for the current inputs ran and failed
  isError: boolean;
  keepSkeletonVisible: boolean;
  onRefresh: () => void;
  networkId: string;
  symbol: string;
  provider: string;
  vault?: string;
  vaultName?: string;
  logoURI?: string;
  onShare?: () => void;
  isMobileLayout?: boolean;
  providerSubtitle?: string;
  hasPortfolio?: boolean;
  // phone: whether the Portfolio rows may offer Redeem (page-level rule)
  canRedeem?: boolean;
  // phone: scroll the tabs into view once the page has loaded (OK-61377)
  scrollToPortfolio?: boolean;
  onRedeem?: () => void;
  // A claim, stake or withdraw broadcast from the Portfolio tab. Falls back
  // to onRefresh for callers that only have the plain reload.
  onActionSuccess?: () => void;
  // The holding as the My portfolio card shows it (product 10-14): the
  // phone's Portfolio tab, and the wide page's Investment (demo 10-29). The
  // phone's deposit row takes the footer's Redeem (product 10-15)
  holding?: IEarnPositionView;
  holdingRedeem?: IEarnHoldingRedeem;
  // wide: where the Investment rows' Redeem goes (the form's Withdraw)
  onWideRedeem?: IEarnPositionCardHandlers['onRedeem'];
  campaignBonusCard?: ReactNode;
}) => {
  const now = useMemo(() => Date.now(), []);
  const chartIdentity = JSON.stringify([networkId, symbol, provider, vault]);
  const [rangeSelection, setRangeSelection] = useState<{
    identity: string;
    range: IDesktopApyRange;
  }>(() => ({ identity: chartIdentity, range: '1y' }));
  if (rangeSelection.identity !== chartIdentity) {
    setRangeSelection({ identity: chartIdentity, range: '1y' });
  }
  const currentDesktopRange =
    rangeSelection.identity === chartIdentity ? rangeSelection.range : '1y';
  const handleDesktopRangeChange = useCallback(
    (range: IDesktopApyRange) =>
      setRangeSelection({ identity: chartIdentity, range }),
    [chartIdentity],
  );
  const rulesPresentation =
    getEarnProtocol(provider).getApyHistoryPresentation().rules;
  const { chartData, isChartLoading, isChartError, retryChart } =
    useEarnApyHistory({
      networkId,
      symbol,
      provider,
      vault,
      // After the details, as when the APY chart fetched its own: a page that
      // failed to load requests the history once Refresh brings them in.
      enabled: detailInfo !== undefined,
      reportChartErrors:
        platformEnv.isDesktop &&
        getEarnProtocol(provider).getApyHistoryPresentation().chart !==
          'fixed-income',
    });
  // The rules chart waits for the history once, then draws with or without it.
  const isApyHistoryLoading = isChartLoading !== false && !chartData;
  const bonusProgress = detailInfo?.bonusProgress;
  const showPortfolio = Boolean(hasPortfolio || bonusProgress);

  // The positions page's Manage lands on the position: once the page has
  // loaded with a Portfolio tab, scroll the tabs to the top of the view, once.
  // On iOS 26 the content runs under the translucent header, so the target
  // sits below it by the header's height.
  const { scrollViewRef, pageOffsetRef } = useScrollView();
  const headerHeight = useHeaderHeight();
  const tabsAnchorRef = useRef<ViewInstance>(null);
  const portfolioScrolledRef = useRef(false);
  const handleTabsLayout = useCallback(() => {
    if (
      !scrollToPortfolio ||
      !showPortfolio ||
      !detailInfo ||
      portfolioScrolledRef.current
    ) {
      return;
    }
    const scroller = scrollViewRef.current;
    const anchor = tabsAnchorRef.current;
    const scrollHost = scroller?.getNativeScrollRef?.();
    if (!scroller || !anchor || !scrollHost) {
      return;
    }
    portfolioScrolledRef.current = true;
    const topInset = platformEnv.isNativeIOS26Plus ? headerHeight : 0;
    // Measured against the viewport, so the current offset is added back.
    anchor.measureLayout(
      scrollHost,
      (_x, y) => {
        scroller.scrollTo({
          y: Math.max(y + pageOffsetRef.current.y - topInset, 0),
          animated: true,
        });
      },
      () => {},
    );
  }, [
    scrollToPortfolio,
    showPortfolio,
    detailInfo,
    scrollViewRef,
    pageOffsetRef,
    headerHeight,
  ]);

  // The sheet replaces the icon-button popup only when the server sent a
  // complete breakdown; otherwise the existing popup renders untouched. The
  // wide page splits its headline and opens the same breakdown (demo 10-29)
  const popupData =
    detailInfo?.apyDetail?.button?.type === 'popup'
      ? detailInfo.apyDetail.button.data
      : undefined;
  const yieldSheetData = isYieldSheetAvailable(popupData)
    ? popupData
    : undefined;

  const countDownAlert =
    detailInfo?.countDownAlert?.startTime &&
    detailInfo?.countDownAlert?.endTime &&
    now > detailInfo.countDownAlert.startTime &&
    detailInfo.countDownAlert.endTime > now ? (
      <YStack pb="$1">
        <CountDownCalendarAlert
          description={detailInfo.countDownAlert.description.text}
          descriptionTextProps={{
            color: detailInfo.countDownAlert.description.color,
            size: detailInfo.countDownAlert.description.size,
          }}
          effectiveTimeAt={detailInfo.countDownAlert.endTime}
        />
      </YStack>
    ) : null;

  if (isMobileLayout) {
    return (
      <YStack flex={6} gap="$5" px="$pagePadding">
        <PageFrame
          LoadingSkeleton={OverviewSkeleton}
          loading={
            isLoadingState({ result: detailInfo, isLoading }) ||
            keepSkeletonVisible
          }
          error={isError}
          onRefresh={onRefresh}
        >
          {detailInfo ? (
            <YStack gap="$8">
              {detailInfo.activityBanner ? (
                <ActivityBanner banner={detailInfo.activityBanner} />
              ) : null}
              <EarnPlatformBonusSection
                appearance="alert"
                platformBonus={detailInfo.platformBonus}
                protocolInfo={protocolInfo}
                tokenInfo={tokenInfo}
              />
              <YStack>
                <ProtocolHeader
                  symbol={symbol}
                  apyDetail={detailInfo.apyDetail}
                  tokenInfo={tokenInfo}
                  maturity={detailInfo.maturity}
                  maturityText={detailInfo.nums?.maturity}
                  providerSubtitle={providerSubtitle}
                  yieldSheetData={yieldSheetData}
                  portfolioProtocol={provider}
                />
                <ChartSection
                  provider={provider}
                  chartData={chartData}
                  isChartLoading={isChartLoading}
                  isChartError={isChartError}
                  onRetryChart={() => void retryChart()}
                  showTimeRangeControls
                  apyBreakdownItems={popupData?.items}
                />
                <ProtocolTipsSection protocolTips={detailInfo.protocolTips} />
              </YStack>
              {countDownAlert}
              <AlertSection alerts={detailInfo.alertsV2} />
              <View ref={tabsAnchorRef} onLayout={handleTabsLayout}>
                <MobileDetailTabs
                  hasPortfolio={showPortfolio}
                  portfolioContent={
                    bonusProgress ||
                    (detailInfo.mobilePortfolio &&
                      (detailInfo.mobilePortfolio.groups?.length ||
                        holding)) ? (
                      <PortfolioTab
                        portfolio={detailInfo.mobilePortfolio}
                        bonusProgress={bonusProgress}
                        networkId={networkId}
                        symbol={symbol}
                        provider={provider}
                        vault={detailInfo.protocol?.vault ?? vault}
                        onActionSuccess={onActionSuccess ?? onRefresh}
                        onRedeem={onRedeem}
                        canRedeem={canRedeem}
                        protocolInfo={protocolInfo}
                        tokenInfo={tokenInfo}
                        holding={holding}
                        holdingRedeem={holdingRedeem}
                      />
                    ) : null
                  }
                  infoContent={
                    <YStack gap="$8">
                      {/* mobileInfo is the phone-only copy of intro (Vault cell
                        swapped for Protocol) plus the new Token info block.
                        Falls back to intro when the server predates it. */}
                      <GridSection
                        data={
                          detailInfo.mobileInfo?.productInfo ?? detailInfo.intro
                        }
                      />
                      <GridSection data={detailInfo.mobileInfo?.tokenInfo} />
                      {rulesPresentation === 'maturity-chart' ? (
                        <PendleRulesSection
                          data={detailInfo.rules}
                          impliedApyHistory={chartData?.impliedApyHistory}
                          isHistoryLoading={isApyHistoryLoading}
                          maturityDate={detailInfo.maturity?.date}
                        />
                      ) : (
                        <GridSection data={detailInfo.rules} />
                      )}
                      <PeriodSection timeline={detailInfo.timeline} />
                      <GridSection data={detailInfo.performance} />
                      <ProtectionSection protection={detailInfo.protection} />
                      <RiskSection risk={detailInfo.risk} />
                    </YStack>
                  }
                  protocolContent={
                    hasProtocolIntroContent(detailInfo.protocolInfo) ? (
                      <ProtocolIntroSection
                        protocolInfo={detailInfo.protocolInfo}
                      />
                    ) : undefined
                  }
                />
              </View>
              <FAQSection faqs={detailInfo.faqs} tokenInfo={tokenInfo} />
            </YStack>
          ) : null}
        </PageFrame>
      </YStack>
    );
  }

  return (
    <YStack flex={6} gap="$5" px="$pagePadding">
      <DesktopProtocolDetailFrame
        loading={
          isLoadingState({ result: detailInfo, isLoading }) ||
          keepSkeletonVisible
        }
        error={isError}
        onRefresh={onRefresh}
        isVault={Boolean(vault || vaultName)}
        symbol={vaultName || symbol}
        logoURI={logoURI}
        networkId={networkId}
      >
        {detailInfo ? (
          <YStack gap="$8">
            <YStack>
              <YStack>
                <ProtocolHeader
                  symbol={symbol}
                  apyDetail={detailInfo.apyDetail}
                  tokenInfo={tokenInfo}
                  maturity={detailInfo.maturity}
                  maturityText={detailInfo.nums?.maturity}
                  onShare={onShare}
                  yieldSheetData={yieldSheetData}
                  apyFigureSize={
                    platformEnv.isDesktop ? '$heading5xl' : '$heading3xl'
                  }
                  portfolioProtocol={provider}
                  isDesktopDetail={Boolean(platformEnv.isDesktop)}
                  vaultName={vaultName}
                  vaultDescription={detailInfo.intro?.description}
                  networkId={networkId}
                />
                <ChartSection
                  provider={provider}
                  chartData={chartData}
                  isChartLoading={isChartLoading}
                  desktopRange={currentDesktopRange}
                  onDesktopRangeChange={handleDesktopRangeChange}
                  isChartError={isChartError}
                  onRetryChart={() => void retryChart()}
                  apyBreakdownItems={popupData?.items}
                />
                {/* Protocol Tips (OK-58972)：图表下方浅灰卡片，dashboard 配置 */}
                <ProtocolTipsSection
                  protocolTips={detailInfo.protocolTips}
                  filled
                />
              </YStack>
              {/* The holding, where the phone's Portfolio tab is: it eases
                  in when the positions read lands, with its own gap above,
                  so the page keeps its spacing without one */}
              <EasedSection>
                {holding ? (
                  <YStack pt="$8">
                    <DesktopInvestmentSection
                      holding={holding}
                      onRedeem={onWideRedeem}
                      onActionSuccess={onActionSuccess ?? onRefresh}
                    />
                  </YStack>
                ) : null}
              </EasedSection>
            </YStack>
            <EarnPlatformBonusSection
              appearance="alert"
              platformBonus={detailInfo.platformBonus}
              protocolInfo={protocolInfo}
              tokenInfo={tokenInfo}
            />
            {campaignBonusCard}
            <GridSection data={detailInfo.intro} />
            <ProtocolIntroSection protocolInfo={detailInfo.protocolInfo} />
            {rulesPresentation === 'maturity-chart' ? (
              <PendleRulesSection
                data={detailInfo.rules}
                impliedApyHistory={chartData?.impliedApyHistory}
                isHistoryLoading={isApyHistoryLoading}
                maturityDate={detailInfo.maturity?.date}
              />
            ) : (
              <GridSection data={detailInfo.rules} />
            )}
            {countDownAlert}
            <AlertSection alerts={detailInfo.alertsV2} />
            <PeriodSection timeline={detailInfo.timeline} />
            <GridSection data={detailInfo.performance} />
            <ProtectionSection protection={detailInfo.protection} />
            <RiskSection risk={detailInfo.risk} />
            <FAQSection
              faqs={detailInfo.faqs}
              tokenInfo={tokenInfo}
              desktopEarnLayout
            />
          </YStack>
        ) : null}
      </DesktopProtocolDetailFrame>
    </YStack>
  );
};

const DetailsPart = memo(DetailsPartComponent);

const ManagePositionPart = ({
  networkId,
  symbol,
  provider,
  vault,
  tokenImageUri,
  detailsUnavailable,
  accountId,
  indexedAccountId,
  suppressPlatformBonus,
  bonusCard,
  onCreateAddress,
  onStakeWithdrawSuccess,
  utm,
  tab,
  onTabChange,
  initialAmount,
  initialPayKey,
}: {
  networkId: string;
  symbol: string;
  provider: string;
  vault?: string;
  tokenImageUri?: string;
  detailsUnavailable?: boolean;
  accountId: string;
  indexedAccountId?: string;
  suppressPlatformBonus?: boolean;
  bonusCard?: ReactNode;
  onCreateAddress?: () => Promise<void>;
  onStakeWithdrawSuccess?: () => void;
  utm?: IEarnUtmParams;
  // From the Earn window's Details: the amount and Pay with token it had
  initialAmount?: string;
  initialPayKey?: string;
  // The page keeps the form's side, so the Investment rows' Redeem can turn
  // it to Withdraw (demo 10-29)
  tab?: 'deposit' | 'withdraw';
  onTabChange?: (tab: 'deposit' | 'withdraw') => void;
}) => {
  // The deposit side can be paid with another token the wallet holds. The
  // pick is kept here, so it survives a look at the Withdraw tab
  const [payKey, setPayKey] = useState(initialPayKey);
  const payWith = useMemo<IManagePositionPayWith>(
    () => ({ selectedKey: payKey, onSelectedKeyChange: setPayKey }),
    [payKey],
  );
  return (
    <YStack flex={4}>
      <YStack gap="$1.5" flex={1}>
        <ManagePositionContent
          showApyDetail={false}
          initialAmount={initialAmount}
          networkId={networkId}
          symbol={symbol}
          provider={provider}
          vault={vault}
          accountId={accountId}
          indexedAccountId={indexedAccountId}
          fallbackTokenImageUri={tokenImageUri}
          detailsUnavailable={detailsUnavailable}
          suppressPlatformBonus={suppressPlatformBonus}
          onCreateAddress={onCreateAddress}
          onStakeWithdrawSuccess={onStakeWithdrawSuccess}
          utm={utm}
          payWith={payWith}
          defaultTab={tab}
          onTabChange={onTabChange}
        />
        {bonusCard ? (
          // The form contributes 10 px of bottom padding and the stack 6 px.
          <YStack px="$5" pt="$1">
            {bonusCard}
          </YStack>
        ) : null}
      </YStack>
    </YStack>
  );
};

const EarnProtocolDetailsPage = ({ route }: { route: IRouteProps }) => {
  const intl = useIntl();
  const appNavigation = useAppNavigation();
  const { gtMd, gtSm } = useMedia();
  const isMobileLayout = useMobileDetailLayout();
  const { shareText } = useShare();
  const [devSettings] = useDevSettingsPersistAtom();
  const { activeAccount } = useActiveAccount({ num: 0 });
  const { indexedAccount } = activeAccount;
  const { selectedAccount } = useSelectedAccount({ num: 0 });
  const [keepSkeletonVisible, setKeepSkeletonVisible] = useState(false);

  // Parse route params, support both normal and share link routes
  const resolvedParams = useMemo<{
    networkId: string;
    symbol: string;
    provider: string;
    vault: string | undefined;
    vaultName?: string;
    logoURI?: string;
    scrollToPortfolio?: boolean;
    fromPortfolio?: boolean;
    utm?: IEarnUtmParams;
    amount?: string;
    payKey?: string;
  }>(() => {
    const routeParams = route.params as any;

    // Check if it is the new share link format
    if ('network' in routeParams) {
      // New format: /earn/:network/:symbol/:provider
      const {
        network,
        symbol: symbolParam,
        provider: providerParam,
        vault,
      } = routeParams;
      const networkId = EarnNetworkUtils.getNetworkIdByName(network);
      const symbol = normalizeToEarnSymbol(symbolParam);
      // Only use normalizeToEarnProvider for validation, keep provider lowercase for API calls
      const normalizedProvider = normalizeToEarnProvider(providerParam);

      if (!networkId) {
        throw new OneKeyLocalError(`Unknown network: ${String(network)}`);
      }
      if (!normalizedProvider) {
        throw new OneKeyLocalError(
          `Unknown provider: ${String(providerParam)}`,
        );
      }

      return {
        networkId,
        symbol,
        provider: normalizedProvider.toLowerCase(), // Keep lowercase for API consistency
        vault,
        utm: earnUtils.normalizeEarnUtmParams(routeParams),
      };
    }

    // Old format: normal navigation
    const {
      networkId,
      symbol,
      provider,
      vault,
      logoURI,
      scrollToPortfolio,
      amount,
      payKey,
    } = routeParams;

    return {
      networkId,
      symbol,
      provider,
      vault,
      vaultName: routeParams.vaultName,
      logoURI,
      scrollToPortfolio,
      fromPortfolio: routeParams.fromPortfolio === true,
      utm: earnUtils.normalizeEarnUtmParams(routeParams),
      amount,
      payKey,
    };
  }, [route.params]);

  // For cross-network: only use othersWalletAccountId (external wallets),
  // NEVER account?.id which is network-specific and will mismatch.
  const accountId = selectedAccount.othersWalletAccountId || '';
  const indexedAccountId =
    selectedAccount.indexedAccountId || indexedAccount?.id;
  const { networkId, symbol, provider, vault, logoURI, utm } = resolvedParams;
  const earnProtocol = useMemo(() => getEarnProtocol(provider), [provider]);
  const detailRedeemPolicy = earnProtocol.getDetailRedeemPolicy();
  const stakeAction = earnProtocol.getStakePresentation().action;
  const showWideCampaignBonus =
    gtMd &&
    (platformEnv.isDesktop || platformEnv.isWeb) &&
    earnUtils.isEtherFiProvider({ providerName: provider });
  const includeAccountContext = isMobileLayout || showWideCampaignBonus;

  const {
    detailInfo,
    rewardTokensSnapshot,
    tokenInfo,
    protocolInfo,
    isLoading,
    isError,
    refreshData,
    refreshAccount,
    retryDetail,
  } = useProtocolDetailData({
    accountId,
    networkId,
    indexedAccountId,
    symbol,
    provider,
    vault,
    includeAccountContext,
    validatePositionAccount:
      resolvedParams.fromPortfolio &&
      earnUtils.isPendleProvider({ providerName: provider }),
    revalidateOnFocus: showWideCampaignBonus,
  });
  const wideBonusProgress = showWideCampaignBonus
    ? detailInfo?.bonusProgress
    : undefined;
  const wideCampaignBonusCard = useMemo(
    () =>
      wideBonusProgress ? (
        <CampaignBonusCard
          key={[
            networkId,
            provider,
            symbol,
            vault,
            accountId,
            indexedAccountId,
            protocolInfo?.earnAccount?.accountAddress,
          ].join('|')}
          progress={wideBonusProgress}
          networkId={networkId}
        />
      ) : null,
    [
      wideBonusProgress,
      networkId,
      provider,
      symbol,
      vault,
      accountId,
      indexedAccountId,
      protocolInfo?.earnAccount?.accountAddress,
    ],
  );

  const providerSubtitle = useMemo(
    () =>
      isMobileLayout
        ? resolveProviderSubtitle({
            title: tokenInfo?.token?.symbol || symbol,
            providerDetailName: detailInfo?.protocol?.providerDetail?.name,
            protocolInfoDisplayName: pickProtocolInfoDisplayName(
              detailInfo?.protocolInfo,
            ),
            provider,
          })
        : undefined,
    [
      isMobileLayout,
      tokenInfo?.token?.symbol,
      symbol,
      detailInfo?.protocol?.providerDetail?.name,
      detailInfo?.protocolInfo,
      provider,
    ],
  );

  // The Portfolio tab's Balance and Rewards are the My portfolio card of
  // this holding (product 10-14): read from the card's cache, then the
  // holding's own positions scope each time the page itself reloads. The
  // wide page's Investment shows the same card (demo 10-29).
  const holdingIdentity = useMemo(
    () => ({
      networkId,
      provider,
      symbol,
      vault: detailInfo?.protocol?.vault ?? vault,
    }),
    [networkId, provider, symbol, detailInfo?.protocol?.vault, vault],
  );
  const {
    holding,
    actionableHolding,
    refresh: refreshHolding,
  } = useDetailHoldingPosition({
    identity: holdingIdentity,
    earnAccount: protocolInfo?.earnAccount,
    enabled: true,
  });
  useEffect(() => {
    if (detailInfo) {
      void refreshHolding();
    }
  }, [detailInfo, refreshHolding]);

  // The portfolio tab needs the account-scoped response, so it stays hidden
  // until the server says there is something to show. Falls back to the balance
  // when the server predates the mobile read model.
  const hasPortfolio = useMemo(() => {
    if (holding) {
      return true;
    }
    if (detailInfo?.mobilePortfolio) {
      return detailInfo.mobilePortfolio.hasPosition;
    }
    const balance = Number(tokenInfo?.balanceParsed ?? '0');
    return Number.isFinite(balance) && balance > 0;
  }, [holding, detailInfo?.mobilePortfolio, tokenInfo?.balanceParsed]);

  // A position, for the footer's Redeem, is principal in the protocol
  // (OK-64550): the Portfolio tab's Balance group, which holds the active
  // principal, redemptions in flight and matured principal to collect.
  // Rewards alone do not make one. A server without the read model falls back
  // to hasPortfolio's balance check.
  const hasDeposit = useMemo(() => {
    if (holding) {
      return holding.hasDeposit;
    }
    if (detailInfo?.mobilePortfolio) {
      return detailInfo.mobilePortfolio.groups.some(
        (group) => group.key === 'balance' && group.items.length > 0,
      );
    }
    return hasPortfolio;
  }, [holding, detailInfo?.mobilePortfolio, hasPortfolio]);

  useUnsupportedProtocol({
    detailInfo,
    appNavigation,
    setKeepSkeletonVisible,
  });

  useCheckEthenaKycStatus({
    provider,
    refreshEarnDetailData: refreshData,
  });

  const onCreateAddress = useCallback(async () => {
    await refreshAccount();
    await refreshData();
  }, [refreshAccount, refreshData]);

  // A refresh at broadcast reads the numbers before the chain has the
  // transaction, and nothing on this page polled history to refresh again
  // once it landed: a principal claim picked from the claim list (SOL, ETH,
  // Polygon) changes nothing server-side until then, so the claimable total
  // stayed stale (OK-63229). Track the position's pending transactions the
  // way the positions page does and reload once they clear. The wide layout
  // has its own activity indicator, so this stays phone-only.
  // One read after the clear is not always enough: a provider that answers
  // from its own index can still report the pre-transaction state. An
  // existing position gets one more read as a fallback. A vault with no
  // position keeps re-reading, since the Portfolio tab appearing is the only
  // sign the deposit has landed, and the timers go the moment it does. The
  // wide page's Investment reads the same way (demo 10-29): the form's own
  // indicator refreshes the form only.
  const hasPortfolioRef = useRef(hasPortfolio);
  hasPortfolioRef.current = hasPortfolio;
  const cancelSettleRefreshesRef = useRef<(() => void) | undefined>(undefined);
  const awaitingPortfolioRef = useRef(false);
  const cancelSettleRefreshes = useCallback(() => {
    cancelSettleRefreshesRef.current?.();
    cancelSettleRefreshesRef.current = undefined;
    awaitingPortfolioRef.current = false;
  }, []);
  const refreshUntilSettled = useCallback(() => {
    cancelSettleRefreshes();
    const hadPortfolio = hasPortfolioRef.current;
    awaitingPortfolioRef.current = !hadPortfolio;
    cancelSettleRefreshesRef.current = scheduleSettleRefreshes({
      refresh: () => {
        void refreshData();
      },
      offsetsMs: hadPortfolio
        ? DETAIL_BALANCE_SETTLE_REFRESH_OFFSETS_MS
        : DETAIL_PORTFOLIO_SETTLE_REFRESH_OFFSETS_MS,
    });
  }, [cancelSettleRefreshes, refreshData]);
  useEffect(() => {
    if (hasPortfolio && awaitingPortfolioRef.current) {
      cancelSettleRefreshes();
    }
  }, [hasPortfolio, cancelSettleRefreshes]);
  useEffect(() => cancelSettleRefreshes, [cancelSettleRefreshes]);
  const { refreshPending } = useStakingPendingTxs({
    accountId: protocolInfo?.earnAccount?.accountId,
    networkId,
    stakeTag: protocolInfo?.stakeTag,
    onRefresh: refreshUntilSettled,
  });
  useEarnServerOrderRefresh({
    accountId: protocolInfo?.earnAccount?.accountId,
    networkId,
    provider,
    vault: detailInfo?.protocol?.vault ?? vault,
    onRefresh: () => {
      void refreshData();
    },
  });

  // Every broadcast reloads the page at once and re-reads the local pending
  // list, so the poller picks the transaction up without waiting for focus.
  // Opened by the Earn window's Details: Back opens the window again
  const windowScope = useEarnWindowScope({
    accountId: protocolInfo?.earnAccount?.accountId,
    indexedAccountId: protocolInfo?.earnAccount?.account?.indexedAccountId,
    networkId,
  });
  useEarnWindowReturn(windowScope);
  const handleActionSuccess = useCallback(() => {
    void refreshData();
    void refreshPending();
  }, [refreshData, refreshPending]);

  // Claim, stake and withdraw refresh the page the moment their transaction
  // is broadcast, before the chain or the provider has seen it, so the numbers
  // came back unchanged until the page was reopened (OK-62888). Refresh again
  // once the local history marks a pending transaction confirmed. The history
  // poller reports a normal confirmation through LocalPendingTxConfirmed
  // (fetchAccountHistory); HistoryTxStatusChanged covers the other ways a
  // pending entry settles (a swap clearing it, a replacement transaction).
  // Refresh the holding in both layouts and the campaign bonus when present.
  useEffect(() => {
    const handleHistoryTxStatusChanged = () => {
      void refreshData();
    };
    const handleLocalPendingTxConfirmed = (
      payload: IAppEventBusPayload[EAppEventBusNames.LocalPendingTxConfirmed],
    ) => {
      if (payload.networkId === networkId) {
        void refreshData();
      }
    };
    appEventBus.on(
      EAppEventBusNames.HistoryTxStatusChanged,
      handleHistoryTxStatusChanged,
    );
    appEventBus.on(
      EAppEventBusNames.LocalPendingTxConfirmed,
      handleLocalPendingTxConfirmed,
    );
    return () => {
      appEventBus.off(
        EAppEventBusNames.HistoryTxStatusChanged,
        handleHistoryTxStatusChanged,
      );
      appEventBus.off(
        EAppEventBusNames.LocalPendingTxConfirmed,
        handleLocalPendingTxConfirmed,
      );
    };
  }, [networkId, refreshData]);

  // Use custom hook for breadcrumb management
  const { breadcrumbProps } = useProtocolDetailBreadcrumb({
    accountReady: activeAccount.ready,
    accountId,
    indexedAccountId,
    networkId,
    symbol,
    provider,
    tokenInfo,
  });

  // OK-59304: `tokenInfo` only exists once getProtocolDetailsV2 resolves, so
  // without the logo the entry list handed over the header would render the
  // placeholder icon on every entry and swap to the real logo on response.
  const headerTokenLogoURI = tokenInfo?.token?.logoURI ?? logoURI;
  // OK-59961: entries that carry no logoURI route param (a banner deep link)
  // have nothing to draw until getProtocolDetailsV2 resolves, so the header
  // rendered Token's placeholder coin and swapped in the real logo a beat
  // later. Skeleton it instead while the request is still in flight — gated on
  // isLoading rather than on the URI alone, so a token that genuinely has no
  // logo still falls back to the placeholder instead of pulsing forever.
  const isHeaderTokenLogoPending = !headerTokenLogoURI && isLoading;

  const pageTitle = useMemo(
    () => (
      <XStack gap="$3" ai="center">
        {isHeaderTokenLogoPending ? (
          // Matches Token size="md" (tokenImageSize $8) so nothing shifts
          <Skeleton w="$8" h="$8" radius="round" />
        ) : (
          <Token
            size="md"
            tokenImageUri={headerTokenLogoURI}
            symbol={earnUtils.getDisplaySymbol(tokenInfo?.token) || symbol}
          />
        )}
        <SizableText size="$headingXl" numberOfLines={1} flexShrink={1}>
          {/* The relabel only lands once the detail request resolves; until
              then the route's symbol stands in, which is what it renders for
              every token without a relabel anyway. */}
          {earnUtils.getDisplaySymbol(tokenInfo?.token) || symbol}
        </SizableText>
      </XStack>
    ),
    [symbol, tokenInfo?.token, headerTokenLogoURI, isHeaderTokenLogoPending],
  );

  const handleOpenManageModal = useCallback(
    (tab?: 'deposit' | 'withdraw') => {
      const protocolVault = detailInfo?.protocol?.vault ?? vault;
      appNavigation.pushModal(EModalRoutes.StakingModal, {
        screen: EModalStakingRoutes.ManagePosition,
        params: {
          networkId,
          symbol,
          provider,
          vault: protocolVault,
          tab,
          utm,
          tokenImageUri: tokenInfo?.token?.logoURI,
          // Redeem leaves this page for the modal; without this the balances
          // and rewards below would still show the pre-redeem numbers when it
          // pops back.
          onStakeWithdrawSuccess: handleActionSuccess,
        },
      });
    },
    [
      appNavigation,
      handleActionSuccess,
      detailInfo?.protocol?.vault,
      networkId,
      symbol,
      provider,
      vault,
      utm,
      tokenInfo?.token?.logoURI,
    ],
  );

  // Babylon, Stakefish SOL/ETH and Everstake SOL redeem per position, so the
  // server sends `withdrawOrder` instead of `withdraw`, and that one goes to the
  // position picker (WithdrawOptions), the way ManagePosition's own withdraw
  // tab hands it off. Everything else opens ManagePosition on the withdraw tab.
  const redeemAction = useMemo(
    () =>
      detailInfo?.actions?.find(
        (action) =>
          action.type === 'withdraw' || action.type === 'withdrawOrder',
      ),
    [detailInfo?.actions],
  );
  const handleOpenRedeem = useCallback(() => {
    const earnAccountId = protocolInfo?.earnAccount?.accountId;
    if (
      redeemAction?.type === 'withdrawOrder' &&
      earnAccountId &&
      protocolInfo
    ) {
      appNavigation.pushModal(EModalRoutes.StakingModal, {
        screen: EModalStakingRoutes.WithdrawOptions,
        params: {
          accountId: earnAccountId,
          networkId,
          protocolInfo,
          tokenInfo,
          symbol,
          provider,
          onSuccess: refreshData,
        },
      });
      return;
    }
    handleOpenManageModal('withdraw');
  }, [
    appNavigation,
    handleOpenManageModal,
    networkId,
    protocolInfo,
    provider,
    redeemAction?.type,
    refreshData,
    symbol,
    tokenInfo,
  ]);

  // Generate share URL
  const shareUrl = useMemo(() => {
    if (!symbol || !provider || !networkId) return undefined;
    const shareLink = EarnNavigation.generateEarnShareLink({
      networkId,
      symbol,
      provider,
      vault,
      isDevMode: devSettings.enabled,
    });
    return shareLink;
  }, [symbol, provider, networkId, vault, devSettings.enabled]);

  const handleShare = useCallback(() => {
    if (!shareUrl) return;
    void shareText(shareUrl);
  }, [shareUrl, shareText]);

  // Header right - show share button only on mobile
  const headerRight = useMemo(() => {
    if (gtMd || !shareUrl) return null;
    return (
      <IconButton
        testID="earn-header-right-icon-btn"
        icon="ShareOutline"
        variant="tertiary"
        onPress={handleShare}
      />
    );
  }, [gtMd, shareUrl, handleShare]);

  const isCustomProtocol = useMemo(() => {
    if (symbol.toUpperCase() === 'USDE') {
      return true;
    }

    return false;
  }, [symbol]);

  // A provider that hides its wide-layout actions (Native, Stakefish ATOM and
  // POL: meta.showActions false) sends none, which read as hold-to-earn here
  // and left the phone page with no way to redeem (OK-61377). With a position,
  // Redeem opens the manage page's withdraw tab, where the wide layout's
  // Manage goes; the Portfolio rows follow the same rule.
  const redeemWithoutActions = useMemo(
    () =>
      isMobileLayout &&
      !detailInfo?.actions &&
      !isCustomProtocol &&
      detailRedeemPolicy !== 'holding' &&
      hasPortfolio,
    [
      isMobileLayout,
      detailInfo?.actions,
      isCustomProtocol,
      detailRedeemPolicy,
      hasPortfolio,
    ],
  );
  const canRedeem =
    Boolean(detailInfo?.mobilePortfolio?.capabilities.redeem) ||
    redeemWithoutActions;

  const tabBarHeight = useScrollContentTabBarOffset();

  // Whether a Pendle market has passed its maturity, which turns Sell early
  // into Redeem and closes Buy. The detail response carries the flag on
  // servers that send `maturity`; before that it only had the date text,
  // and the positions read, which the card already keys on, says it.
  const isMatured =
    detailInfo?.maturity?.isMatured ??
    (holding ? positionMatured(holding.source) : undefined) ??
    false;

  // Per the design, Redeem shows once the user has a position and Deposit
  // stands alone before that (OK-64550): a Redeem with nothing to redeem
  // only ever sat there disabled. With a position, Redeem follows the
  // server's withdraw action, disabled when it cannot be used right now
  // (OK-62406), and Pendle's Sell early / Redeem follows the same rule. A
  // protocol whose actions carry no deposit/withdraw at all (hold-to-earn)
  // keeps the single primary button it always had. The footer and the
  // principal row of the Portfolio tab share this one Redeem (product 10-14:
  // both stay).
  const redeemControl = useMemo<IEarnHoldingRedeem | undefined>(() => {
    const etherFiManagedRedeem = getEtherFiManagedRedeem({
      provider,
      position:
        selectedAccount.othersWalletAccountId ||
        selectedAccount.indexedAccountId
          ? actionableHolding
          : undefined,
      actions: detailInfo?.actions,
    });
    const showRedeem =
      isMobileLayout &&
      hasDeposit &&
      (Boolean(redeemAction) ||
        detailRedeemPolicy === 'holding' ||
        redeemWithoutActions ||
        Boolean(etherFiManagedRedeem));
    if (!showRedeem) {
      return undefined;
    }
    // Named as the form it opens names it (demo 10-29)
    let labelId = ETranslations.global_withdraw;
    if (detailRedeemPolicy === 'holding') {
      labelId = isMatured
        ? ETranslations.earn_redeem
        : ETranslations.defi_sell_early;
    }
    return {
      label: intl.formatMessage({ id: labelId }),
      // Pendle sends no actions: its Redeem follows the holding's flag from
      // the positions read, the same the card greys on.
      disabled:
        detailRedeemPolicy === 'holding'
          ? !hasPortfolio || Boolean(holding?.source.earn.redeem?.disabled)
          : Boolean(redeemAction?.disabled ?? etherFiManagedRedeem?.disabled),
      onPress: handleOpenRedeem,
    };
  }, [
    intl,
    provider,
    isMobileLayout,
    hasDeposit,
    hasPortfolio,
    detailRedeemPolicy,
    holding?.source.earn.redeem?.disabled,
    actionableHolding,
    selectedAccount.othersWalletAccountId,
    selectedAccount.indexedAccountId,
    detailInfo?.actions,
    redeemAction,
    redeemWithoutActions,
    isMatured,
    handleOpenRedeem,
  ]);

  // Wide, the form beside the Investment rows is where a holding is
  // withdrawn: their Redeem turns it to Withdraw, where My portfolio's opens
  // the manage window. An order provider's picks its order first, as there
  // (demo 10-29)
  const [formTab, setFormTab] = useState<'deposit' | 'withdraw'>('deposit');
  const handleWideRedeem = useCallback(
    (_target: IEarnPositionManageTarget, { byOrder }: { byOrder: boolean }) => {
      const earnAccountId = protocolInfo?.earnAccount?.accountId;
      if (byOrder && earnAccountId && protocolInfo && tokenInfo) {
        appNavigation.pushModal(EModalRoutes.StakingModal, {
          screen: EModalStakingRoutes.WithdrawOptions,
          params: {
            accountId: earnAccountId,
            networkId,
            protocolInfo,
            tokenInfo,
            symbol,
            provider,
            onSuccess: handleActionSuccess,
          },
        });
        return;
      }
      setFormTab('withdraw');
    },
    [
      appNavigation,
      handleActionSuccess,
      networkId,
      protocolInfo,
      provider,
      symbol,
      tokenInfo,
    ],
  );

  const pageFooter = useMemo(() => {
    if (gtMd) {
      return null;
    }
    // The phone footer mirrors the server's actions, so until the response is
    // in there is nothing to mirror: a default Deposit rendered over the
    // loading skeleton and then swapped for the real pair once the page loaded.
    if (isMobileLayout && !detailInfo) {
      return null;
    }

    const isManageOnly = isCustomProtocol;
    // Pendle sells PT rather than redeeming it, so the footer reads Buy and
    // Sell early (Redeem once the market has matured). The server sends no
    // actions for Pendle (its wide layout has its own swap pair), so the rules
    // mirror the manage page's pair: no buying after maturity, no selling
    // without a position.
    const buttonText = isManageOnly
      ? intl.formatMessage({ id: ETranslations.global_manage })
      : intl.formatMessage({
          id:
            stakeAction === 'swap'
              ? ETranslations.global_buy
              : ETranslations.earn_deposit,
        });
    const onPress = isManageOnly
      ? () => handleOpenManageModal()
      : () => handleOpenManageModal('deposit');

    const depositAction = detailInfo?.actions?.find(
      (action) => action.type === 'deposit',
    );
    const depositDisabled =
      Boolean(depositAction?.disabled) ||
      !earnProtocol.canDepositAtMaturity({ matured: isMatured });

    return (
      <Page.Footer
        onConfirmText={buttonText}
        confirmButtonProps={{
          variant: 'primary',
          onPress,
          disabled: depositDisabled,
          mb: tabBarHeight,
        }}
        {...(redeemControl
          ? {
              onCancelText: redeemControl.label,
              cancelButtonProps: {
                variant: 'secondary',
                disabled: redeemControl.disabled,
                onPress: redeemControl.onPress,
                mb: tabBarHeight,
              },
            }
          : {})}
      />
    );
  }, [
    gtMd,
    intl,
    handleOpenManageModal,
    redeemControl,
    tabBarHeight,
    isCustomProtocol,
    isMobileLayout,
    detailInfo,
    stakeAction,
    earnProtocol,
    isMatured,
  ]);

  return (
    <EarnPageContainer
      pageTitle={pageTitle}
      breadcrumbProps={breadcrumbProps}
      sceneName={EAccountSelectorSceneName.home}
      tabRoute={ETabRoutes.Earn}
      showBackButton
      header={
        // Wide layouts only. The phone design drops this row and names the
        // provider in the token header instead, so `managers` is deliberately
        // not rendered there — ProtocolIntroSection reads protocolInfo alone
        // and never these records.
        isMobileLayout ? null : (
          <XStack ml={gtSm ? 'auto' : '0'} pr="$2" pt={gtSm ? undefined : '$4'}>
            <ManagersSection managers={detailInfo?.managers} noPadding />
          </XStack>
        )
      }
      customHeaderRightItems={headerRight}
      footer={pageFooter}
    >
      <XStack flexDirection={gtMd ? 'row' : 'column'}>
        {/* Wide, the details take what the form column leaves: 65% of the
            row, less where the form needs its least width */}
        <Stack
          w="100%"
          {...(gtMd ? { width: undefined, flex: 1, minWidth: 0 } : null)}
        >
          <DetailsPart
            detailInfo={detailInfo}
            tokenInfo={tokenInfo}
            protocolInfo={protocolInfo}
            isLoading={isLoading ?? false}
            isError={isError}
            keepSkeletonVisible={keepSkeletonVisible}
            onRefresh={retryDetail}
            onActionSuccess={handleActionSuccess}
            networkId={networkId}
            symbol={symbol}
            provider={provider}
            vault={vault}
            vaultName={resolvedParams.vaultName}
            logoURI={logoURI}
            onShare={gtMd ? handleShare : undefined}
            isMobileLayout={isMobileLayout}
            providerSubtitle={providerSubtitle}
            hasPortfolio={hasPortfolio}
            canRedeem={canRedeem}
            scrollToPortfolio={resolvedParams.scrollToPortfolio}
            onRedeem={handleOpenRedeem}
            holding={holding}
            holdingRedeem={redeemControl}
            onWideRedeem={handleWideRedeem}
            campaignBonusCard={
              platformEnv.isDesktop ? wideCampaignBonusCard : null
            }
          />
        </Stack>
        {gtMd ? (
          <StickyFormColumn>
            <EarnRewardTokensContext.Provider value={rewardTokensSnapshot}>
              <ManagePositionPart
                networkId={networkId}
                symbol={symbol}
                provider={provider}
                vault={vault}
                tokenImageUri={headerTokenLogoURI}
                detailsUnavailable={Boolean(
                  platformEnv.isDesktop && (isError || !detailInfo),
                )}
                accountId={accountId}
                indexedAccountId={indexedAccountId}
                suppressPlatformBonus={Boolean(detailInfo?.platformBonus)}
                bonusCard={platformEnv.isWeb ? wideCampaignBonusCard : null}
                onCreateAddress={onCreateAddress}
                onStakeWithdrawSuccess={handleActionSuccess}
                utm={utm}
                tab={formTab}
                onTabChange={setFormTab}
                initialAmount={resolvedParams.amount}
                initialPayKey={resolvedParams.payKey}
              />
            </EarnRewardTokensContext.Provider>
          </StickyFormColumn>
        ) : null}
        {/* The narrow web layout (this demo's phone width) only */}
        {!gtMd &&
        !platformEnv.isNative &&
        detailInfo &&
        protocolInfo?.earnAccount?.accountAddress ? (
          <WarmDepositPage
            networkId={networkId}
            symbol={symbol}
            providerName={provider}
            vault={detailInfo.protocol?.vault ?? vault}
          />
        ) : null}
      </XStack>
    </EarnPageContainer>
  );
};

type IRouteProps = RouteProp<
  ITabEarnParamList,
  ETabEarnRoutes.EarnProtocolDetails | ETabEarnRoutes.EarnProtocolDetailsShare
>;

function EarnProtocolDetailsPageWithProvider(props: { route: IRouteProps }) {
  return (
    <AccountSelectorProviderMirror
      config={{
        sceneName: EAccountSelectorSceneName.home,
        sceneUrl: '',
      }}
      enabledNum={[0]}
    >
      <EarnProviderMirror storeName={EJotaiContextStoreNames.earn}>
        <DiscoveryBrowserProviderMirror>
          <EarnProtocolDetailsPage {...props} />
        </DiscoveryBrowserProviderMirror>
      </EarnProviderMirror>
    </AccountSelectorProviderMirror>
  );
}

export default EarnProtocolDetailsPageWithProvider;
