import { memo, useCallback, useMemo, useState } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';
import Svg, { Circle } from 'react-native-svg';

import {
  ActionList,
  Button,
  DashText,
  Divider,
  Icon,
  Illustration,
  SegmentControl,
  SizableText,
  Skeleton,
  Stack,
  XStack,
  YStack,
  useTheme,
} from '@onekeyhq/components';
import type { ISegmentControlLabelState } from '@onekeyhq/components';
import { LightweightChart } from '@onekeyhq/kit/src/components/LightweightChart';
import { getChartColorWithAlpha } from '@onekeyhq/kit/src/components/LightweightChart/utils/chartColor';
import { Token } from '@onekeyhq/kit/src/components/Token';
import { useDeviceTimeZone } from '@onekeyhq/kit/src/hooks/useDeviceTimeZone';
import useFormatDate from '@onekeyhq/kit/src/hooks/useFormatDate';
import { deferHeavyWorkUntilUIIdle } from '@onekeyhq/kit/src/utils/deferHeavyWork';
import {
  usePerpsActiveAccountAtom,
  usePerpsActiveAccountMmrAtom,
  usePerpsComputedAccountValueAtom,
  useSpotPairDisplayMapAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import {
  formatChartUsdPrice,
  formatPerpsCompactUsd,
  formatPerpsUsd,
  getHyperliquidTokenImageUris,
  getHyperliquidTokenImageUrl,
  getPerpsValueColor,
  getSpotTokenDisplayName,
  isSpotInstrument,
  parseDexCoin,
} from '@onekeyhq/shared/src/utils/perpsUtils';
import type { IMarketTokenChart } from '@onekeyhq/shared/types/market';

import { usePerpUserFundingHistory } from '../../hooks/usePerpOrderInfoPanel';
import { usePerpsActivePositionsByAddress } from '../../hooks/usePerpsActivePositionsByAddress';
import { useShowDepositWithdrawModal } from '../../hooks/useShowDepositWithdrawModal';
import { PerpActionButton } from '../PerpActionButton';
import { usePerpDialogButtonSize } from '../PerpDialogLayout';

import { PerpFundingBreakdown } from './PerpFundingBreakdown';
import {
  buildFundingHistogramChartData,
  buildFundingNetSummary,
  computeAccountHealthRisk,
  resolveFundingHistogramStyle,
} from './portfolioStats';
import {
  type IPortfolioChartType,
  type IPortfolioPnlType,
  type IPortfolioTimePeriod,
  usePerpPortfolioData,
} from './usePerpPortfolioData';

import type { BaselineSeriesPartialOptions } from 'lightweight-charts';

interface IPerpPortfolioContentProps {
  isMobile?: boolean;
  initialChartType?: IPortfolioChartType;
  initialTimePeriod?: IPortfolioTimePeriod;
  onStartTrading?: () => void;
}

const WIN_RATE_TOOLTIP_MAP: Record<IPortfolioTimePeriod, ETranslations> = {
  day: ETranslations.perp_portfolio_win_rate_tooltip_day__desc,
  week: ETranslations.perp_portfolio_win_rate_tooltip_week__desc,
  month: ETranslations.perp_portfolio_win_rate_tooltip_month__desc,
  allTime: ETranslations.perp_portfolio_win_rate_tooltip_all_time__desc,
};

const MOBILE_TIME_PERIOD_ITEM_MIN_WIDTH = 30;

// Time period and chart type options are built inside the component using intl

function formatPercent(value: number | null | undefined): string {
  if (value === null || value === undefined) return '--';
  return `${new BigNumber(value).toFixed(1)}%`;
}

function SectionBlock({
  children,
  gap,
}: {
  children: React.ReactNode;
  gap?: '$3' | '$3.5';
}) {
  return (
    <YStack bg="$bgSubdued" borderRadius="$3" p="$3.5" gap={gap ?? '$3.5'}>
      {children}
    </YStack>
  );
}

function SectionLabel({ children }: { children: string }) {
  return (
    <SizableText
      size="$bodyXs"
      color="$textDisabled"
      textTransform="uppercase"
      letterSpacing={1.2}
    >
      {children}
    </SizableText>
  );
}

const GAUGE_SAFE_THRESHOLD = 40;
const GAUGE_CAUTION_THRESHOLD = 70;
const COLOR_SAFE = '#30a46c';
const COLOR_CAUTION = '#eab308';
const COLOR_DANGER = '#e5484d';
const MAX_LEVERAGE_GAUGE = 20;
const CHART_HEIGHT_DESKTOP = 480;
const CHART_HEIGHT_MOBILE = 260;
const PORTFOLIO_CONTENT_HEIGHT_DESKTOP = 608;
const HOVER_TOOLTIP_WIDTH = 148;
const CHART_PRICE_SCALE_MARGINS = { top: 0.12, bottom: 0.12 };
const CHART_PRICE_SCALE_MARGINS_MOBILE = { top: 0.06, bottom: 0.12 };
const FUNDING_CHART_PRICE_SCALE_MARGINS = { top: 0.16, bottom: 0.16 };
const FUNDING_CHART_PRICE_SCALE_MARGINS_MOBILE = {
  top: 0.12,
  bottom: 0.14,
};
const CHART_AREA_FILL_ALPHA = 0.1;
const PORTFOLIO_GRID_LINE_STYLE = 2;

type IPortfolioPalette = {
  positive: string;
  negative: string;
  caution: string;
};

function gaugeColor(pct: number, palette: IPortfolioPalette): string {
  if (pct <= GAUGE_SAFE_THRESHOLD) return palette.positive;
  if (pct <= GAUGE_CAUTION_THRESHOLD) return COLOR_CAUTION;
  return palette.negative;
}

// Margin Used gauge: green/yellow only (no red — high utilization ≠ liquidation risk)
function marginUsedGaugeColor(pct: number, palette: IPortfolioPalette): string {
  if (pct <= GAUGE_SAFE_THRESHOLD) return palette.positive;
  return COLOR_CAUTION;
}

// Composite risk score: MMR×3 + Leverage×2 + MarginUsed×1
function getAccountHealthColor(
  level: 'safe' | 'caution' | 'danger',
  palette: IPortfolioPalette,
) {
  if (level === 'danger') return palette.negative;
  if (level === 'caution') return palette.caution;
  return palette.positive;
}

function getAccountHealthTextColor(level: 'safe' | 'caution' | 'danger') {
  if (level === 'danger') return COLOR_DANGER;
  if (level === 'caution') return COLOR_CAUTION;
  return COLOR_SAFE;
}

function SemiCircleGauge({
  percentage,
  label,
  labelNode,
  value,
  size = 72,
  strokeWidth = 5,
  color,
}: {
  percentage: number;
  label: string;
  labelNode?: React.ReactNode;
  value: string;
  size?: number;
  strokeWidth?: number;
  color?: string;
}) {
  const theme = useTheme();
  const arcColor = color ?? theme.bgAccent?.val ?? '#31E72F';
  const trackColor = theme.bgStrong?.val ?? '#333';

  const radius = (size - strokeWidth) / 2;
  // Semi-circle: half the circumference
  const semiCircumference = Math.PI * radius;
  const clamped = Math.min(Math.max(percentage, 0), 100);
  const offset = semiCircumference * (1 - clamped / 100);
  const center = size / 2;

  return (
    <YStack alignItems="center" gap="$0.5">
      <XStack position="relative" width={size} height={size / 2 + strokeWidth}>
        <Svg width={size} height={size / 2 + strokeWidth}>
          {/* Track (semi-circle) */}
          <Circle
            cx={center}
            cy={center}
            r={radius}
            stroke={trackColor}
            strokeWidth={strokeWidth}
            fill="none"
            strokeDasharray={`${semiCircumference}, ${semiCircumference * 2}`}
            transform={`rotate(180, ${center}, ${center})`}
          />
          {/* Progress arc */}
          <Circle
            cx={center}
            cy={center}
            r={radius}
            stroke={arcColor}
            strokeWidth={strokeWidth}
            fill="none"
            strokeDasharray={`${semiCircumference}, ${semiCircumference * 2}`}
            strokeDashoffset={offset}
            strokeLinecap="round"
            transform={`rotate(180, ${center}, ${center})`}
          />
        </Svg>
        {/* Center value */}
        <YStack
          position="absolute"
          left={0}
          right={0}
          bottom={strokeWidth / 2}
          alignItems="center"
        >
          <SizableText size="$bodySmMedium" color="$text" numberOfLines={1}>
            {value}
          </SizableText>
        </YStack>
      </XStack>
      {labelNode ?? (
        <SizableText
          size="$bodyXs"
          color="$textDisabled"
          textTransform="uppercase"
          letterSpacing={0.8}
        >
          {label}
        </SizableText>
      )}
    </YStack>
  );
}

function PerpPortfolioContentComponent({
  onStartTrading,
  isMobile = false,
  initialChartType = 'accountValue',
  initialTimePeriod = 'month',
}: IPerpPortfolioContentProps) {
  const intl = useIntl();
  const dialogButtonSize = usePerpDialogButtonSize();
  const { formatDate } = useFormatDate();
  const theme = useTheme();
  const timeZone = useDeviceTimeZone();
  const { showDepositWithdrawModal, isDepositDisabled } =
    useShowDepositWithdrawModal('portfolio');
  const portfolioPalette = useMemo(
    () => ({
      positive: theme.bgAccent?.val ?? '#31E72F',
      negative: theme.bgCriticalStrong?.val ?? '#EF4444',
      caution: COLOR_CAUTION,
    }),
    [theme.bgAccent?.val, theme.bgCriticalStrong?.val],
  );

  const timePeriodOptions = useMemo(
    () => [
      {
        label: intl.formatMessage({
          id: ETranslations.perp_portfolio_period_1d,
        }),
        value: 'day' as IPortfolioTimePeriod,
      },
      {
        label: intl.formatMessage({
          id: ETranslations.perp_portfolio_period_1w,
        }),
        value: 'week' as IPortfolioTimePeriod,
      },
      {
        label: intl.formatMessage({
          id: ETranslations.perp_portfolio_period_1m,
        }),
        value: 'month' as IPortfolioTimePeriod,
      },
      {
        label: intl.formatMessage({
          id: ETranslations.perp_portfolio_period_all,
        }),
        value: 'allTime' as IPortfolioTimePeriod,
      },
    ],
    [intl],
  );
  const chartTypeOptions = useMemo(
    () => [
      {
        label: intl.formatMessage({
          id: ETranslations.perp_portfolio_chart_type_value,
        }),
        value: 'accountValue' as IPortfolioChartType,
      },
      {
        label: intl.formatMessage({
          id: ETranslations.perp_portfolio_chart_type_pnl,
        }),
        value: 'pnl' as IPortfolioChartType,
      },
      {
        label: intl.formatMessage({
          id: ETranslations.perp_portfolio_chart_type_funding,
        }),
        value: 'funding' as IPortfolioChartType,
      },
    ],
    [intl],
  );
  const pnlTypeOptions = useMemo(() => {
    const allLabel = intl.formatMessage({
      id: ETranslations.global_all,
    });
    const perpsLabel = intl.formatMessage({
      id: ETranslations.global_perp,
    });
    const spotLabel = intl.formatMessage({
      id: ETranslations.dexmarket_spot,
    });
    return [
      {
        label: allLabel,
        value: 'all' as IPortfolioPnlType,
      },
      {
        label: perpsLabel,
        value: 'perps' as IPortfolioPnlType,
      },
      {
        label: spotLabel,
        value: 'spot' as IPortfolioPnlType,
      },
    ];
  }, [intl]);
  const [activeAccount] = usePerpsActiveAccountAtom();
  const [mmrData] = usePerpsActiveAccountMmrAtom();
  const positionsLength = usePerpsActivePositionsByAddress(
    activeAccount?.accountAddress,
  ).length;

  const [timePeriod, setTimePeriod] =
    useState<IPortfolioTimePeriod>(initialTimePeriod);
  const [chartType, setChartType] =
    useState<IPortfolioChartType>(initialChartType);
  const [pnlType, setPnlType] = useState<IPortfolioPnlType>('all');
  const handlePnlTypeChange = useCallback(
    (nextPnlType: IPortfolioPnlType) => {
      if (nextPnlType === pnlType) return;
      if (platformEnv.isNative) {
        void deferHeavyWorkUntilUIIdle({ minFrames: 1 }).then(() => {
          setPnlType(nextPnlType);
        });
        return;
      }
      setPnlType(nextPnlType);
    },
    [pnlType],
  );
  const selectedPnlTypeLabel = useMemo(
    () =>
      pnlTypeOptions.find((item) => item.value === pnlType)?.label ??
      intl.formatMessage({
        id: ETranslations.perp_portfolio_chart_type_pnl,
      }),
    [intl, pnlType, pnlTypeOptions],
  );
  const pnlTypeActionItems = useMemo(
    () =>
      pnlTypeOptions.map((option) => ({
        label: option.label,
        onPress: () => {
          handlePnlTypeChange(option.value);
        },
        extra:
          option.value === pnlType ? (
            <Icon name="CheckLargeOutline" size="$5" color="$iconActive" />
          ) : undefined,
      })),
    [handlePnlTypeChange, pnlType, pnlTypeOptions],
  );
  const mobileChartTypeOptions = useMemo(
    () =>
      chartTypeOptions.map((option) => ({
        ...option,
        label: ({ color }: ISegmentControlLabelState) => (
          <XStack height={20} alignItems="center" justifyContent="center">
            <SizableText
              size="$bodySmMedium"
              color={color}
              textAlign="center"
              numberOfLines={1}
            >
              {option.label}
            </SizableText>
          </XStack>
        ),
      })),
    [chartTypeOptions],
  );
  const mobileTimePeriodOptions = useMemo(
    () =>
      timePeriodOptions.map((option) => ({
        ...option,
        label: (
          <XStack
            height={20}
            minWidth={MOBILE_TIME_PERIOD_ITEM_MIN_WIDTH}
            alignItems="center"
            justifyContent="center"
          >
            <SizableText
              size="$bodySmMedium"
              color={timePeriod === option.value ? '$text' : '$textSubdued'}
              textAlign="center"
              numberOfLines={1}
            >
              {option.label}
            </SizableText>
          </XStack>
        ),
      })),
    [timePeriod, timePeriodOptions],
  );

  const [hoverData, setHoverData] = useState<{
    time: number;
    price: number;
    x: number;
    y: number;
  } | null>(null);
  const [containerSize, setContainerSize] = useState({ width: 0, height: 0 });
  const [tooltipHeight, setTooltipHeight] = useState(64);
  const tooltipWidth = Math.min(
    HOVER_TOOLTIP_WIDTH,
    Math.max(0, containerSize.width - 16),
  );
  const isPnl = chartType === 'pnl';
  const isFunding = chartType === 'funding';
  const activityType: IPortfolioPnlType = chartType === 'pnl' ? pnlType : 'all';

  const {
    chartData,
    fillsStats,
    netDeposits,
    accountSummary,
    pnlTotals,
    isLoading: isPortfolioLoading,
  } = usePerpPortfolioData(timePeriod, activityType);
  const {
    records: fundingHistory,
    isError: isFundingHistoryError,
    isLoading: isFundingHistoryLoading,
    refresh: refreshFundingHistory,
  } = usePerpUserFundingHistory({ isActive: isFunding });
  const handleRetryFundingHistory = useCallback(() => {
    void refreshFundingHistory();
  }, [refreshFundingHistory]);
  const fundingHistogram = useMemo(
    () =>
      buildFundingHistogramChartData({
        records: fundingHistory,
        timePeriod,
      }),
    [fundingHistory, timePeriod],
  );
  const fundingNetSummary = useMemo(
    () => buildFundingNetSummary({ records: fundingHistory }),
    [fundingHistory],
  );
  const isChartLoading = isFunding
    ? isFundingHistoryLoading
    : isPortfolioLoading;
  const [computedValue] = usePerpsComputedAccountValueAtom();
  const [spotPairDisplayMap] = useSpotPairDisplayMapAtom();

  const chartSeriesData = useMemo((): IMarketTokenChart => {
    if (isFunding) return fundingHistogram;
    if (!chartData) return [];
    if (chartType === 'accountValue') return chartData.accountValueHistory;
    if (pnlType === 'perps') return chartData.perpsPnlHistory;
    if (pnlType === 'spot') return chartData.nonPerpsPnlHistory;
    return chartData.pnlHistory;
  }, [chartData, chartType, fundingHistogram, isFunding, pnlType]);
  const showFundingEmptyState =
    !isChartLoading &&
    !isFundingHistoryError &&
    isFunding &&
    chartSeriesData.length === 0;
  const showFundingErrorState =
    !isChartLoading && isFunding && isFundingHistoryError;

  const accountValue = formatPerpsUsd(
    parseFloat(computedValue?.accountValue ?? '0'),
  );
  const withdrawable = formatPerpsUsd(
    parseFloat(computedValue?.withdrawable ?? '0'),
  );

  const unrealizedPnlRaw = parseFloat(
    accountSummary?.totalUnrealizedPnl ?? '0',
  );
  const unrealizedPnl = formatPerpsUsd(unrealizedPnlRaw, true);
  const unrealizedColor = getPerpsValueColor(unrealizedPnlRaw);

  let fallbackPnlVal = fillsStats.realizedPnl;
  if (chartType === 'pnl') {
    if (pnlType === 'perps') {
      fallbackPnlVal = fillsStats.realizedPnl - fillsStats.spotRealizedPnl;
    } else if (pnlType === 'spot') {
      fallbackPnlVal = fillsStats.spotRealizedPnl;
    }
  }
  const selectedPnlVal =
    chartType === 'pnl' ? pnlTotals[pnlType] : pnlTotals.all;
  const totalPnlVal = selectedPnlVal ?? fallbackPnlVal;
  const realizedPnl = formatPerpsUsd(totalPnlVal, true);
  const realizedColor = getPerpsValueColor(totalPnlVal);
  const allTimeNetFunding = isFundingHistoryError
    ? '--'
    : formatPerpsUsd(fundingNetSummary.netAllTime, true);
  const allTimeNetFundingColor = isFundingHistoryError
    ? ('$textSubdued' as const)
    : getPerpsValueColor(fundingNetSummary.netAllTime);
  const netFunding24h = isFundingHistoryError
    ? '--'
    : formatPerpsUsd(fundingNetSummary.net24h, true);
  const netFunding24hColor = isFundingHistoryError
    ? ('$textSubdued' as const)
    : getPerpsValueColor(fundingNetSummary.net24h);
  const netFunding7d = isFundingHistoryError
    ? '--'
    : formatPerpsUsd(fundingNetSummary.net7d, true);
  const netFunding7dColor = isFundingHistoryError
    ? ('$textSubdued' as const)
    : getPerpsValueColor(fundingNetSummary.net7d);
  const totalPnlTooltip = intl.formatMessage({
    id: ETranslations.perp_portfolio_total_pnl_tooltip__desc,
  });
  const winRateTooltip = intl.formatMessage({
    id: WIN_RATE_TOOLTIP_MAP[timePeriod],
  });

  const vlm = useMemo(() => {
    if (activityType !== 'all') {
      if (fillsStats.totalTrades > 0) {
        return formatPerpsCompactUsd(fillsStats.volumeUsd);
      }
      return '--';
    }
    if (chartData?.vlm) {
      return formatPerpsCompactUsd(parseFloat(chartData.vlm));
    }
    return '--';
  }, [
    activityType,
    chartData?.vlm,
    fillsStats.totalTrades,
    fillsStats.volumeUsd,
  ]);

  const winRateVal =
    fillsStats.winRate !== null ? formatPercent(fillsStats.winRate) : '--';
  const winRateClr = getPerpsValueColor(
    fillsStats.winRate !== null ? fillsStats.winRate - 50 : null,
  );

  const mostTradedTokenDisplayName = useMemo(() => {
    const coin = fillsStats.mostTraded;
    if (!coin) return null;

    if (isSpotInstrument(coin)) {
      const mapped = spotPairDisplayMap[coin];
      if (mapped) return mapped;
      if (coin.includes('/')) {
        const [baseName] = coin.split('/');
        return getSpotTokenDisplayName(baseName);
      }
    }

    return parseDexCoin(coin).displayName;
  }, [fillsStats.mostTraded, spotPairDisplayMap]);

  // Account Health computed values
  const healthEquity = parseFloat(computedValue?.accountHealthEquityUsd ?? '0');
  const leverageRaw = useMemo(() => {
    const ntlPos = parseFloat(accountSummary?.totalNtlPos ?? '0');
    if (healthEquity <= 0) return healthEquity < 0 ? MAX_LEVERAGE_GAUGE : 0;
    return Math.abs(ntlPos) / healthEquity;
  }, [accountSummary?.totalNtlPos, healthEquity]);
  const leverageText = leverageRaw > 0 ? `${leverageRaw.toFixed(2)}x` : '--';
  const leverageGaugePct = Math.min(
    (leverageRaw / MAX_LEVERAGE_GAUGE) * 100,
    100,
  );

  const marginUsedRaw = parseFloat(accountSummary?.totalMarginUsed ?? '0');
  const marginUsedText = formatPerpsCompactUsd(marginUsedRaw);
  const marginUsedGaugePct =
    healthEquity > 0 ? (marginUsedRaw / healthEquity) * 100 : 0;

  const marginPercentRaw = parseFloat(mmrData?.mmrPercent ?? '0');
  const marginPercentText = mmrData?.mmrPercent
    ? `${mmrData.mmrPercent}%`
    : '--';

  const hasPosition =
    leverageRaw > 0 || marginUsedRaw > 0 || marginPercentRaw > 0;

  const accountHealthRisk = useMemo(
    () =>
      computeAccountHealthRisk(
        mmrData?.mmrPercent ? marginPercentRaw : null,
        leverageRaw,
        marginUsedGaugePct,
      ),
    [mmrData?.mmrPercent, marginPercentRaw, leverageRaw, marginUsedGaugePct],
  );
  const accountHealthColor = getAccountHealthColor(
    accountHealthRisk.level,
    portfolioPalette,
  );
  const accountHealthTextColor = getAccountHealthTextColor(
    accountHealthRisk.level,
  );
  const accountHealthText = useMemo(() => {
    switch (accountHealthRisk.level) {
      case 'danger':
        return intl.formatMessage({
          id: ETranslations.perp_portfolio_health_status_high_risk,
        });
      case 'caution':
        return intl.formatMessage({
          id: ETranslations.perp_portfolio_health_status_moderate,
        });
      default:
        return intl.formatMessage({
          id: ETranslations.perp_portfolio_health_status_healthy,
        });
    }
  }, [accountHealthRisk.level, intl]);

  const handleTimePeriodChange = useCallback(
    (v: string | number) => setTimePeriod(v as IPortfolioTimePeriod),
    [],
  );
  const handleChartTypeChange = useCallback(
    (v: string | number) => setChartType(v as IPortfolioChartType),
    [],
  );

  const handleHover = useCallback(
    ({
      time,
      price,
      x,
      y,
    }: {
      time?: number;
      price?: number;
      x?: number;
      y?: number;
    }) => {
      if (
        time !== undefined &&
        price !== undefined &&
        x !== undefined &&
        y !== undefined
      ) {
        setHoverData({ time, price, x, y });
      } else {
        setHoverData(null);
      }
    },
    [],
  );

  const tooltipPosition = useMemo(() => {
    if (!hoverData || !tooltipWidth) return null;
    const W = tooltipWidth;
    const OFFSET = 10;
    const EDGE = 8;
    const isLeft = hoverData.x < containerSize.width / 2;
    const tx = isLeft ? 0 : -W;
    const desired = isLeft ? hoverData.x + OFFSET : hoverData.x - OFFSET;
    const clamped = Math.min(
      Math.max(desired + tx, EDGE),
      containerSize.width - W - EDGE,
    );
    return {
      left: clamped - tx,
      translateX: tx,
      top: Math.max(
        EDGE,
        Math.min(
          hoverData.y - tooltipHeight,
          containerSize.height - tooltipHeight - EDGE,
        ),
      ),
    };
  }, [hoverData, containerSize, tooltipWidth, tooltipHeight]);

  const formatHoverDate = useCallback(
    (ts: number) =>
      formatDate(new Date(ts * 1000), {
        hideYear: true,
        hideSeconds: true,
        timeZone,
      }),
    [formatDate, timeZone],
  );

  // ─── Chart ──────────────────────────────────────────────────────────────────
  const chartHeight = isMobile ? CHART_HEIGHT_MOBILE : CHART_HEIGHT_DESKTOP;
  let chartTooltipLabel = selectedPnlTypeLabel;
  if (isFunding) {
    chartTooltipLabel = intl.formatMessage({
      id: ETranslations.perp_portfolio_funding_net__label,
    });
  } else if (chartType === 'accountValue') {
    chartTooltipLabel = intl.formatMessage({
      id: ETranslations.perp_portfolio_chart_type_value,
    });
  }

  const baselineOptions = useMemo(
    (): BaselineSeriesPartialOptions => ({
      baseValue: { type: 'price', price: 0 },
      topLineColor: portfolioPalette.positive,
      topFillColor1: getChartColorWithAlpha(
        portfolioPalette.positive,
        CHART_AREA_FILL_ALPHA,
      ),
      topFillColor2: getChartColorWithAlpha(
        portfolioPalette.positive,
        CHART_AREA_FILL_ALPHA,
      ),
      bottomLineColor: portfolioPalette.negative,
      bottomFillColor1: getChartColorWithAlpha(
        portfolioPalette.negative,
        CHART_AREA_FILL_ALPHA,
      ),
      bottomFillColor2: getChartColorWithAlpha(
        portfolioPalette.negative,
        CHART_AREA_FILL_ALPHA,
      ),
    }),
    [portfolioPalette.negative, portfolioPalette.positive],
  );
  const fundingHistogramStyle = useMemo(
    () =>
      resolveFundingHistogramStyle({
        chartData: isFunding ? chartSeriesData : [],
        isMobile,
      }),
    [chartSeriesData, isFunding, isMobile],
  );
  const fundingHistogramOptions = useMemo(
    () => ({
      positiveColor: portfolioPalette.positive,
      negativeColor: portfolioPalette.negative,
      base: 0,
      ...fundingHistogramStyle,
    }),
    [
      fundingHistogramStyle,
      portfolioPalette.negative,
      portfolioPalette.positive,
    ],
  );
  const portfolioGridLineColor = useMemo(
    () => getChartColorWithAlpha(theme.borderSubdued?.val ?? '#3D3D41', 1),
    [theme.borderSubdued?.val],
  );
  const fundingZeroReferenceLine = useMemo(
    () => ({
      price: 0,
      color: getChartColorWithAlpha(
        theme.borderStrong?.val ?? theme.borderSubdued?.val ?? '#5B5B60',
        0.78,
      ),
      lineWidth: 1 as const,
      lineStyle: 'dashed' as const,
      axisLabelVisible: false,
    }),
    [theme.borderStrong?.val, theme.borderSubdued?.val],
  );
  let portfolioChartSeriesType: 'baseline' | 'dotted-area' | 'histogram' =
    'dotted-area';
  if (isPnl) portfolioChartSeriesType = 'baseline';
  if (isFunding) portfolioChartSeriesType = 'histogram';
  let portfolioChartPriceScaleMargins = isMobile
    ? CHART_PRICE_SCALE_MARGINS_MOBILE
    : CHART_PRICE_SCALE_MARGINS;
  if (isFunding) {
    portfolioChartPriceScaleMargins = isMobile
      ? FUNDING_CHART_PRICE_SCALE_MARGINS_MOBILE
      : FUNDING_CHART_PRICE_SCALE_MARGINS;
  }

  const pnlTypeSelectorTrigger = (
    <XStack
      testID="perp-portfolio-pnl-type-selector"
      alignItems="center"
      gap="$1"
      py="$1"
      userSelect="none"
      cursor="pointer"
    >
      <SizableText
        size={isMobile ? '$bodySmMedium' : '$bodyMdMedium'}
        color="$text"
        numberOfLines={1}
        maxWidth={isMobile ? '$24' : undefined}
      >
        {selectedPnlTypeLabel}
      </SizableText>
      <Icon name="ChevronDownSmallOutline" size="$5" color="$iconSubdued" />
    </XStack>
  );

  let pnlTypeSelector: React.ReactNode = null;
  if (isPnl) {
    pnlTypeSelector = (
      <ActionList
        title={intl.formatMessage({
          id: ETranslations.perp_portfolio_chart_type_pnl,
        })}
        placement="bottom-start"
        items={pnlTypeActionItems}
        floatingPanelProps={{ width: '$48' }}
        renderTrigger={pnlTypeSelectorTrigger}
      />
    );
  }

  const chartPanel = (
    <YStack flex={1} gap="$3">
      {/* Controls */}
      {isMobile ? (
        <XStack alignItems="center" gap="$2" flexWrap="wrap">
          <SegmentControl
            testID="perp-portfolio-chart-type-selector"
            h={28}
            value={chartType}
            onChange={handleChartTypeChange}
            options={mobileChartTypeOptions}
            segmentControlItemStyleProps={{
              px: '$2.5',
              py: '$0.5',
            }}
          />
          {pnlTypeSelector}
        </XStack>
      ) : (
        <YStack gap="$2">
          <XStack
            justifyContent="space-between"
            alignItems="center"
            gap="$2"
            flexWrap="wrap"
          >
            <XStack alignItems="center" gap="$3">
              <SegmentControl
                testID="perp-portfolio-chart-type-selector"
                value={chartType}
                onChange={handleChartTypeChange}
                options={chartTypeOptions}
              />
              {pnlTypeSelector}
            </XStack>
            <SegmentControl
              testID="perp-portfolio-time-period-presets"
              h={32}
              value={timePeriod}
              onChange={handleTimePeriodChange}
              options={timePeriodOptions}
              slotBackgroundColor="$transparent"
              activeBackgroundColor="$bgActive"
              activeTextColor="$text"
              inactiveTextColor="$textSubdued"
              segmentControlItemStyleProps={{
                h: 32,
                minWidth: 36,
                py: '$0',
                px: '$3.5',
                borderRadius: '$full',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            />
          </XStack>
        </YStack>
      )}

      {/* Chart — negative mr shifts chart right so plot area aligns with controls */}
      {isChartLoading ? (
        <Skeleton
          flex={isMobile ? undefined : 1}
          height={isMobile ? chartHeight : undefined}
          borderRadius="$2"
        />
      ) : null}
      {showFundingEmptyState ? (
        <YStack
          flex={isMobile ? undefined : 1}
          height={isMobile ? chartHeight : undefined}
          alignItems="center"
          justifyContent="center"
          px="$6"
          gap="$4"
        >
          <Illustration name="Orders" size={128} mb={-24} />
          <YStack gap="$2" maxWidth={400} alignItems="center">
            <SizableText size="$headingMd" color="$text" textAlign="center">
              {intl.formatMessage({
                id:
                  fundingHistory.length === 0
                    ? ETranslations.perp_portfolio_funding_no_history__title
                    : ETranslations.perp_portfolio_funding_empty__title,
              })}
            </SizableText>
            {fundingHistory.length > 0 && timePeriod !== 'allTime' ? (
              <SizableText
                size="$bodyMd"
                color="$textSubdued"
                textAlign="center"
              >
                {intl.formatMessage(
                  { id: ETranslations.perp_portfolio_funding_view_all__desc },
                  {
                    all: (
                      <SizableText
                        testID="perp-portfolio-funding-view-all"
                        size="$bodyMd"
                        color="$green11"
                        textDecorationLine="underline"
                        cursor="pointer"
                        role="button"
                        tabIndex={0}
                        onPress={() => handleTimePeriodChange('allTime')}
                      >
                        {intl.formatMessage({
                          id: ETranslations.perp_portfolio_funding_all__action,
                        })}
                      </SizableText>
                    ),
                  },
                )}
              </SizableText>
            ) : null}
          </YStack>
          {fundingHistory.length === 0 && onStartTrading ? (
            <Button
              testID="perp-portfolio-funding-start-trading"
              size="small"
              variant="secondary"
              borderRadius="$full"
              onPress={onStartTrading}
            >
              {intl.formatMessage({
                id: ETranslations.referral_web_landing_step3_perps_cta,
              })}
            </Button>
          ) : null}
        </YStack>
      ) : null}
      {showFundingErrorState ? (
        <YStack
          flex={isMobile ? undefined : 1}
          height={isMobile ? chartHeight : undefined}
          alignItems="center"
          justifyContent="center"
          gap="$3"
          px="$6"
        >
          <SizableText size="$bodyMd" color="$textSubdued" textAlign="center">
            {intl.formatMessage({ id: ETranslations.global_failed })}
          </SizableText>
          <Button
            testID="perp-portfolio-funding-retry"
            size="small"
            variant="secondary"
            onPress={handleRetryFundingHistory}
          >
            {intl.formatMessage({ id: ETranslations.global_retry })}
          </Button>
        </YStack>
      ) : null}
      {!isChartLoading && !showFundingEmptyState && !showFundingErrorState ? (
        <YStack
          position="relative"
          flex={1}
          mr={isMobile ? -12 : -16}
          onLayout={(e) => {
            const { width, height } = e.nativeEvent.layout;
            setContainerSize((current) =>
              current.width === width && current.height === height
                ? current
                : { width, height },
            );
          }}
        >
          {hoverData && tooltipPosition ? (
            <YStack
              position="absolute"
              top={tooltipPosition.top}
              left={tooltipPosition.left}
              transform={[{ translateX: tooltipPosition.translateX }]}
              bg="$bg"
              borderRadius="$2"
              borderWidth={1}
              borderColor="$borderSubdued"
              px="$3"
              py="$2"
              zIndex={100}
              pointerEvents="none"
              width={tooltipWidth}
              onLayout={(e) => {
                setTooltipHeight(e.nativeEvent.layout.height);
              }}
            >
              <YStack gap="$1">
                <SizableText size="$bodyXs" color="$textDisabled">
                  {formatHoverDate(hoverData.time)}
                </SizableText>
                <XStack
                  justifyContent="space-between"
                  alignItems="center"
                  gap="$2"
                >
                  <SizableText
                    flex={1}
                    minWidth={0}
                    size="$bodyXs"
                    color="$textSubdued"
                  >
                    {chartTooltipLabel}
                  </SizableText>
                  <SizableText
                    flexShrink={0}
                    size="$bodySmMedium"
                    color="$text"
                  >
                    {formatPerpsUsd(hoverData.price)}
                  </SizableText>
                </XStack>
              </YStack>
            </YStack>
          ) : null}
          <LightweightChart
            data={chartSeriesData}
            height={chartHeight}
            onHover={handleHover}
            lineColor={portfolioPalette.positive}
            secondaryLineData={isPnl || isFunding ? undefined : chartSeriesData}
            secondaryLineColor={portfolioPalette.positive}
            secondaryLineWidth={3}
            topColor={getChartColorWithAlpha(
              portfolioPalette.positive,
              CHART_AREA_FILL_ALPHA,
            )}
            bottomColor={getChartColorWithAlpha(portfolioPalette.positive, 0)}
            lineWidth={3}
            showPriceScale
            showHorzGridLines={isPnl || isFunding}
            horzLineColor={
              isPnl || isFunding ? portfolioGridLineColor : undefined
            }
            horzLineStyle={
              isPnl || isFunding ? PORTFOLIO_GRID_LINE_STYLE : undefined
            }
            priceScaleMargins={portfolioChartPriceScaleMargins}
            priceScaleEntireTextOnly={!isPnl}
            priceFormatter={formatChartUsdPrice}
            fontSize={isFunding && isMobile ? 9 : 11}
            seriesType={portfolioChartSeriesType}
            baselineOptions={isPnl ? baselineOptions : undefined}
            histogramOptions={isFunding ? fundingHistogramOptions : undefined}
            referenceLine={isFunding ? fundingZeroReferenceLine : undefined}
            showLastValue={isPnl}
            showLastPointMarker={isPnl ? undefined : false}
            pulseLastPoint={chartType === 'accountValue'}
            timeScaleRightOffsetPixels={
              platformEnv.isNative && chartType === 'accountValue'
                ? 16
                : undefined
            }
            priceScaleMinimumWidth={isFunding && !isMobile ? 64 : undefined}
            hideCrosshairPriceLabel={isFunding}
            timeZone={timeZone}
            locale={intl.locale}
          />
        </YStack>
      ) : null}

      {isMobile ? (
        <SegmentControl
          testID="perp-portfolio-time-period-selector"
          fullWidth
          h={28}
          value={timePeriod}
          onChange={handleTimePeriodChange}
          options={mobileTimePeriodOptions}
          slotBackgroundColor="$transparent"
          activeBackgroundColor="$bgActive"
          activeTextColor="$text"
          inactiveTextColor="$textSubdued"
          segmentControlItemStyleProps={{
            h: 28,
            minWidth: MOBILE_TIME_PERIOD_ITEM_MIN_WIDTH,
            px: '$1.5',
            py: '$0',
            borderRadius: '$full',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        />
      ) : null}

      {/* Selected chart summary */}
      {isFunding ? (
        <SectionBlock>
          <XStack alignItems="center">
            <YStack flex={1} minWidth={0} gap="$0.5">
              <SizableText size="$bodyXs" color="$textDisabled">
                {intl.formatMessage({
                  id: ETranslations.perp_portfolio_funding_net_24h__label,
                })}
              </SizableText>
              <SizableText
                size="$headingSm"
                color={netFunding24hColor}
                numberOfLines={1}
              >
                {netFunding24h}
              </SizableText>
            </YStack>
            <YStack flex={1} minWidth={0} gap="$0.5" alignItems="center">
              <SizableText size="$bodyXs" color="$textDisabled">
                {intl.formatMessage({
                  id: ETranslations.perp_portfolio_funding_net_7d__label,
                })}
              </SizableText>
              <SizableText
                size="$headingSm"
                color={netFunding7dColor}
                numberOfLines={1}
              >
                {netFunding7d}
              </SizableText>
            </YStack>
            <YStack flex={1} minWidth={0} gap="$0.5" alignItems="flex-end">
              <SizableText size="$bodyXs" color="$textDisabled">
                {intl.formatMessage({
                  id: ETranslations.perp_portfolio_funding_net_all_time__label,
                })}
              </SizableText>
              <SizableText
                size="$headingSm"
                color={allTimeNetFundingColor}
                numberOfLines={1}
              >
                {allTimeNetFunding}
              </SizableText>
            </YStack>
          </XStack>
        </SectionBlock>
      ) : (
        <SectionBlock>
          <XStack alignItems="center">
            <YStack flex={1} minWidth={0} gap="$0.5">
              <SizableText size="$bodyXs" color="$textDisabled">
                {intl.formatMessage({
                  id: ETranslations.perp_portfolio_unrealized_pnl,
                })}
              </SizableText>
              <SizableText
                size="$headingSm"
                color={unrealizedColor}
                numberOfLines={1}
                minWidth={0}
              >
                {unrealizedPnl}
              </SizableText>
            </YStack>
            <YStack flex={1} minWidth={0} gap="$0.5" alignItems="center">
              <DashText
                size="$bodyXs"
                color="$textDisabled"
                dashThickness={0.5}
                tooltip={totalPnlTooltip}
              >
                {intl.formatMessage({
                  id: ETranslations.perp_portfolio_total_pnl,
                })}
              </DashText>
              <SizableText
                size="$headingSm"
                color={realizedColor}
                numberOfLines={1}
                minWidth={0}
                maxWidth="100%"
                textAlign="center"
              >
                {realizedPnl}
              </SizableText>
            </YStack>
            <YStack flex={1} minWidth={0} gap="$0.5" alignItems="flex-end">
              <SizableText size="$bodyXs" color="$textDisabled">
                {intl.formatMessage({
                  id: ETranslations.perp_portfolio_open_positions,
                })}
              </SizableText>
              <SizableText size="$headingSm" color="$text">
                {positionsLength ?? 0}
              </SizableText>
            </YStack>
          </XStack>
        </SectionBlock>
      )}
    </YStack>
  );

  // Win rate progress value (0-100)
  const winRateProgress = fillsStats.winRate ?? 0;

  // ─── Portfolio Value buttons (shared) ───────────────────────────────────────
  const DepositButton = isMobile ? PerpActionButton : Button;
  const actionSize = isMobile ? 'medium' : dialogButtonSize;
  const actionMinHeight = isMobile ? 48 : undefined;
  const portfolioButtons = (
    <XStack gap={isMobile ? '$3' : '$2'}>
      <DepositButton
        testID="perp-portfolio-buttons-btn"
        flex={1}
        borderRadius="$full"
        size={actionSize}
        minHeight={actionMinHeight}
        variant="accent"
        disabled={isDepositDisabled}
        onPress={() => showDepositWithdrawModal('deposit')}
      >
        {intl.formatMessage({
          id: ETranslations.perp_trade_deposit,
        })}
      </DepositButton>
      <Button
        testID="perp-portfolio-buttons-btn"
        flex={1}
        borderRadius="$full"
        size={actionSize}
        minHeight={actionMinHeight}
        variant="secondary"
        disabled={accountUtils.isWatchingAccount({
          accountId: activeAccount.accountId ?? '',
        })}
        onPress={() => showDepositWithdrawModal('withdraw')}
      >
        {intl.formatMessage({
          id: ETranslations.perp_trade_withdraw,
        })}
      </Button>
    </XStack>
  );

  // ─── Portfolio Value — mobile layout ────────────────────────────────────────
  const mobilePortfolioValueBlock = (
    <YStack gap="$3" mb="$1">
      <YStack gap="$1">
        <SectionLabel>
          {intl.formatMessage({ id: ETranslations.perp_portfolio_value })}
        </SectionLabel>
        <XStack alignItems="center" gap="$2">
          <SizableText size="$heading4xl" color="$text">
            {accountValue}
          </SizableText>
        </XStack>
        <XStack gap="$1.5" alignItems="center">
          <SizableText size="$bodySm" color="$textSubdued">
            {intl.formatMessage({ id: ETranslations.perp_portfolio_available })}
          </SizableText>
          <SizableText size="$bodySm" color="$text">
            {withdrawable}
          </SizableText>
        </XStack>
      </YStack>
      {portfolioButtons}
    </YStack>
  );

  // ─── Portfolio Value — desktop layout ───────────────────────────────────────
  const portfolioValueBlock = (
    <SectionBlock gap="$3">
      <XStack justifyContent="space-between" alignItems="flex-start">
        <YStack gap="$0.5">
          <SectionLabel>
            {intl.formatMessage({ id: ETranslations.perp_portfolio_value })}
          </SectionLabel>
          <XStack alignItems="center" gap="$2">
            <SizableText size="$heading2xl" color="$text">
              {accountValue}
            </SizableText>
          </XStack>
        </YStack>
        <YStack gap="$0.5" alignItems="flex-end">
          <SectionLabel>
            {intl.formatMessage({ id: ETranslations.perp_portfolio_available })}
          </SectionLabel>
          <SizableText size="$headingMd" color="$text">
            {withdrawable}
          </SizableText>
        </YStack>
      </XStack>
      {portfolioButtons}
    </SectionBlock>
  );

  // ─── Stats ──────────────────────────────────────────────────────────────────
  const statsPanel = (
    <YStack gap={isMobile ? '$3' : '$2'}>
      {/* Account Health */}
      <SectionBlock>
        <XStack justifyContent="space-between" alignItems="center">
          <SectionLabel>
            {intl.formatMessage({
              id: ETranslations.perp_portfolio_account_health,
            })}
          </SectionLabel>
          {hasPosition ? (
            <XStack gap="$1.5" alignItems="center">
              <Stack
                width={6}
                height={6}
                borderRadius="$full"
                bg={accountHealthColor}
              />
              <SizableText
                size="$bodyXs"
                color={accountHealthTextColor}
                textTransform="uppercase"
                letterSpacing={1.2}
              >
                {accountHealthText}
              </SizableText>
            </XStack>
          ) : null}
        </XStack>
        <XStack justifyContent="space-around" alignItems="flex-end">
          <SemiCircleGauge
            percentage={leverageGaugePct}
            label={intl.formatMessage({ id: ETranslations.perp_leverage })}
            value={leverageText}
            color={gaugeColor(leverageGaugePct, portfolioPalette)}
          />
          <SemiCircleGauge
            percentage={marginUsedGaugePct}
            label={intl.formatMessage({
              id: ETranslations.perp_portfolio_margin_used,
            })}
            labelNode={
              <DashText
                size="$bodyXs"
                color="$textDisabled"
                dashThickness={0.5}
                textTransform="uppercase"
                letterSpacing={0.8}
                tooltip={intl.formatMessage({
                  id: ETranslations.perp_portfolio_margin_used_tooltip,
                })}
              >
                {intl.formatMessage({
                  id: ETranslations.perp_portfolio_margin_used,
                })}
              </DashText>
            }
            value={marginUsedText}
            color={marginUsedGaugeColor(marginUsedGaugePct, portfolioPalette)}
          />
          <SemiCircleGauge
            percentage={marginPercentRaw}
            label="MMR"
            labelNode={
              <DashText
                size="$bodyXs"
                color="$textDisabled"
                dashThickness={0.5}
                textTransform="uppercase"
                letterSpacing={0.8}
                tooltip={intl.formatMessage({
                  id: ETranslations.perp_portfolio_mmr_tooltip,
                })}
              >
                MMR
              </DashText>
            }
            value={marginPercentText}
            color={gaugeColor(marginPercentRaw, portfolioPalette)}
          />
        </XStack>
      </SectionBlock>

      {/* Activity — moved above Performance per request */}
      <SectionBlock gap="$3.5">
        <SectionLabel>
          {intl.formatMessage({ id: ETranslations.perp_portfolio_activity })}
        </SectionLabel>
        {/* Volume row — hero number */}
        <XStack justifyContent="space-between" alignItems="flex-end">
          <YStack gap="$0.5">
            <SizableText size="$bodyXs" color="$textDisabled">
              {intl.formatMessage({ id: ETranslations.perp_portfolio_volume })}
            </SizableText>
            <SizableText size="$headingMd" color="$text">
              {vlm}
            </SizableText>
          </YStack>
          <YStack gap="$0.5" alignItems="flex-end">
            <SizableText size="$bodyXs" color="$textDisabled">
              {intl.formatMessage({
                id: ETranslations.perp_portfolio_most_traded,
              })}
            </SizableText>
            {mostTradedTokenDisplayName ? (
              <XStack gap="$1.5" alignItems="center">
                <Token
                  size="xxs"
                  tokenImageUris={
                    // A spot `mostTraded` is a raw fill coin (`@149`,
                    // `PURR/USDC`) whose slash breaks the image path.
                    fillsStats.mostTraded &&
                    !isSpotInstrument(fillsStats.mostTraded)
                      ? getHyperliquidTokenImageUris(fillsStats.mostTraded)
                      : [
                          getHyperliquidTokenImageUrl(
                            mostTradedTokenDisplayName,
                          ),
                        ]
                  }
                  symbol={mostTradedTokenDisplayName}
                />
                <SizableText size="$headingSm" color="$text">
                  {mostTradedTokenDisplayName}
                </SizableText>
              </XStack>
            ) : (
              <SizableText size="$headingSm" color="$text">
                --
              </SizableText>
            )}
          </YStack>
        </XStack>
        <Divider />
        {/* Fees + Deposits — compact row */}
        <XStack justifyContent="space-between" alignItems="center">
          <YStack gap="$0.5">
            <SizableText size="$bodyXs" color="$textDisabled">
              {intl.formatMessage({
                id: ETranslations.perp_portfolio_fees_paid,
              })}
            </SizableText>
            <SizableText size="$bodyMdMedium" color="$text">
              {formatPerpsCompactUsd(fillsStats.feesPaid ?? 0)}
            </SizableText>
          </YStack>
          <YStack gap="$0.5" alignItems="center">
            <DashText
              size="$bodyXs"
              color="$textDisabled"
              dashThickness={0.5}
              tooltip={intl.formatMessage({
                id: ETranslations.perp_portfolio_net_deposits_tooltip,
              })}
            >
              {intl.formatMessage({
                id: ETranslations.perp_portfolio_net_deposits,
              })}
            </DashText>
            <SizableText size="$bodyMdMedium" color="$text">
              {netDeposits === null ? '--' : formatPerpsCompactUsd(netDeposits)}
            </SizableText>
          </YStack>
          <YStack gap="$0.5" alignItems="flex-end">
            <SizableText size="$bodyXs" color="$textDisabled">
              {intl.formatMessage({
                id: ETranslations.perp_portfolio_total_trades,
              })}
            </SizableText>
            <SizableText size="$bodyMdMedium" color="$text">
              {fillsStats.totalTrades}
            </SizableText>
          </YStack>
        </XStack>
      </SectionBlock>

      {/* Performance — with win rate progress bar */}
      <SectionBlock gap="$3.5">
        <SectionLabel>
          {intl.formatMessage({ id: ETranslations.perp_portfolio_performance })}
        </SectionLabel>
        {/* Win Rate with progress bar */}
        <YStack gap="$2">
          <XStack justifyContent="space-between" alignItems="flex-end">
            <YStack gap="$0.5">
              <DashText
                size="$bodyXs"
                color="$textDisabled"
                dashThickness={0.5}
                tooltip={winRateTooltip}
              >
                {intl.formatMessage({
                  id: ETranslations.perp_portfolio_win_rate,
                })}
              </DashText>
              <SizableText size="$headingLg" color={winRateClr}>
                {winRateVal}
              </SizableText>
            </YStack>
            <YStack gap="$0.5" alignItems="flex-end">
              <DashText
                size="$bodyXs"
                color="$textDisabled"
                dashThickness={0.5}
                tooltip={intl.formatMessage({
                  id: ETranslations.perp_portfolio_payoff_ratio_tooltip,
                })}
              >
                {intl.formatMessage({
                  id: ETranslations.perp_portfolio_payoff_ratio,
                })}
              </DashText>
              <SizableText size="$headingSm" color="$text">
                {fillsStats.payoffRatio !== null
                  ? new BigNumber(fillsStats.payoffRatio).toFixed(2)
                  : '--'}
              </SizableText>
            </YStack>
          </XStack>
          {/* Win rate bar — green (win) + red (loss) */}
          <XStack height={4} borderRadius="$full" overflow="hidden">
            {fillsStats.winRate === null ? (
              <XStack flex={1} bg="$neutral5" borderRadius="$full" />
            ) : (
              <>
                <XStack
                  flex={winRateProgress}
                  bg={portfolioPalette.positive}
                  borderTopLeftRadius="$full"
                  borderBottomLeftRadius="$full"
                />
                <XStack
                  flex={100 - winRateProgress}
                  bg={portfolioPalette.negative}
                  borderTopRightRadius="$full"
                  borderBottomRightRadius="$full"
                />
              </>
            )}
          </XStack>
        </YStack>
        {/* Avg Win / Loss — side by side cards */}
        <XStack gap="$2">
          <YStack flex={1} bg="$bgHover" borderRadius="$2" p="$2.5" gap="$0.5">
            <SizableText size="$bodyXs" color="$textDisabled">
              {intl.formatMessage({ id: ETranslations.perp_portfolio_avg_win })}
            </SizableText>
            <SizableText size="$bodyMdMedium" color="$text">
              {formatPerpsUsd(fillsStats.avgWin, true)}
            </SizableText>
          </YStack>
          <YStack flex={1} bg="$bgHover" borderRadius="$2" p="$2.5" gap="$0.5">
            <SizableText size="$bodyXs" color="$textDisabled">
              {intl.formatMessage({
                id: ETranslations.perp_portfolio_avg_loss,
              })}
            </SizableText>
            <SizableText size="$bodyMdMedium" color="$text">
              {formatPerpsUsd(fillsStats.avgLoss, true)}
            </SizableText>
          </YStack>
        </XStack>
      </SectionBlock>
    </YStack>
  );
  const contextualStatsPanel = isFunding ? (
    <PerpFundingBreakdown
      records={fundingHistory}
      timePeriod={timePeriod}
      isLoading={isFundingHistoryLoading}
      isError={isFundingHistoryError}
      onRetry={handleRetryFundingHistory}
      isMobile={isMobile}
    />
  ) : (
    statsPanel
  );

  // ─── Mobile ─────────────────────────────────────────────────────────────────
  if (isMobile) {
    return (
      <YStack gap="$3" px="$5">
        {mobilePortfolioValueBlock}
        {chartPanel}
        {contextualStatsPanel}
      </YStack>
    );
  }

  // ─── Desktop ────────────────────────────────────────────────────────────────
  return (
    <XStack height={PORTFOLIO_CONTENT_HEIGHT_DESKTOP} gap="$5">
      <YStack flex={6} flexBasis={0} overflow="visible" zIndex={1}>
        {chartPanel}
      </YStack>
      <YStack flex={4} flexBasis={0} gap={isFunding ? '$3' : '$2'}>
        {portfolioValueBlock}
        {contextualStatsPanel}
      </YStack>
    </XStack>
  );
}

export const PerpPortfolioContent = memo(PerpPortfolioContentComponent);
