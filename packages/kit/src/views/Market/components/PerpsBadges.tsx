import {
  Suspense,
  lazy,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { useIntl } from 'react-intl';

import {
  Dialog,
  Icon,
  Image,
  SizableText,
  Stack,
  XStack,
  YStack,
  useMedia,
} from '@onekeyhq/components';
import type {
  IColorTokens,
  IKeyOfIcons,
  ISizableTextProps,
} from '@onekeyhq/components';
import { LazyPopover } from '@onekeyhq/components/src/actions/LazyPopover';
import { LazyTooltip } from '@onekeyhq/components/src/actions/LazyTooltip';
import type { ITooltipRef } from '@onekeyhq/components/src/actions/Tooltip';
import useFormatDate from '@onekeyhq/kit/src/hooks/useFormatDate';
import { useUSMarketStatus } from '@onekeyhq/kit/src/hooks/useUSMarketStatus';
import { useUSMarketTradingHours } from '@onekeyhq/kit/src/hooks/useUSMarketTradingHours';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  EUSMarketStatusVariant,
  getUSMarketNextOpenCountdown,
  isAlwaysOpenTradingDays,
  resolveStockTokenStatusVariant,
  resolveUSMarketStatusVariant,
} from '@onekeyhq/shared/src/utils/tradingHoursUtils';
import type {
  IMarketStockInfo,
  IMarketStockTokenVariant,
} from '@onekeyhq/shared/types/marketV2';

import { formatStockLastUpdateTime } from '../utils/stockLastUpdate';

import { shouldShowOptionalSegment } from './utils/inlineStatusFit';
import { truncatePerpsSubtitle } from './utils/perpsSubtitle';

// Ordinary list badges do not need the trading-hours panel in the startup graph.
const TradingHoursTrigger = lazy(async () => {
  const { TradingHoursTrigger: Component } =
    await import('@onekeyhq/kit/src/components/TradingHoursPanel');
  return { default: Component };
});

const LeverageBadge = memo(
  ({ leverage, compact }: { leverage: number; compact?: boolean }) => (
    <XStack
      borderRadius="$1"
      bg="$bgInfo"
      justifyContent="center"
      alignItems="center"
      px={compact ? '$1' : '$1.5'}
    >
      <SizableText fontSize={10} color="$textInfo" lineHeight={16}>
        {leverage}x
      </SizableText>
    </XStack>
  ),
);
LeverageBadge.displayName = 'LeverageBadge';

function getPerpDexDescriptionId(dexLabel?: string) {
  switch (dexLabel?.toLowerCase()) {
    case 'xyz':
      return ETranslations.perp_xyz_market__desc;
    case 'para':
      return ETranslations.perp_para_market__desc;
    case 'io':
      return ETranslations.perp_io_market__desc;
    default:
      return undefined;
  }
}

const PerpDexBadge = memo(
  ({
    compact,
    dexLabel,
    height,
    testID,
    interactive = true,
  }: {
    compact?: boolean;
    dexLabel?: string;
    height?: number;
    testID?: string;
    interactive?: boolean;
  }) => {
    const intl = useIntl();
    const descriptionId = getPerpDexDescriptionId(dexLabel);

    if (!descriptionId || !dexLabel) {
      return null;
    }

    const label = dexLabel.toLowerCase();
    const description = intl.formatMessage({ id: descriptionId });
    const badgeText = (
      <SizableText color="$textInfo" fontSize={10} lineHeight={16}>
        {label}
      </SizableText>
    );
    const badge = (
      <XStack
        borderRadius="$1"
        bg="$bgInfo"
        justifyContent="center"
        alignItems="center"
        px={compact ? '$1' : '$1.5'}
        height={height}
        testID={testID}
      >
        {badgeText}
      </XStack>
    );

    if (!interactive) {
      return badge;
    }

    if (platformEnv.isNative) {
      return (
        <LazyPopover
          title={label}
          placement="top"
          renderTrigger={badge}
          renderContent={
            <YStack px="$5" pb="$4" maxWidth={360}>
              <SizableText size="$bodyLg">{description}</SizableText>
            </YStack>
          }
        />
      );
    }

    return (
      <LazyTooltip
        placement="top"
        renderTrigger={badge}
        renderContent={
          <SizableText size="$bodySm" maxWidth={320}>
            {description}
          </SizableText>
        }
      />
    );
  },
);
PerpDexBadge.displayName = 'PerpDexBadge';

const SubtitleBadge = memo(
  ({ subtitle, noTruncate }: { subtitle: string; noTruncate?: boolean }) => {
    const normalizedSubtitle = truncatePerpsSubtitle(subtitle);
    const isTruncated = normalizedSubtitle !== subtitle;
    const displayText = noTruncate ? subtitle : normalizedSubtitle;

    const badgeElement = useMemo(
      () => (
        <XStack
          borderRadius="$1"
          bg="$bgStrong"
          justifyContent="center"
          alignItems="center"
          px="$1.5"
          minWidth={0}
          {...(!noTruncate && {
            maxWidth: '$24',
            overflow: 'hidden',
          })}
          flexShrink={1}
        >
          <SizableText
            fontSize={10}
            color="$textSubdued"
            lineHeight={16}
            {...(!noTruncate && {
              numberOfLines: 1,
              ellipsizeMode: 'tail',
            })}
          >
            {displayText}
          </SizableText>
        </XStack>
      ),
      [displayText, noTruncate],
    );

    if (platformEnv.isNative || !isTruncated || noTruncate) {
      return badgeElement;
    }

    return (
      <LazyTooltip
        renderTrigger={
          <Stack minWidth={0} flexShrink={1}>
            {badgeElement}
          </Stack>
        }
        renderContent={subtitle}
        placement="top"
      />
    );
  },
);
SubtitleBadge.displayName = 'SubtitleBadge';

/**
 * Unified subtitle size across every Market/Perps list and selector row: 11px
 * on desktop, 12px on mobile. Text that sits beside the localized name (a
 * volume, for one) reads it from here so the pair never diverges.
 */
function getSubtitleTextSize(gtMd: boolean): ISizableTextProps['size'] {
  return gtMd ? '$bodyXs' : '$bodySm';
}

// Localized name rendered as plain subdued text (no badge background).
// Used in Market/Perps list rows: placed under the symbol on desktop and
// before the volume on mobile.
const SubtitleText = memo(
  ({
    subtitle,
    maxWidth,
    size: sizeOverride,
  }: {
    subtitle: string;
    /**
     * Caps the name so it can ellipsize, as the selector rows do; only a capped
     * name gets the full-name hover tooltip. Uncapped, the name fills its row
     * and already reads in full.
     */
    maxWidth?: number;
    /** Opt out of the shared size where a surface has its own scale — the
     *  Market list tables run their subtitle at the row's own secondary size. */
    size?: ISizableTextProps['size'];
  }) => {
    const { gtMd } = useMedia();
    const size = sizeOverride ?? getSubtitleTextSize(gtMd);
    // The uncapped list rows also skip the layout-driven measurement: it could
    // record "truncated" mid-layout and never re-measure, popping the tooltip
    // over a name that fits.
    const hasTruncationTooltip =
      !platformEnv.isNative && maxWidth !== undefined;
    const textRef = useRef<HTMLElement | null>(null);
    const tooltipRef = useRef<ITooltipRef>({
      closeTooltip: () => Promise.resolve(),
      openTooltip: () => Promise.resolve(),
    });
    const wasTruncatedRef = useRef(false);
    const [isTruncated, setIsTruncated] = useState(false);

    useEffect(() => {
      if (wasTruncatedRef.current && !isTruncated) {
        void tooltipRef.current.closeTooltip();
      }
      wasTruncatedRef.current = isTruncated;
    }, [isTruncated]);

    // On web the name is clipped via CSS ellipsis, so detect truncation by
    // comparing the full content width against the clamped layout width.
    const measureTruncation = useCallback(() => {
      const el = textRef.current;
      if (el && typeof el.scrollWidth === 'number') {
        const nextIsTruncated = el.scrollWidth > el.clientWidth + 1;
        setIsTruncated((prev) =>
          prev === nextIsTruncated ? prev : nextIsTruncated,
        );
      }
    }, []);

    // The View wrapper carries onLayout (not exposed on SizableText) so we can
    // re-measure truncation whenever the row is laid out or resized.
    const textElement = (
      <Stack
        minWidth={0}
        flexShrink={1}
        onLayout={hasTruncationTooltip ? measureTruncation : undefined}
      >
        <SizableText
          // SizableText forwards its ref to the underlying DOM node on web, but
          // the public prop types don't expose `ref`; attach it via spread so
          // we can read scrollWidth/clientWidth for truncation detection.
          {...({ ref: textRef } as object)}
          size={size}
          color="$textSubdued"
          numberOfLines={1}
          ellipsizeMode="tail"
          minWidth={0}
          maxWidth={maxWidth}
          userSelect="none"
        >
          {subtitle}
        </SizableText>
      </Stack>
    );

    if (!hasTruncationTooltip) {
      return textElement;
    }

    return (
      <LazyTooltip
        ref={tooltipRef}
        disabled={!isTruncated}
        placement="top"
        renderContent={subtitle}
        renderTrigger={textElement}
        triggerAsChild
      />
    );
  },
);
SubtitleText.displayName = 'SubtitleText';

const NEXT_OPEN_TICK_MS = 30 * 1000;

/**
 * Localized "opens in …" text for a closed market, re-rendered on a slow tick
 * so the countdown stays honest between the 60s status polls. Returns
 * undefined whenever there is nothing to count down to, which also stops the
 * timer — every list row renders one of these badges, so the clock only runs
 * where the countdown is actually shown.
 */
function useNextOpenCountdownText({
  enabled,
  nextOpenTime,
  nextOpenMinutes,
}: {
  enabled: boolean;
  nextOpenTime?: string;
  nextOpenMinutes?: number;
}) {
  const intl = useIntl();
  const { formatDuration } = useFormatDate();
  const [now, setNow] = useState(() => Date.now());
  // When the current payload landed. The minute count is a snapshot, so it
  // only decays if it is measured from the moment it was read.
  const [observedAt, setObservedAt] = useState(() => Date.now());

  const hasTarget = enabled && Boolean(nextOpenTime ?? nextOpenMinutes);

  useEffect(() => {
    if (!hasTarget) {
      return undefined;
    }
    const startedAt = Date.now();
    setNow(startedAt);
    setObservedAt(startedAt);
    const timer = setInterval(() => setNow(Date.now()), NEXT_OPEN_TICK_MS);
    return () => clearInterval(timer);
  }, [hasTarget, nextOpenTime, nextOpenMinutes]);

  return useMemo(() => {
    if (!hasTarget) {
      return undefined;
    }
    const countdown = getUSMarketNextOpenCountdown({
      nextOpenTime,
      nextOpenMinutes,
      nextOpenMinutesObservedAt: observedAt,
      now,
    });
    if (!countdown) {
      return undefined;
    }
    // Two units at most: "1 day 3 hours" reads better on one line than
    // trailing minutes nobody watches a day out.
    const duration = countdown.days
      ? { days: countdown.days, hours: countdown.hours }
      : { hours: countdown.hours, minutes: countdown.minutes };
    return intl.formatMessage(
      { id: ETranslations.market_opens_in },
      { time: formatDuration(duration) },
    );
  }, [
    formatDuration,
    hasTarget,
    intl,
    nextOpenMinutes,
    nextOpenTime,
    now,
    observedAt,
  ]);
}

// Every chip takes its label from the row the trading-hours panel shows for
// the same state, so the chip and the panel it opens cannot say different
// things ("Closed" over "Market closed"). Keep new entries pointed at the
// panel's own key rather than a market_status.* twin.
const STOCK_MARKET_STATUS_CHIPS: Record<
  EUSMarketStatusVariant,
  {
    icon: IKeyOfIcons;
    bg: IColorTokens;
    color: IColorTokens;
  } & (
    | { titleId: ETranslations; title?: undefined }
    // Language-neutral numeral labels (e.g. "24/7") need no translation key.
    | { title: string; titleId?: undefined }
  )
> = {
  [EUSMarketStatusVariant.PreMarket]: {
    icon: 'SunriseOutline',
    titleId: ETranslations.trading_hours_pre_market,
    // Each extended session gets its own hue, following TradingView's
    // pre / regular / post / overnight palette (orange, green, blue, purple);
    // the trading-hours panel mirrors it.
    bg: '$orange3',
    color: '$orange11',
  },
  [EUSMarketStatusVariant.Open]: {
    icon: 'SunOutline',
    titleId: ETranslations.trading_hours_regular_market,
    bg: '$bgSuccess',
    color: '$textSuccess',
  },
  [EUSMarketStatusVariant.PostMarket]: {
    icon: 'SunDownOutline',
    titleId: ETranslations.trading_hours_post_market,
    bg: '$bgInfo',
    color: '$textInfo',
  },
  [EUSMarketStatusVariant.Overnight]: {
    icon: 'MoonOutline',
    titleId: ETranslations.trading_hours_overnight,
    bg: '$purple3',
    color: '$purple11',
  },
  [EUSMarketStatusVariant.Closed]: {
    icon: 'ClockSnoozeOutline',
    titleId: ETranslations.trading_hours_market_closed,
    bg: '$bgStrong',
    color: '$textSubdued',
  },
  [EUSMarketStatusVariant.Open247]: {
    icon: 'ClockTimeHistoryOutline',
    title: '24/7',
    bg: '$bgStrong',
    color: '$textSubdued',
  },
  [EUSMarketStatusVariant.AwaitingOpen]: {
    icon: 'StopwatchOutline',
    titleId: ETranslations.label_market_awaiting_open,
    bg: '$bgCaution',
    color: '$textCaution',
  },
  [EUSMarketStatusVariant.Halted]: {
    icon: 'PauseOutline',
    titleId: ETranslations.trading_hours_trading_halts,
    bg: '$bgCritical',
    color: '$textCritical',
  },
  [EUSMarketStatusVariant.TokenTradable]: {
    icon: 'ChartTrendingOutline',
    titleId: ETranslations.market_token_trading__title,
    bg: '$bgSuccess',
    color: '$textSuccess',
  },
};

export function USStockMarketStatusIcon() {
  const intl = useIntl();
  const status = useUSMarketStatus();
  const { tradingHours: marketTradingHours } = useUSMarketTradingHours();
  if (!marketTradingHours && (!status || status.unavailable)) return null;
  const variant = resolveUSMarketStatusVariant({
    isUSListing: true,
    isOpen: marketTradingHours
      ? marketTradingHours.activeRow !== 'closed'
      : status?.open,
    status,
    marketTradingHours,
  });
  if (!variant) return null;
  const chip = STOCK_MARKET_STATUS_CHIPS[variant];
  return (
    <Icon
      testID="us-stock-market-status-icon"
      name={chip.icon}
      size="$4"
      color={chip.color}
      accessibilityLabel={
        chip.titleId ? intl.formatMessage({ id: chip.titleId }) : chip.title
      }
    />
  );
}

/**
 * The selected token's own trading status, shown in place of the underlying
 * market's while the detail page displays the token price.
 */
export type IStockTokenTradingStatus = {
  tradingHours?: IMarketStockTokenVariant['tradingHours'];
  /** False when the token is paused, disabled or inactive. */
  isTradable: boolean;
  /**
   * The token list failed to refresh and still holds the last response, so
   * the token's open flag and next open describe the past.
   */
  isStale: boolean;
};

type IResolvedStockTokenStatus = {
  variant: EUSMarketStatusVariant | undefined;
  /** Explains the tradable state; the other token states stay inline. */
  description?: string;
  nextOpenTime?: string;
  nextOpenMinutes?: number;
};

function useStockTokenStatus(
  tokenTrading: IStockTokenTradingStatus | undefined,
  stock: IMarketStockInfo | undefined,
): IResolvedStockTokenStatus | undefined {
  const intl = useIntl();
  const rawTradingHours = tokenTrading?.tradingHours;
  const { tradingHours: marketTradingHours } = useUSMarketTradingHours({
    enabled:
      Boolean(rawTradingHours) &&
      !isAlwaysOpenTradingDays(rawTradingHours?.days),
  });
  const isStale = Boolean(tokenTrading?.isStale);
  // A failed refresh keeps the cached token, but not its live fields: the
  // schedule still holds, while the open flag and next open fall back to the
  // US session like a token that never sent them.
  const tradingHours = useMemo(
    () =>
      rawTradingHours && isStale
        ? { days: rawTradingHours.days, isPaused: rawTradingHours.isPaused }
        : rawTradingHours,
    [isStale, rawTradingHours],
  );
  const isTradingDisabled = tokenTrading ? !tokenTrading.isTradable : false;
  // Only a 24/5 token that reports no open flag of its own falls back to the
  // US session.
  const marketStatus = useUSMarketStatus({
    enabled:
      Boolean(tradingHours) &&
      !isTradingDisabled &&
      !isAlwaysOpenTradingDays(tradingHours?.days) &&
      typeof tradingHours?.isMarketOpen !== 'boolean',
  });
  const variant = useMemo(
    () =>
      resolveStockTokenStatusVariant({
        tradingHours,
        isTradingDisabled,
        status: marketStatus,
        marketTradingHours,
      }),
    [isTradingDisabled, marketStatus, tradingHours, marketTradingHours],
  );
  if (!tokenTrading || !tradingHours || !variant) {
    return undefined;
  }
  // Take the next open as one set: the countdown prefers a timestamp, so
  // mixing the token's minutes with the listing's timestamp would show the
  // listing's reopening instead of the token's.
  const hasTokenNextOpen =
    Boolean(tradingHours.nextOpenTime) ||
    typeof tradingHours.nextOpenMinutes === 'number';
  return {
    variant,
    description:
      variant === EUSMarketStatusVariant.TokenTradable
        ? intl.formatMessage({
            id: getStockTokenTradableDescriptionId(tradingHours.days),
          })
        : undefined,
    // A 24/5 token reopens with the US overnight session, which is what the
    // listing's next open reports when the token sends none of its own.
    nextOpenTime: hasTokenNextOpen
      ? tradingHours.nextOpenTime
      : stock?.nextOpenTime,
    nextOpenMinutes: hasTokenNextOpen
      ? tradingHours.nextOpenMinutes
      : stock?.nextOpenMinutes,
  };
}

function getStockTokenTradableDescriptionId(
  days: string | undefined,
): ETranslations {
  return isAlwaysOpenTradingDays(days)
    ? ETranslations.market_token_trading_24_7__desc
    : ETranslations.market_token_trading_24_5__desc;
}

/**
 * Market status chip for tokenized stocks of every issuer (see OK-58043).
 * The chip describes the underlying market only; it does not determine
 * whether the token can trade (OK-58986).
 * Pass `disableTooltip` when the chip is used as a popover trigger (e.g. the
 * trading-hours panel) — the wrapping trigger owns the press, so the hover
 * tooltip must not compete with it.
 */
// Matches the inline row's `gap="$1"`.
const INLINE_STATUS_ROW_GAP = 4;

const STOCK_FROZEN_QUOTE_VARIANTS = new Set([
  EUSMarketStatusVariant.Overnight,
  EUSMarketStatusVariant.Closed,
  EUSMarketStatusVariant.Halted,
]);

const StockIsOpenBadge = memo(
  ({
    stock,
    disableTooltip,
    variant: displayVariant = 'badge',
    inlineSize = 'md',
    showLastUpdate = true,
    availableWidth: containerWidth,
    tokenStatus,
  }: {
    stock: IMarketStockInfo;
    /** Replaces the underlying market's status with the token's own. */
    tokenStatus?: IResolvedStockTokenStatus;
    disableTooltip?: boolean;
    variant?: 'badge' | 'inline';
    /** Mobile detail headers use the compact `sm` inline row. */
    inlineSize?: 'md' | 'sm';
    /** Off for the token price: that quote trades around the clock, so its
     *  own timestamp is always now. */
    showLastUpdate?: boolean;
    availableWidth?: number;
  }) => {
    const intl = useIntl();
    const { isUSListing, isOpen, isPaused, description } = stock;
    const { tradingHours: marketTradingHours } = useUSMarketTradingHours({
      enabled: !tokenStatus && isUSListing !== false,
    });
    // Keep live status as a fallback while the configured windows are unavailable.
    const marketStatus = useUSMarketStatus({
      enabled: !tokenStatus && isOpen === true && isUSListing !== false,
    });
    // The offline fallback path runs Intl-heavy clock math — don't redo it on
    // unrelated parent re-renders.
    const marketVariant = useMemo(
      () =>
        tokenStatus
          ? undefined
          : resolveUSMarketStatusVariant({
              isUSListing,
              isOpen,
              isPaused,
              status: marketStatus,
              marketTradingHours,
            }),
      [
        isUSListing,
        isOpen,
        isPaused,
        marketStatus,
        tokenStatus,
        marketTradingHours,
      ],
    );
    const variant = tokenStatus ? tokenStatus.variant : marketVariant;

    // Outside regular trading the share price is frozen, so the inline chip
    // reports when it last moved. While the market trades the quote is live
    // and the timestamp would only add noise.
    const lastUpdateText = useMemo(() => {
      if (
        !showLastUpdate ||
        displayVariant !== 'inline' ||
        !variant ||
        !STOCK_FROZEN_QUOTE_VARIANTS.has(variant)
      ) {
        return undefined;
      }
      // A token's price keeps moving even while a 24/5 token is closed, so
      // only the share price has a meaningful last move to report.
      if (tokenStatus) {
        return undefined;
      }
      const time = formatStockLastUpdateTime(stock.priceUpdatedAt);
      if (!time) {
        return undefined;
      }
      return `${intl.formatMessage({
        id: ETranslations.market_last_updated,
      })} ${time}`;
    }, [
      displayVariant,
      intl,
      showLastUpdate,
      stock.priceUpdatedAt,
      tokenStatus,
      variant,
    ]);

    // Measured so a translation that outgrows the row drops the countdown
    // instead of running under the trade panel beside it. The text stack is
    // only recorded while the countdown renders, so the width it reports is
    // always the full one; the leading icon is measured separately because it
    // sits outside that stack but still takes room from the row.
    const [availableWidth, setAvailableWidth] = useState(0);
    const [iconWidth, setIconWidth] = useState(0);
    const [measurement, setMeasurement] = useState({ key: '', width: 0 });
    const handleRowLayout = useCallback(
      ({ nativeEvent }: { nativeEvent: { layout: { width: number } } }) => {
        setAvailableWidth(Math.round(nativeEvent.layout.width));
      },
      [],
    );
    const handleIconLayout = useCallback(
      ({ nativeEvent }: { nativeEvent: { layout: { width: number } } }) => {
        setIconWidth(Math.round(nativeEvent.layout.width));
      },
      [],
    );
    const showsOptionalSegmentRef = useRef(true);
    const measurementKeyRef = useRef('');
    const handleContentLayout = useCallback(
      ({ nativeEvent }: { nativeEvent: { layout: { width: number } } }) => {
        if (!showsOptionalSegmentRef.current) {
          return;
        }
        const width = Math.round(nativeEvent.layout.width);
        setMeasurement((previous) =>
          previous.key === measurementKeyRef.current && previous.width === width
            ? previous
            : { key: measurementKeyRef.current, width },
        );
      },
      [],
    );

    let nextOpenTime = stock.nextOpenTime;
    if (tokenStatus) nextOpenTime = tokenStatus.nextOpenTime;
    else if (
      marketTradingHours?.activeRow === 'closed' &&
      marketTradingHours.closedEndInstant
    ) {
      nextOpenTime = new Date(
        marketTradingHours.closedEndInstant,
      ).toISOString();
    }

    // Only the inline chip has room for it, and only a closed market has
    // something to count down to.
    const nextOpenText = useNextOpenCountdownText({
      enabled:
        displayVariant === 'inline' &&
        variant === EUSMarketStatusVariant.Closed,
      nextOpenTime,
      nextOpenMinutes: tokenStatus
        ? tokenStatus.nextOpenMinutes
        : stock.nextOpenMinutes,
    });

    // A countdown that ticks down to a shorter string can fit again, so every
    // wording change starts a fresh measurement instead of reusing the width
    // of the row that did not fit.
    const measurementKey = `${lastUpdateText ?? ''}|${nextOpenText ?? ''}`;
    measurementKeyRef.current = measurementKey;
    if (measurement.key !== measurementKey && measurement.width !== 0) {
      setMeasurement({ key: measurementKey, width: 0 });
    }
    const contentWidth =
      measurement.key === measurementKey ? measurement.width : 0;
    const hasMeasuredOptionalSegment =
      Boolean(nextOpenText) &&
      measurement.key === measurementKey &&
      measurement.width > 0;

    if (!variant) {
      return null;
    }
    const chip = STOCK_MARKET_STATUS_CHIPS[variant];
    const showNextOpen =
      hasMeasuredOptionalSegment &&
      shouldShowOptionalSegment({
        availableWidth: containerWidth ?? availableWidth,
        contentWidth,
        // The icon box plus the row's own `$1` gap before the text stack.
        reservedWidth: iconWidth ? iconWidth + INLINE_STATUS_ROW_GAP : 0,
      });
    // Keep the optional segment in the layout while measuring, but hide it
    // until its width has been confirmed. Rendering it visible on the first
    // pass makes a long countdown flash before the row can decide to drop it.
    const measureNextOpen =
      Boolean(nextOpenText) && !hasMeasuredOptionalSegment;
    showsOptionalSegmentRef.current = measureNextOpen || showNextOpen;

    const isCompactInline = inlineSize === 'sm';
    const inlineTextSize = isCompactInline ? '$bodySmMedium' : '$bodyMd';
    const inlineMetaTextSize = isCompactInline ? '$bodySm' : '$bodyMd';
    const badge =
      displayVariant === 'inline' ? (
        // A status row, not text or a link: without an explicit cursor the
        // labels show a text caret and the gaps an arrow, so the cursor
        // flickers while it moves across the row.
        <XStack
          alignItems="center"
          gap="$1"
          cursor="default"
          onLayout={handleRowLayout}
        >
          {/* Figma 26560:24978 pads the icon box by 2px so the glyph is not
              flush against the label's cap height. */}
          <Stack
            px={isCompactInline ? '$0' : '$0.5'}
            onLayout={handleIconLayout}
          >
            <Icon name={chip.icon} size="$4" color={chip.color} />
          </Stack>
          <XStack alignItems="center" gap="$2" onLayout={handleContentLayout}>
            <SizableText size={inlineTextSize} color={chip.color}>
              {chip.titleId !== undefined
                ? intl.formatMessage({ id: chip.titleId })
                : chip.title}
            </SizableText>
            {lastUpdateText ? (
              <>
                {/* Figma 26560:25110 */}
                <Stack width="$px" height={12} bg="$borderSubdued" />
                <SizableText size={inlineMetaTextSize} color="$textSubdued">
                  {lastUpdateText}
                </SizableText>
              </>
            ) : null}
            {nextOpenText && (measureNextOpen || showNextOpen) ? (
              <XStack
                alignItems="center"
                gap="$2"
                opacity={showNextOpen ? 1 : 0}
              >
                <Stack width="$px" height={12} bg="$borderSubdued" />
                <SizableText
                  size={inlineMetaTextSize}
                  color="$textSubdued"
                  flexShrink={0}
                >
                  {nextOpenText}
                </SizableText>
              </XStack>
            ) : null}
          </XStack>
        </XStack>
      ) : (
        <XStack
          borderRadius="$1"
          bg={chip.bg}
          justifyContent="center"
          alignItems="center"
          gap={3}
          px="$1"
        >
          <Icon name={chip.icon} size="$3" color={chip.color} />
          <SizableText fontSize={10} color={chip.color} lineHeight={16}>
            {chip.titleId !== undefined
              ? intl.formatMessage({ id: chip.titleId })
              : chip.title}
          </SizableText>
        </XStack>
      );

    const tooltipDescription = tokenStatus
      ? tokenStatus.description
      : description;
    if (disableTooltip || !tooltipDescription || platformEnv.isNative) {
      return badge;
    }

    return (
      <LazyTooltip
        hovering
        // The inline row starts the header's left edge; align its tooltip
        // there too, like the trading-hours panel the share chip opens.
        placement={displayVariant === 'inline' ? 'bottom-start' : 'bottom'}
        renderContent={tooltipDescription}
        renderTrigger={<Stack cursor="pointer">{badge}</Stack>}
      />
    );
  },
);
StockIsOpenBadge.displayName = 'StockIsOpenBadge';

/**
 * Standard entry composition used by every trading-hours surface: the status
 * chip wired to open the panel (hover popover on desktop, bottom-sheet dialog
 * on native/small screens). Renders nothing for tokens without stock data.
 */
const StockMarketStatusBadge = memo(
  ({
    stock,
    variant,
    inlineSize,
    showLastUpdate,
    tokenTrading,
  }: {
    stock?: IMarketStockInfo;
    variant?: 'badge' | 'inline';
    inlineSize?: 'md' | 'sm';
    showLastUpdate?: boolean;
    /** Pass while the token price is shown: the chip follows that token. */
    tokenTrading?: IStockTokenTradingStatus;
  }) => {
    const intl = useIntl();
    const media = useMedia();
    const tokenStatus = useStockTokenStatus(tokenTrading, stock);
    const stockKey =
      stock && stock.isUSListing !== false
        ? `${stock.source ?? ''}:${stock.stockId ?? stock.title ?? stock.subtitle}`
        : undefined;
    const [pendingStockKey, setPendingStockKey] = useState<string>();
    const [availableWidth, setAvailableWidth] = useState(0);
    const handleLayout = useCallback(
      ({ nativeEvent }: { nativeEvent: { layout: { width: number } } }) => {
        setAvailableWidth(Math.round(nativeEvent.layout.width));
      },
      [],
    );
    useEffect(() => {
      setPendingStockKey(undefined);
    }, [stockKey]);
    const handleDefaultOpenConsumed = useCallback(() => {
      setPendingStockKey(undefined);
    }, []);
    if (!stock) {
      return null;
    }
    const isTokenTradable =
      tokenStatus?.variant === EUSMarketStatusVariant.TokenTradable;
    const useSheetDialog = platformEnv.isNative || media.md;
    const trigger = (
      <StockIsOpenBadge
        stock={stock}
        tokenStatus={tokenStatus}
        // A tradable token explains itself in a hover tooltip on wide screens.
        disableTooltip={!isTokenTradable || useSheetDialog}
        variant={variant}
        inlineSize={inlineSize}
        showLastUpdate={showLastUpdate}
        availableWidth={variant === 'inline' ? availableWidth : undefined}
      />
    );
    if (isTokenTradable) {
      const tradableTrigger = useSheetDialog ? (
        <Stack
          cursor="pointer"
          onPress={(event) => {
            event.stopPropagation();
            Dialog.show({
              icon: 'ChartTrendingOutline',
              title: intl.formatMessage({
                id: ETranslations.market_token_trading__title,
              }),
              description: tokenStatus?.description,
              showCancelButton: false,
              onConfirmText: intl.formatMessage({
                id: ETranslations.global_ok,
              }),
            });
          }}
        >
          {trigger}
        </Stack>
      ) : (
        trigger
      );
      return variant === 'inline' ? (
        <Stack onLayout={handleLayout}>
          <Stack alignSelf="flex-start">{tradableTrigger}</Stack>
        </Stack>
      ) : (
        tradableTrigger
      );
    }
    if (tokenStatus) {
      // A closed or halted token says nothing about the listing's sessions,
      // which can be open meanwhile, so it does not open the listing's
      // trading-hours panel; the inline countdown carries the reopening.
      return variant === 'inline' ? (
        <Stack onLayout={handleLayout}>
          <Stack alignSelf="flex-start">{trigger}</Stack>
        </Stack>
      ) : (
        trigger
      );
    }
    if (stock.isUSListing === false) {
      return trigger;
    }
    const interactiveTrigger = (
      <Suspense
        fallback={
          <Stack
            cursor="default"
            onPress={(event) => {
              event.stopPropagation();
              setPendingStockKey(stockKey);
            }}
          >
            {trigger}
          </Stack>
        }
      >
        <TradingHoursTrigger
          stock={stock}
          renderTrigger={trigger}
          defaultOpen={stockKey !== undefined && pendingStockKey === stockKey}
          onDefaultOpenConsumed={handleDefaultOpenConsumed}
        />
      </Suspense>
    );
    // Measure the full row without making its empty space interactive.
    return variant === 'inline' ? (
      <Stack onLayout={handleLayout}>
        <Stack alignSelf="flex-start">{interactiveTrigger}</Stack>
      </Stack>
    ) : (
      interactiveTrigger
    );
  },
);
StockMarketStatusBadge.displayName = 'StockMarketStatusBadge';

const StockSourceLogo = memo(
  ({ stock }: { stock: IMarketStockInfo | undefined }) => {
    if (!stock?.sourceLogoUri) {
      return null;
    }

    const image = (
      <Image
        width={14}
        height={14}
        borderRadius="$full"
        source={{ uri: stock.sourceLogoUri }}
      />
    );

    if (stock.title && !platformEnv.isNative) {
      return (
        <LazyTooltip
          hovering
          placement="top"
          renderContent={stock.title}
          renderTrigger={<Stack cursor="pointer">{image}</Stack>}
        />
      );
    }

    return image;
  },
);
StockSourceLogo.displayName = 'StockSourceLogo';

export {
  getSubtitleTextSize,
  LeverageBadge,
  PerpDexBadge,
  StockIsOpenBadge,
  StockMarketStatusBadge,
  StockSourceLogo,
  SubtitleBadge,
  SubtitleText,
};
